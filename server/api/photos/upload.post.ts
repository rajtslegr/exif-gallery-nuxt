import type { Photo } from '~~/server/utils/drizzle'
import type { PhotoTagUploadSnapshot } from '../../utils/tag'
import type { UploadVariant } from '../../utils/upload'
import { blob } from '@nuxthub/blob'
import { db } from '@nuxthub/db'
import { purgeGalleryCache } from '../../utils/cache'
import { processPhotoTags, rollbackPhotoUpload, snapshotPhotoTagUpload } from '../../utils/tag'
import { MAX_FILE_BYTES, MAX_TOTAL_BYTES, parseFormDate, parseFormNumber, toPhotoFileName, validateUploadImage } from '../../utils/upload'

interface UploadFile {
  file: File
  type: UploadVariant
}

interface ValidatedUploadFile extends UploadFile {
  extension: string
}

interface UploadResultSuccess {
  success: true
  type: UploadVariant
  pathname: string
}

async function removeUploadedBlobs(uploads: UploadResultSuccess[]) {
  const results = await Promise.allSettled(uploads.map(({ pathname }) => blob.delete(pathname)))
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      console.error(`Failed to remove uploaded blob ${uploads[index]!.pathname}:`, result.reason)
    }
  })
}

function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : String(error)
}

export default eventHandler(async (event) => {
  await requireUserSession(event)

  const formData = await readFormData(event)
  const files: UploadFile[] = []

  const formats = ['jpeg', 'webp', 'avif', 'thumbnail'] as const
  for (const format of formats) {
    const file = formData.get(format)
    if (file === null)
      continue
    if (!(file instanceof File)) {
      throw createError({
        statusCode: 400,
        message: `Invalid ${format} variant received`,
      })
    }
    files.push({ file, type: format })
  }

  if (files.length === 0) {
    throw createError({
      statusCode: 400,
      message: 'No File Received',
    })
  }

  const oversizedFile = files.find(({ file }) => file.size > MAX_FILE_BYTES)
  if (oversizedFile) {
    throw createError({
      statusCode: 413,
      message: `File "${oversizedFile.file.name}" exceeds the ${MAX_FILE_BYTES / 1024 / 1024} MB limit`,
    })
  }

  const totalBytes = files.reduce((total, { file }) => total + file.size, 0)
  if (totalBytes > MAX_TOTAL_BYTES) {
    throw createError({
      statusCode: 413,
      message: `Upload exceeds the ${MAX_TOTAL_BYTES / 1024 / 1024} MB limit`,
    })
  }

  const validFiles: ValidatedUploadFile[] = []
  for (const uploadFile of files) {
    try {
      const { extension } = await validateUploadImage(uploadFile.file, uploadFile.type)
      validFiles.push({ ...uploadFile, extension })
    }
    catch (error) {
      throw createError({
        statusCode: 415,
        message: errorMessage(error),
      })
    }
  }

  // Generate a unique ID for this upload group. Only the generated ID, variant,
  // and validated extension are used in R2 keys; client filenames are not paths.
  const uploadId = createCuid()
  const namingFile = (validFiles.find(({ type }) => type !== 'thumbnail') ?? validFiles[0]!).file
  const fileName = toPhotoFileName(namingFile)

  const uploadResults = await Promise.allSettled(validFiles.map(async ({ file, type, extension }) => {
    const pathname = `Image-${uploadId}-${type}.${extension}`
    await blob.put(pathname, file)

    return {
      success: true as const,
      type,
      pathname,
    }
  }))

  const successfulUploads = uploadResults
    .filter((result): result is PromiseFulfilledResult<UploadResultSuccess> => result.status === 'fulfilled')
    .map(result => result.value)

  const failures = uploadResults.flatMap((result, index) => {
    if (result.status === 'fulfilled')
      return []
    const uploadFile = validFiles[index]
    return uploadFile
      ? [
          { uploadFile, error: result.reason as unknown },
        ]
      : []
  })

  if (failures.length > 0) {
    await removeUploadedBlobs(successfulUploads)
    const errors = failures.map(({ uploadFile, error }) => ({
      type: uploadFile.type,
      fileName: uploadFile.file.name,
      error: errorMessage(error),
    }))
    const details = errors.map(({ type, fileName, error }) => `${type} "${fileName}": ${error}`).join('; ')

    throw createError({
      statusCode: 500,
      message: `Failed to upload requested image variants: ${details}`,
      data: { errors },
    })
  }

  const fileEntry = successfulUploads.reduce<Partial<Photo>>((acc, upload) => {
    acc[upload.type] = upload.pathname
    return acc
  }, {})

  const tags = formData.get('tags')?.toString() || null

  // Add metadata fields from form data
  const photoEntry: Partial<Photo> = {
    // File info
    fileModified: parseFormDate(formData.get('fileModified')) ?? new Date(),
    // Photos
    ...fileEntry,
    // Description
    title: formData.get('title')?.toString() || null,
    caption: formData.get('caption')?.toString() || null,
    semanticDescription: formData.get('semanticDescription')?.toString() || null,
    // EXIF data
    make: formData.get('make')?.toString() || null,
    model: formData.get('model')?.toString() || null,
    focalLength: parseFormNumber(formData.get('focalLength')),
    focalLengthIn35mmFormat: parseFormNumber(formData.get('focalLengthIn35mmFormat')),
    lensMake: formData.get('lensMake')?.toString() || null,
    lensModel: formData.get('lensModel')?.toString() || null,
    fNumber: parseFormNumber(formData.get('fNumber')),
    iso: parseFormNumber(formData.get('iso')),
    exposureTime: parseFormNumber(formData.get('exposureTime')),
    exposureCompensation: parseFormNumber(formData.get('exposureCompensation')),
    locationName: formData.get('locationName')?.toString() || null,
    latitude: parseFormNumber(formData.get('latitude')),
    longitude: parseFormNumber(formData.get('longitude')),
    takenAt: parseFormDate(formData.get('takenAt')),
    // Photo info
    aspectRatio: parseFormNumber(formData.get('aspectRatio')) ?? 1.5,
    // Photo config
    priorityOrder: parseFormNumber(formData.get('priorityOrder')),
  }

  let insertedPhotoId: string | undefined
  let tagSnapshot: PhotoTagUploadSnapshot | undefined
  try {
    tagSnapshot = await snapshotPhotoTagUpload(tags)
    const newPhoto = await db.insert(schema.photo)
      .values({
        ...photoEntry,
        fileName,
      })
      .returning()

    if (!newPhoto.length) {
      throw new Error('Failed to insert photo')
    }

    insertedPhotoId = newPhoto[0]!.id
    await processPhotoTags(insertedPhotoId, tags)
    const cachePurged = await purgeGalleryCache(event)
    if (!cachePurged)
      throw new Error('Failed to purge gallery cache')
  }
  catch (error) {
    console.error('Failed to insert photo into database:', error)
    // The client sees a failure, so it must not leave files or tag state behind.
    if (insertedPhotoId) {
      try {
        await rollbackPhotoUpload(insertedPhotoId, tagSnapshot)
      }
      catch (rollbackError) {
        console.error('Failed to roll back photo upload:', rollbackError)
      }
    }
    await removeUploadedBlobs(successfulUploads)

    throw createError({
      statusCode: 500,
      message: 'Failed to save photo information',
    })
  }

  return {
    success: true as const,
    uploaded: successfulUploads,
  }
})

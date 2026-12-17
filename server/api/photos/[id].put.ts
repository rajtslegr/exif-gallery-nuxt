import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { useValidatedBody, useValidatedParams, z } from 'h3-zod'
import { purgeGalleryCache, setPrivateCacheHeaders } from '../../utils/cache'
import { loadPhotoTags } from '../../utils/photos'
import { preparePhotoTagStatements } from '../../utils/tag'

type BatchStatement = Parameters<typeof db.batch>[0][number]
type Photo = typeof schema.photo.$inferSelect

/**
 * Editable text: omitted keeps the current value, `null` (or an empty string)
 * clears it. The edit dialog needs both, otherwise a caption can never be removed.
 */
const nullableText = z.string()
  .nullable()
  .optional()
  .transform(value => value === undefined
    ? undefined
    : (value?.trim() || null))

const nullableNumber = z.number().nullable().optional()

export default defineEventHandler(async (event) => {
  await requireUserSession(event)
  setPrivateCacheHeaders(event)
  const { id } = await useValidatedParams(event, z.object({
    id: z.string().min(1, 'id is required'),
  }))

  const updatableFields = z.object({
    title: nullableText,
    caption: nullableText,
    semanticDescription: nullableText,
    tags: z.string().optional(),
    make: nullableText,
    model: nullableText,
    focalLength: nullableNumber,
    focalLengthIn35mmFormat: nullableNumber,
    lensMake: nullableText,
    lensModel: nullableText,
    fNumber: nullableNumber,
    iso: nullableNumber,
    exposureTime: nullableNumber,
    exposureCompensation: nullableNumber,
    locationName: nullableText,
    latitude: nullableNumber,
    longitude: nullableNumber,
    priorityOrder: nullableNumber,
    takenAt: z.string().nullable().optional(),
  })

  const body = await useValidatedBody(event, updatableFields)
  const { tags, takenAt, ...rest } = body

  try {
    const updateStatement = db.update(schema.photo)
      .set({
        ...rest,
        // `undefined` leaves the column alone, `null` clears it
        takenAt: takenAt === null
          ? null
          : takenAt
            ? new Date(takenAt)
            : undefined,
        updatedAt: new Date(),
      })
      .where(eq(schema.photo.id, id))
      .returning()
    const tagStatements = await preparePhotoTagStatements(id, tags)
    // Tag writes are guarded by photo existence, so an update that affects no
    // row cannot commit partial tag changes alongside its 404 result.
    const statements: BatchStatement[] = [updateStatement, ...tagStatements]
    const results = await db.batch(statements as unknown as Parameters<typeof db.batch>[0])
    const updatedPhoto = (results[0] as Photo[] | undefined)?.[0]

    if (!updatedPhoto)
      throw createError({ statusCode: 404, message: 'photo not found' })

    if (!await purgeGalleryCache(event)) {
      throw createError({
        statusCode: 500,
        message: 'Photo updated, but gallery cache purge failed',
      })
    }

    const tagsByPhotoId = await loadPhotoTags([id])
    return { ...updatedPhoto, tags: tagsByPhotoId.get(id) ?? [] }
  }
  catch (error) {
    // Let our own HTTP errors (e.g. the 404 above) reach the client untouched
    if (error && typeof error === 'object' && 'statusCode' in error)
      throw error

    throw createError({
      statusCode: 500,
      message: 'Failed to update photo',
      cause: error,
    })
  }
})

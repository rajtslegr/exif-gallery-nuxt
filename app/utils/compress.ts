import type { EncodeOptions as AvifOption } from '@jsquash/avif/meta'
import type { EncodeOptions as JpegOption } from '@jsquash/jpeg/meta'
import type { WorkerResizeOptions as ResizeOption } from '@jsquash/resize/meta'
import type { EncodeOptions as WebpOption } from '@jsquash/webp/meta'

interface Jpeg {
  target: 'jpeg'
  encodeOptions?: Partial<JpegOption>
  autoResize?: boolean
}

interface Webp {
  target: 'webp'
  encodeOptions?: Partial<WebpOption>
  autoResize?: boolean
}

interface Avif {
  target: 'avif'
  encodeOptions?: Partial<AvifOption> & {
    bitDepth?: 8
  }
  autoResize?: boolean
}

interface Thumbnail {
  target: 'thumbnail'
  encodeOptions?: Partial<JpegOption>
  resizeOptions?: Partial<ResizeOption> & { width: number, height: number }
}

export type CompressOptions = Jpeg | Webp | Avif | Thumbnail
export interface CompressMultiResultOption {
  jpeg?: Jpeg | boolean
  webp?: Webp | boolean
  avif?: Avif | boolean
  thumbnail?: Thumbnail | boolean
}

export interface compressFiles {
  jpeg?: File | 'loading'
  webp?: File | 'loading'
  avif?: File | 'loading'
  thumbnail?: File | 'loading'
}

export type CompressKeys = keyof compressFiles

const extensionMimeTypes: Record<string, string> = {
  avif: 'image/avif',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

export function normalizeImageFile(file: File): File {
  if (file.type)
    return file

  const extension = file.name.split('.').pop()?.toLowerCase()
  const type = extension ? extensionMimeTypes[extension] : undefined
  if (!type)
    return file

  return new File([file], file.name, {
    type,
    lastModified: file.lastModified,
  })
}

// Never upload a successful subset after another requested variant failed.
// An incomplete set resets to the deliberate complete-original fallback.
export function getCompleteCompressedFiles(files: compressFiles | undefined): compressFiles | undefined {
  if (!files || !Object.values(files).every(file => file instanceof File))
    return undefined
  return files
}

async function decode(file: File): Promise<ImageData> {
  return decodeWorkerPool.addTask({
    file: normalizeImageFile(file),
  })
}

async function encode(imageData: ImageData, filename: string, options?: CompressOptions): Promise<File> {
  return encodeWorkerPool.addTask({ imageData, filename, options })
}

export async function compressImage(file: File, options?: CompressOptions): Promise<File> {
  const imageData = await decode(file)
  return await encode(imageData, file.name, options)
}

export async function compressImageMultiResult(
  file: File,
  options: CompressMultiResultOption,
  completeCallback?: (type: CompressKeys, file: File) => Promise<void>,
): Promise<compressFiles> {
  const imageData = await decode(file)
  const results: compressFiles = {}
  const entries = Object.entries(options) as [CompressKeys, CompressOptions | boolean][]
  const encodeTasks = entries.map(async ([type, option]) => {
    if (!option)
      return
    try {
      const result = await encode(imageData, file.name, option === true
        ? { target: type }
        : option)
      results[type] = result
      await completeCallback?.(type, result)
    }
    catch (error) {
      const message = error instanceof Error
        ? error.message
        : String(error)
      throw new Error(`Failed to encode ${type} variant: ${message}`)
    }
  })
  const encodeResults = await Promise.allSettled(encodeTasks)
  const failures = encodeResults.flatMap((result, index) => {
    if (result.status === 'fulfilled')
      return []
    const type = entries[index]?.[0]
    return [
      { type, error: result.reason as unknown },
    ]
  })
  if (failures.length > 0) {
    throw new AggregateError(
      failures.map(({ error }) => error),
      `Failed to encode image variants: ${failures.map(({ type }) => type).join(', ')}`,
    )
  }
  return results
}

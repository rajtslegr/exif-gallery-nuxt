import { createCuid } from './utils'

// Compression keeps photos far below these limits, but uploads with compression
// disabled send the originals. Leave headroom without letting one request fill
// the bucket or hit the Worker request size limit.
export const MAX_FILE_BYTES = 30 * 1024 * 1024
export const MAX_TOTAL_BYTES = 90 * 1024 * 1024

export type UploadVariant = 'jpeg' | 'webp' | 'avif' | 'thumbnail'
export type ImageFormat = 'jpeg' | 'png' | 'webp' | 'avif'

const formatExtensions: Record<ImageFormat, string> = {
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
  avif: 'avif',
}

const mimeFormats: Record<string, ImageFormat> = {
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
}

const variantFormats: Record<UploadVariant, readonly ImageFormat[]> = {
  // PNG originals use the JPEG fallback column when compression is disabled.
  jpeg: ['jpeg', 'png'],
  webp: ['webp'],
  avif: ['avif'],
  thumbnail: ['jpeg'],
}

export async function detectImageFormat(file: File): Promise<ImageFormat | null> {
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end))

  const isJpeg = bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF
  const isPng = bytes[0] === 0x89
    && ascii(1, 4) === 'PNG'
    && bytes[4] === 0x0D
    && bytes[5] === 0x0A
    && bytes[6] === 0x1A
    && bytes[7] === 0x0A
  const isWebp = ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP'
  const isAvif = ascii(4, 8) === 'ftyp' && ['avif', 'avis'].includes(ascii(8, 12))

  if (isJpeg)
    return 'jpeg'
  if (isPng)
    return 'png'
  if (isWebp)
    return 'webp'
  if (isAvif)
    return 'avif'
  return null
}

/**
 * The MIME type and filename are client supplied, so verify the container
 * signature and derive the stored extension from the detected format.
 */
export async function validateUploadImage(file: File, variant: UploadVariant) {
  const format = await detectImageFormat(file)
  if (!format) {
    throw new Error(`File "${file.name}" is not a supported JPEG, PNG, WebP, or AVIF image`)
  }

  const mimeType = file.type.toLowerCase()
  const declaredFormat = mimeFormats[mimeType]
  if (mimeType && !declaredFormat) {
    throw new Error(`File "${file.name}" has unsupported MIME type "${file.type}"`)
  }
  if (declaredFormat && declaredFormat !== format) {
    throw new Error(`File "${file.name}" declares ${mimeType} but contains ${format} data`)
  }
  if (!variantFormats[variant].includes(format)) {
    throw new Error(`File "${file.name}" cannot be used as the ${variant} variant`)
  }

  return { format, extension: formatExtensions[format] }
}

export async function hasImageSignature(file: File) {
  return await detectImageFormat(file) !== null
}

export function parseFormDate(value: FormDataEntryValue | null) {
  if (typeof value !== 'string' || !value.trim())
    return null

  const input = value.trim()
  const timestamp = /^-?\d+$/.test(input)
    ? Number(input)
    : Number.NaN
  const date = Number.isNaN(timestamp)
    ? new Date(input)
    : new Date(timestamp)
  return Number.isNaN(date.getTime())
    ? null
    : date
}

export function parseFormNumber(value: FormDataEntryValue | null) {
  if (typeof value !== 'string' || !value.trim())
    return null

  const number = Number(value)
  return Number.isFinite(number)
    ? number
    : null
}

/**
 * Compressed variants arrive as "<name>.<ext>" and "<name>_thumb.jpg". Prefer
 * a full-size variant for naming, but allow thumbnail-only uploads to fall back.
 */
export function toPhotoFileName(file: File) {
  return file.name.replace(/\.[^.]+$/, '').replace(/_thumb$/, '') || createCuid()
}

export interface PhotoVariants {
  thumbnail?: string
  webp?: string
  jpeg?: string
  avif?: string
}

/**
 * Cheapest sharp-enough image for tiles and AI requests. Every browser upload
 * writes a thumbnail; the full variants are the fallback for older rows.
 */
export function photoThumbnail(photo: PhotoVariants) {
  const path = photo.thumbnail || photo.webp || photo.jpeg || photo.avif
  if (!path)
    throw new Error('Photo has no Image File')
  return path
}

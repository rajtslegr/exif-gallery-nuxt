export interface PhotoVariants {
  thumbnail?: string | null
  webp?: string | null
  jpeg?: string | null
  avif?: string | null
}

/**
 * Full-size image for detail rendering, SEO, and preloading. Keep each
 * consumer's existing full-size preference, with thumbnail always last.
 */
export function photoImage(photo: PhotoVariants, preferredFormat: 'jpeg' | 'webp' = 'jpeg') {
  const fullSizePath = preferredFormat === 'webp'
    ? photo.webp || photo.jpeg || photo.avif
    : photo.jpeg || photo.webp || photo.avif
  return fullSizePath || photo.thumbnail || undefined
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

import { escapeXml } from './site'

export interface FeedPhoto {
  id: string
  fileName: string
  title?: string | null
  caption?: string | null
  semanticDescription?: string | null
  webp?: string | null
  jpeg?: string | null
  avif?: string | null
  thumbnail?: string | null
  takenAt?: Date | null
  createdAt?: Date | null
  tags: string[]
}

export interface FeedOptions {
  origin: string
  title: string
  description: string
  photos: FeedPhoto[]
}

const IMAGE_MIME_TYPES: Record<string, string> = {
  avif: 'image/avif',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

function withPathMime(path: string, fallbackMime: string) {
  const extension = path.split(/[?#]/)[0]?.split('.').pop()?.toLowerCase()
  const mime = extension ? IMAGE_MIME_TYPES[extension] : undefined
  return { path, mime: mime ?? fallbackMime }
}

function imageVariant(photo: FeedPhoto) {
  if (photo.webp)
    return withPathMime(photo.webp, 'image/webp')
  if (photo.jpeg)
    return withPathMime(photo.jpeg, 'image/jpeg')
  if (photo.avif)
    return withPathMime(photo.avif, 'image/avif')
  if (photo.thumbnail)
    return withPathMime(photo.thumbnail, 'image/jpeg')
  return null
}

function toRfc822(value: Date | null | undefined) {
  return (value ?? new Date()).toUTCString()
}

/**
 * RSS 2.0 for a photo blog: readers get the image through the enclosure and an
 * inline <img> in the description.
 */
export function buildRssFeed({ origin, title, description, photos }: FeedOptions) {
  const newest = photos[0]?.takenAt ?? photos[0]?.createdAt ?? new Date()

  const items = photos.map((photo) => {
    const link = `${origin}/p/${photo.id}`
    const name = photo.title || photo.fileName
    const image = imageVariant(photo)
    const imageUrl = image
      ? `${origin}/photos/${image.path}`
      : null

    // Escaped once as a whole below, so the parts stay raw here
    const body = [
      photo.caption || photo.semanticDescription,
      imageUrl
        ? `<img src="${imageUrl}" alt="${name}">`
        : '',
    ].filter(Boolean).join('\n')

    return [
      '    <item>',
      `      <title>${escapeXml(name)}</title>`,
      `      <link>${escapeXml(link)}</link>`,
      `      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
      `      <pubDate>${toRfc822(photo.takenAt ?? photo.createdAt)}</pubDate>`,
      `      <description>${escapeXml(body)}</description>`,
      image && imageUrl
        ? `      <enclosure url="${escapeXml(imageUrl)}" type="${image.mime}" length="0" />`
        : '',
      ...photo.tags.map(tag => `      <category>${escapeXml(tag)}</category>`),
      '    </item>',
    ].filter(Boolean).join('\n')
  })

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${escapeXml(title)}</title>`,
    `    <link>${escapeXml(`${origin}/`)}</link>`,
    `    <description>${escapeXml(description)}</description>`,
    '    <language>en</language>',
    `    <lastBuildDate>${toRfc822(newest)}</lastBuildDate>`,
    `    <atom:link href="${escapeXml(`${origin}/feed.xml`)}" rel="self" type="application/rss+xml" />`,
    ...items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n')
}

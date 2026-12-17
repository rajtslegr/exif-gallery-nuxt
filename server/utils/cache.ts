/// <reference types="@cloudflare/workers-types" />

import type { H3Event } from 'h3'
import { getResponseHeader, setHeader } from 'h3'

const GALLERY_CACHE_TAGS = ['gallery-photos', 'gallery-tags']
const GALLERY_CACHE_CONTROL = 'public, max-age=0, s-maxage=3600, stale-while-revalidate=60'

interface CachePurgeContext {
  purge: (options: { tags: string[] }) => Promise<CachePurgeResult>
}

interface CloudflareEventContext {
  context?: {
    cache?: CachePurgeContext
  }
  ctx?: {
    cache?: CachePurgeContext
  }
}

export function setGalleryPhotosCacheHeaders(event: H3Event) {
  setHeader(event, 'Cache-Control', GALLERY_CACHE_CONTROL)
  setHeader(event, 'Cache-Tag', 'gallery-photos')
}

export function setGalleryTagsCacheHeaders(event: H3Event) {
  setHeader(event, 'Cache-Control', GALLERY_CACHE_CONTROL)
  setHeader(event, 'Cache-Tag', 'gallery-tags')
}

export function setVaryCookieHeader(event: H3Event) {
  const currentVary = getResponseHeader(event, 'Vary')
  const vary = (Array.isArray(currentVary)
    ? currentVary.join(',')
    : String(currentVary ?? ''))
    .split(',')
    .map(value => value.trim())
    .filter(Boolean)

  if (!vary.some(value => value.toLowerCase() === 'cookie'))
    vary.push('Cookie')

  setHeader(event, 'Vary', vary.join(', '))
}

export function setPrivateCacheHeaders(event: H3Event) {
  setHeader(event, 'Cache-Control', 'private, no-store')
  setVaryCookieHeader(event)
}

function isSuccessfulCachePurgeResult(result: unknown): result is CachePurgeResult {
  if (!result || typeof result !== 'object' || Array.isArray(result))
    return false

  const { errors, success } = result as Partial<CachePurgeResult>
  return success === true && Array.isArray(errors) && errors.length === 0
}

export async function purgeGalleryCache(event: H3Event): Promise<boolean> {
  const cloudflare = (event.context as { cloudflare?: CloudflareEventContext }).cloudflare
  const executionContext = cloudflare?.context ?? cloudflare?.ctx

  if (!executionContext?.cache)
    return process.env.NODE_ENV === 'development'

  try {
    const result: unknown = await executionContext.cache.purge({ tags: GALLERY_CACHE_TAGS })
    return isSuccessfulCachePurgeResult(result)
  }
  catch (error) {
    console.warn('Failed to purge gallery cache:', error)
    return false
  }
}

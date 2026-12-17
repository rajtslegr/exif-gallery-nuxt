import { describe, expect, it } from 'vitest'
import { photoImage, photoThumbnail } from './photo-image'

describe('photoImage', () => {
  it.each(['jpeg', 'webp'] as const)('uses thumbnail as the final fallback with %s preference', (preferredFormat) => {
    expect(photoImage({ thumbnail: 'thumb.jpg' }, preferredFormat)).toBe('thumb.jpg')
  })

  it('preserves the JPEG-first card and preload fallback order', () => {
    expect(photoImage({
      thumbnail: 'thumb.jpg',
      avif: 'photo.avif',
      webp: 'photo.webp',
      jpeg: 'photo.jpg',
    })).toBe('photo.jpg')
    expect(photoImage({ thumbnail: 'thumb.jpg', avif: 'photo.avif' })).toBe('photo.avif')
  })

  it('preserves the WebP-first detail SEO fallback order', () => {
    expect(photoImage({
      thumbnail: 'thumb.jpg',
      avif: 'photo.avif',
      webp: 'photo.webp',
      jpeg: 'photo.jpg',
    }, 'webp')).toBe('photo.webp')
    expect(photoImage({ thumbnail: 'thumb.jpg', jpeg: 'photo.jpg' }, 'webp')).toBe('photo.jpg')
  })

  it('accepts nullable API variants and returns undefined when no image exists', () => {
    expect(photoImage({
      thumbnail: null,
      webp: null,
      jpeg: null,
      avif: null,
    })).toBeUndefined()
    expect(photoImage({
      thumbnail: 'thumb.jpg',
      webp: null,
      jpeg: null,
      avif: null,
    })).toBe('thumb.jpg')
  })
})

describe('photoThumbnail', () => {
  it('continues to prefer a thumbnail for thumbnail-only tiles and AI consumers', () => {
    expect(photoThumbnail({ thumbnail: 'thumb.jpg' })).toBe('thumb.jpg')
    expect(photoThumbnail({ thumbnail: 'thumb.jpg', webp: 'photo.webp' })).toBe('thumb.jpg')
  })
})

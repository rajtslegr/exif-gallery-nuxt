import type { H3Event } from 'h3'
import { createError } from 'h3'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  batch: vi.fn(),
  blobDelete: vi.fn(),
  deleteWhere: vi.fn(),
  findPhoto: vi.fn(),
  findPhotoTags: vi.fn(),
  purgeGalleryCache: vi.fn(),
  requireUserSession: vi.fn(),
  setPrivateCacheHeaders: vi.fn(),
}))

vi.mock('@nuxthub/blob', () => ({
  blob: { delete: mocks.blobDelete },
}))

vi.mock('@nuxthub/db', async () => {
  const schema = await import('../../db/schema')
  return {
    db: {
      batch: mocks.batch,
      delete: () => ({ where: mocks.deleteWhere }),
      query: {
        photo: { findFirst: mocks.findPhoto },
        photoTag: { findMany: mocks.findPhotoTags },
      },
    },
    schema,
  }
})

vi.mock('../../utils/cache', () => ({
  purgeGalleryCache: mocks.purgeGalleryCache,
  setPrivateCacheHeaders: mocks.setPrivateCacheHeaders,
}))

vi.mock('../../utils/tag', () => ({
  dropEmptyTagsStatement: vi.fn(),
  recountTagsStatement: vi.fn(),
}))

type DeleteHandler = (event: H3Event) => Promise<{ success: boolean }>

let handler: DeleteHandler

beforeAll(async () => {
  vi.stubGlobal('eventHandler', (handler: unknown) => handler)
  vi.stubGlobal('requireUserSession', mocks.requireUserSession)
  vi.stubGlobal('createError', createError)
  handler = (await import('./[id].delete')).default as DeleteHandler
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.findPhoto.mockResolvedValue({
    id: 'photo1',
    jpeg: 'photo.jpg',
    webp: null,
    avif: null,
    thumbnail: 'thumbnail.jpg',
  })
  mocks.findPhotoTags.mockResolvedValue([])
  mocks.deleteWhere.mockReturnValue({})
  mocks.batch.mockResolvedValue([])
  mocks.blobDelete.mockResolvedValue(undefined)
  mocks.purgeGalleryCache.mockResolvedValue(true)
})

afterAll(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function event() {
  return {
    context: {
      params: { id: 'photo1' },
    },
  } as unknown as H3Event
}

describe('delete /api/photos/:id', () => {
  it('returns success only after blob and cache cleanup succeed', async () => {
    const request = event()
    await expect(handler(request)).resolves.toEqual({ success: true })
    expect(mocks.setPrivateCacheHeaders).toHaveBeenCalledWith(request)
    expect(mocks.purgeGalleryCache).toHaveBeenCalledWith(request)
  })

  it('reports blob cleanup failure instead of false success', async () => {
    mocks.blobDelete.mockRejectedValueOnce(new Error('blob failed'))

    await expect(handler(event())).rejects.toMatchObject({
      statusCode: 500,
      data: { photoDeleted: true, blobCleanupFailed: true, cachePurged: true },
    })
    expect(mocks.purgeGalleryCache).toHaveBeenCalled()
  })

  it('reports cache purge failure instead of false success', async () => {
    mocks.purgeGalleryCache.mockResolvedValue(false)

    await expect(handler(event())).rejects.toMatchObject({
      statusCode: 500,
      data: { photoDeleted: true, blobCleanupFailed: false, cachePurged: false },
    })
  })
})

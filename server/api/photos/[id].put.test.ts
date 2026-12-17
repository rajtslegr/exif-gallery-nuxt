import type { H3Event } from 'h3'
import { createError } from 'h3'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  batch: vi.fn(),
  loadPhotoTags: vi.fn(),
  preparePhotoTagStatements: vi.fn(),
  purgeGalleryCache: vi.fn(),
  requireUserSession: vi.fn(),
  returning: vi.fn(),
  setPrivateCacheHeaders: vi.fn(),
  set: vi.fn(),
  updateStatement: {},
  tagStatement: {},
  validatedBody: vi.fn(),
  validatedParams: vi.fn(),
  where: vi.fn(),
}))

vi.mock('@nuxthub/db', async () => {
  const schema = await import('../../db/schema')
  return {
    db: {
      batch: mocks.batch,
      update: () => ({ set: mocks.set }),
    },
    schema,
  }
})

vi.mock('h3-zod', async (importOriginal) => {
  const actual = await importOriginal<typeof import('h3-zod')>()
  return {
    ...actual,
    useValidatedBody: mocks.validatedBody,
    useValidatedParams: mocks.validatedParams,
  }
})

vi.mock('../../utils/cache', () => ({
  purgeGalleryCache: mocks.purgeGalleryCache,
  setPrivateCacheHeaders: mocks.setPrivateCacheHeaders,
}))

vi.mock('../../utils/photos', () => ({
  loadPhotoTags: mocks.loadPhotoTags,
}))

vi.mock('../../utils/tag', () => ({
  preparePhotoTagStatements: mocks.preparePhotoTagStatements,
}))

type PutHandler = (event: H3Event) => Promise<unknown>

let handler: PutHandler

beforeAll(async () => {
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  vi.stubGlobal('requireUserSession', mocks.requireUserSession)
  vi.stubGlobal('createError', createError)
  handler = (await import('./[id].put')).default as PutHandler
})

beforeEach(() => {
  vi.clearAllMocks()
  mocks.validatedParams.mockResolvedValue({ id: 'photo1' })
  mocks.validatedBody.mockResolvedValue({ title: 'Updated', tags: 'sunset' })
  mocks.set.mockReturnValue({ where: mocks.where })
  mocks.where.mockReturnValue({ returning: mocks.returning })
  mocks.returning.mockReturnValue(mocks.updateStatement)
  mocks.preparePhotoTagStatements.mockResolvedValue([mocks.tagStatement])
  mocks.batch.mockResolvedValue([
    [
      { id: 'photo1', title: 'Updated' },
    ],
  ])
  mocks.loadPhotoTags.mockResolvedValue(new Map([
    [
      'photo1',
      ['sunset'],
    ],
  ]))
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

describe('put /api/photos/:id', () => {
  it('submits the photo update and tag statements in one batch', async () => {
    const request = event()
    await expect(handler(request)).resolves.toEqual({
      id: 'photo1',
      title: 'Updated',
      tags: ['sunset'],
    })

    expect(mocks.preparePhotoTagStatements).toHaveBeenCalledWith('photo1', 'sunset')
    expect(mocks.batch).toHaveBeenCalledTimes(1)
    expect(mocks.batch.mock.calls[0]?.[0]).toEqual([
      mocks.updateStatement,
      mocks.tagStatement,
    ])
    expect(mocks.setPrivateCacheHeaders).toHaveBeenCalledWith(request)
  })

  it('reports a cache purge failure after the batch', async () => {
    mocks.purgeGalleryCache.mockResolvedValue(false)

    await expect(handler(event())).rejects.toMatchObject({
      statusCode: 500,
    })
    expect(mocks.batch).toHaveBeenCalledTimes(1)
  })

  it('preserves the not-found result from the update', async () => {
    mocks.batch.mockResolvedValue([[]])

    await expect(handler(event())).rejects.toMatchObject({
      statusCode: 404,
    })
    expect(mocks.purgeGalleryCache).not.toHaveBeenCalled()
  })
})

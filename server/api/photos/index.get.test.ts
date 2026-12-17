import type { H3Event } from 'h3'
import { setHeader } from 'h3'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  getUserSession: vi.fn(),
  loadPhotoTags: vi.fn(),
  validatedQuery: vi.fn(),
}))

vi.mock('@nuxthub/db', async () => {
  const schema = await import('../../db/schema')
  return {
    db: {
      query: {
        photo: { findMany: mocks.findMany },
      },
    },
    schema,
  }
})

vi.mock('h3-zod', async (importOriginal) => {
  const actual = await importOriginal<typeof import('h3-zod')>()
  return {
    ...actual,
    useValidatedQuery: mocks.validatedQuery,
  }
})

vi.mock('../../utils/photos', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/photos')>()
  return {
    ...actual,
    loadPhotoTags: mocks.loadPhotoTags,
  }
})

type IndexHandler = (event: H3Event) => Promise<unknown>

let handler: IndexHandler

beforeAll(async () => {
  vi.stubGlobal('eventHandler', (handler: unknown) => handler)
  vi.stubGlobal('getUserSession', mocks.getUserSession)
  vi.stubGlobal('schema', await import('../../db/schema'))
  handler = (await import('./index.get')).default as IndexHandler
})

beforeEach(() => {
  vi.clearAllMocks()
  mocks.findMany.mockResolvedValue([])
  mocks.loadPhotoTags.mockResolvedValue(new Map())
  mocks.getUserSession.mockResolvedValue({ user: undefined })
  mocks.validatedQuery.mockResolvedValue({
    limit: 20,
    offset: 0,
    orderBy: 'takenAt',
    order: 'desc',
  })
})

afterAll(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function event() {
  const headers = new Map<string, string>()
  const request = {
    context: {},
    node: {
      req: { headers: {} },
      res: {
        getHeader: (name: string) => headers.get(name.toLowerCase()),
        setHeader: (name: string, value: string) => headers.set(name.toLowerCase(), value),
      },
    },
  } as unknown as H3Event
  return { headers, request }
}

describe('get /api/photos cache headers', () => {
  it('varies shared-cacheable anonymous responses by cookie', async () => {
    const { headers, request } = event()
    setHeader(request, 'Vary', 'Accept-Encoding')

    await handler(request)

    expect(headers.get('cache-control')).toContain('s-maxage=3600')
    expect(headers.get('cache-tag')).toBe('gallery-photos')
    expect(headers.get('vary')).toBe('Accept-Encoding, Cookie')
  })

  it('keeps admin responses private and does not duplicate cookie variation', async () => {
    const { headers, request } = event()
    mocks.getUserSession.mockResolvedValue({
      user: { id: 'admin' },
    })
    setHeader(request, 'Vary', 'Accept-Encoding, cookie')

    await handler(request)

    expect(headers.get('cache-control')).toBe('private, no-store')
    expect(headers.get('vary')).toBe('Accept-Encoding, cookie')
    expect(headers.get('vary')?.match(/cookie/gi)).toHaveLength(1)
  })
})

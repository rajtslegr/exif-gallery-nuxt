import type { H3Event } from 'h3'
import { setHeader } from 'h3'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { purgeGalleryCache, setPrivateCacheHeaders } from './cache'

function mockEvent(context: Record<string, unknown> = {}) {
  const headers = new Map<string, string>()
  const event = {
    context,
    node: {
      req: { headers: {} },
      res: {
        getHeader: (name: string) => headers.get(name.toLowerCase()),
        setHeader: (name: string, value: string) => headers.set(name.toLowerCase(), value),
      },
    },
  } as unknown as H3Event

  return { event, headers }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('private cache headers', () => {
  it('prevents storage and varies the response by cookie', () => {
    const { event, headers } = mockEvent()
    setHeader(event, 'Vary', 'Accept-Encoding')

    setPrivateCacheHeaders(event)
    setPrivateCacheHeaders(event)

    expect(headers.get('cache-control')).toBe('private, no-store')
    expect(headers.get('vary')).toBe('Accept-Encoding, Cookie')
  })
})

describe('purgeGalleryCache', () => {
  function eventWithPurgeResult(result: unknown) {
    const purge = vi.fn().mockResolvedValue(result)
    const { event } = mockEvent({
      cloudflare: {
        context: {
          cache: { purge },
        },
      },
    })
    return { event, purge }
  }

  it('reports a successful contract-shaped purge', async () => {
    const { event, purge } = eventWithPurgeResult({ success: true, errors: [] })

    await expect(purgeGalleryCache(event)).resolves.toBe(true)
    expect(purge).toHaveBeenCalledWith({
      tags: ['gallery-photos', 'gallery-tags'],
    })
  })

  it('fails closed when the purge result reports failure', async () => {
    const { event } = eventWithPurgeResult({
      success: false,
      errors: [
        { code: 1000, message: 'purge failed' },
      ],
    })

    await expect(purgeGalleryCache(event)).resolves.toBe(false)
  })

  it('fails closed when a successful result contains errors', async () => {
    const { event } = eventWithPurgeResult({
      success: true,
      errors: [
        { code: 1000, message: 'purge failed' },
      ],
    })

    await expect(purgeGalleryCache(event)).resolves.toBe(false)
  })

  it.each([
    undefined,
    false,
    null,
    [],
    { success: false },
    { success: true },
    { success: true, errors: undefined },
    { success: 'true', errors: [] },
  ])('fails closed for a malformed purge result: %j', async (result) => {
    const { event } = eventWithPurgeResult(result)
    await expect(purgeGalleryCache(event)).resolves.toBe(false)
  })

  it('reports a rejected purge instead of hiding it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const purge = vi.fn().mockRejectedValue(new Error('purge failed'))
    const { event } = mockEvent({
      cloudflare: {
        context: {
          cache: { purge },
        },
      },
    })

    await expect(purgeGalleryCache(event)).resolves.toBe(false)
  })

  it('allows a missing cache only in explicit local development', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    const { event } = mockEvent()
    await expect(purgeGalleryCache(event)).resolves.toBe(true)
  })

  it('fails closed when production has no cache purger', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const { event } = mockEvent({
      cloudflare: {
        context: {},
      },
    })

    await expect(purgeGalleryCache(event)).resolves.toBe(false)
  })
})

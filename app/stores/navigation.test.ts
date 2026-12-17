import { createPinia, defineStore, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

vi.stubGlobal('defineStore', defineStore)
const { useNavigationStore } = await import('./navigation')

interface PhotosResponse {
  data: IPhoto[]
  hasMore: boolean
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function photo(id: string): IPhoto {
  return { id } as IPhoto
}

describe('navigation store request context', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    setActivePinia(createPinia())
    fetchMock.mockReset()

    vi.stubGlobal('ref', ref)
    vi.stubGlobal('useSessionStorage', <T>(_key: string, initialValue: T) => ref(initialValue))
    vi.stubGlobal('$fetch', fetchMock)
    vi.stubGlobal('deserializePhoto', (value: IPhoto) => value)
    vi.stubGlobal('getErrorMessage', () => 'Could not load more photos')
    vi.stubGlobal('toast', {
      error: vi.fn(),
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('does not append an old context response or clear the new context loading state', async () => {
    const oldResponse = deferred<PhotosResponse>()
    const newResponse = deferred<PhotosResponse>()
    fetchMock
      .mockReturnValueOnce(oldResponse.promise)
      .mockReturnValueOnce(newResponse.promise)

    const store = useNavigationStore()
    store.setContext(
      {
        type: 'tag',
        params: { tag: 'old' },
      },
      [
        photo('old-1'),
      ],
      true,
      12,
    )
    const oldLoad = store.loadMorePhotos()

    store.setContext(
      {
        type: 'tag',
        params: { tag: 'new' },
      },
      [
        photo('new-1'),
      ],
      true,
      12,
    )

    expect(store.loading).toBe(false)
    const newLoad = store.loadMorePhotos()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1]?.[1]).toEqual({
      params: { tag: 'new', limit: 12, offset: 1 },
    })

    oldResponse.resolve({
      data: [
        photo('old-2'),
      ],
      hasMore: false,
    })
    await oldLoad

    expect(store.photoIds).toEqual(['new-1'])
    expect(store.hasMore).toBe(true)
    expect(store.loading).toBe(true)

    newResponse.resolve({
      data: [
        photo('new-2'),
      ],
      hasMore: false,
    })
    await newLoad

    expect(store.photoIds).toEqual(['new-1', 'new-2'])
    expect(store.hasMore).toBe(false)
    expect(store.loading).toBe(false)
  })

  it('does not resolve next-photo navigation from a replaced context', async () => {
    const oldResponse = deferred<PhotosResponse>()
    fetchMock.mockReturnValueOnce(oldResponse.promise)

    const store = useNavigationStore()
    store.setContext(
      {
        type: 'tag',
        params: { tag: 'old' },
      },
      [
        photo('old-1'),
      ],
      true,
      12,
    )
    const nextId = store.getNextId('old-1')

    store.setContext(
      {
        type: 'tag',
        params: { tag: 'new' },
      },
      [
        photo('new-1'),
        photo('new-2'),
      ],
      false,
      12,
    )
    oldResponse.resolve({
      data: [
        photo('old-2'),
      ],
      hasMore: false,
    })

    await expect(nextId).resolves.toBeNull()
    expect(store.photoIds).toEqual(['new-1', 'new-2'])
  })
})

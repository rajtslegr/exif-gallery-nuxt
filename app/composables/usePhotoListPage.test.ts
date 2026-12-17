// @vitest-environment node

import type { MaybeRef, Ref } from 'vue'
import type { NavigationType } from '../stores/navigation'
import type { PhotoListParams } from './usePhotoListPage'
import { defaultWindow } from '@vueuse/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref, toValue } from 'vue'
import { usePhotoListPage } from './usePhotoListPage'

interface PhotosResponse {
  data: IPhoto[]
  hasMore: boolean
}

interface FetchResult {
  data: Ref<PhotosResponse>
}

interface InfiniteScrollOptions {
  distance: number
  canLoadMore: () => boolean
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

describe('usePhotoListPage SSR and deferred seeding', () => {
  const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const photos = ref<IPhoto[]>([])
  const hasMore = ref(true)
  const loading = ref(false)
  const loadMore = vi.fn(() => Promise.resolve())
  const setupNavigation = vi.fn()
  const fetchMock = vi.fn<(url: string, options: { params: Record<string, unknown> }) => Promise<FetchResult>>()
  const infiniteScrollMock = vi.fn((
    _target: unknown,
    _loadMore: () => Promise<void>,
    _options: InfiniteScrollOptions,
  ) => {})
  const navigationSetupMock = vi.fn((
    _type: NavigationType,
    _params: MaybeRef<PhotoListParams | undefined>,
    _photos: Ref<IPhoto[]>,
    _hasMore: Ref<boolean>,
    _limit: number,
  ) => ({ setupNavigation }))

  beforeEach(() => {
    Reflect.deleteProperty(globalThis, 'window')
    photos.value = []
    hasMore.value = true
    loading.value = false
    loadMore.mockClear()
    setupNavigation.mockClear()
    fetchMock.mockReset()
    infiniteScrollMock.mockClear()
    navigationSetupMock.mockClear()

    vi.stubGlobal('computed', computed)
    vi.stubGlobal('toValue', toValue)
    vi.stubGlobal('deserializePhoto', (value: IPhoto) => value)
    vi.stubGlobal('useFetch', fetchMock)
    vi.stubGlobal('useInfiniteScroll', infiniteScrollMock)
    vi.stubGlobal('useNavigationSetup', navigationSetupMock)
    vi.stubGlobal('usePhotosInfinite', (
      _params: MaybeRef<PhotoListParams>,
      _limit: number,
    ) => ({ photos, hasMore, loadMore, loading }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    if (originalWindowDescriptor)
      Object.defineProperty(globalThis, 'window', originalWindowDescriptor)
  })

  it('seeds deferred fetch data and registers infinite scroll without window', async () => {
    const response = deferred<FetchResult>()
    fetchMock.mockReturnValueOnce(response.promise)
    const params = ref<PhotoListParams>({ orderBy: 'asc' })

    expect(defaultWindow).toBeUndefined()
    expect(Object.getOwnPropertyDescriptor(globalThis, 'window')).toBeUndefined()

    const pagePromise = usePhotoListPage('grid', params, 24, 480)

    expect(fetchMock).toHaveBeenCalledWith('/api/photos', {
      params: { orderBy: 'asc', limit: 24, offset: 0 },
    })
    expect(infiniteScrollMock).not.toHaveBeenCalled()

    response.resolve({
      data: ref({
        data: [
          photo('first'),
        ],
        hasMore: false,
      }),
    })
    const page = await pagePromise

    expect(page.photos.value.map(item => item.id)).toEqual(['first'])
    expect(page.hasMore.value).toBe(false)
    expect(infiniteScrollMock).toHaveBeenCalledTimes(1)
    expect(infiniteScrollMock.mock.calls[0]?.[0]).toBeUndefined()
    expect(infiniteScrollMock.mock.calls[0]?.[1]).toBe(loadMore)

    const options = infiniteScrollMock.mock.calls[0]?.[2]
    expect(options?.distance).toBe(480)
    expect(options?.canLoadMore()).toBe(false)
    hasMore.value = true
    expect(options?.canLoadMore()).toBe(true)
    expect(setupNavigation).toHaveBeenCalledTimes(1)
  })

  it('does not seed a deferred old-params response into a replacement list state', async () => {
    const response = deferred<FetchResult>()
    fetchMock.mockReturnValueOnce(response.promise)
    const params = ref<PhotoListParams>({ orderBy: 'newest' })
    const pagePromise = usePhotoListPage('grid', params, 24)

    params.value = { orderBy: 'oldest' }
    photos.value = []
    const replacementPhotos = photos.value
    hasMore.value = false

    response.resolve({
      data: ref({
        data: [
          photo('stale'),
        ],
        hasMore: true,
      }),
    })
    await pagePromise

    expect(photos.value).toBe(replacementPhotos)
    expect(photos.value).toEqual([])
    expect(hasMore.value).toBe(false)
    expect(infiniteScrollMock).toHaveBeenCalledTimes(1)
    expect(navigationSetupMock).toHaveBeenCalledTimes(1)

    const navigationParams = navigationSetupMock.mock.calls[0]?.[1]
    expect(toValue(navigationParams)).toEqual({ orderBy: 'oldest' })
  })
})

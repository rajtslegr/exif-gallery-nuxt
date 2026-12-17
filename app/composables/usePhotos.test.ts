import type { InfiniteState } from '../stores/photos'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, nextTick, ref, shallowRef, toValue, watch } from 'vue'
import { getErrorMessage } from '../utils/error'
import { useDeletePhoto, usePhotosInfinite } from './usePhotos'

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

function nitroError(outcome: unknown, message = 'Photo deleted, but cleanup failed') {
  return Object.assign(new Error(message), {
    data: {
      statusCode: 500,
      message,
      data: outcome,
    },
  })
}

describe('usePhotosInfinite', () => {
  const states = new Map<string, InfiniteState>()
  const fetchMock = vi.fn()
  const getState = vi.fn((key: string) => {
    const existing = states.get(key)
    if (existing)
      return existing

    const state: InfiniteState = {
      photos: ref<IPhoto[]>([]),
      hasMore: ref(true),
    }
    states.set(key, state)
    return state
  })

  beforeEach(() => {
    states.clear()
    fetchMock.mockReset()
    getState.mockClear()

    vi.stubGlobal('computed', computed)
    vi.stubGlobal('ref', ref)
    vi.stubGlobal('shallowRef', shallowRef)
    vi.stubGlobal('toValue', toValue)
    vi.stubGlobal('watch', watch)
    vi.stubGlobal('$fetch', fetchMock)
    vi.stubGlobal('usePhotosStore', () => ({ getState }))
    vi.stubGlobal('deserializePhoto', (value: IPhoto) => value)
    vi.stubGlobal('getErrorMessage', () => 'Failed to get photos')
    vi.stubGlobal('toast', {
      error: vi.fn(),
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('ignores an old key response without blocking or clearing the new key request', async () => {
    const firstResponse = deferred<PhotosResponse>()
    const secondResponse = deferred<PhotosResponse>()
    fetchMock
      .mockReturnValueOnce(firstResponse.promise)
      .mockReturnValueOnce(secondResponse.promise)

    const params = ref({ orderBy: 'newest' })
    const list = usePhotosInfinite(params, 12)
    const firstLoad = list.loadMore()

    expect(list.loading.value).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    params.value = { orderBy: 'oldest' }
    await nextTick()

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1]?.[1]).toEqual({
      params: { orderBy: 'oldest', limit: 12, offset: 0 },
    })
    expect(list.loading.value).toBe(true)

    firstResponse.resolve({
      data: [
        photo('old-result'),
      ],
      hasMore: false,
    })
    await firstLoad

    expect(list.photos.value).toEqual([])
    expect(list.hasMore.value).toBe(true)
    expect(list.loading.value).toBe(true)

    secondResponse.resolve({
      data: [
        photo('new-result'),
      ],
      hasMore: false,
    })
    await vi.waitFor(() => {
      expect(list.photos.value.map(item => item.id)).toEqual(['new-result'])
    })

    expect(list.hasMore.value).toBe(false)
    expect(list.loading.value).toBe(false)

    const [oldState, newState] = [
      ...states.values(),
    ]
    expect(oldState?.photos.value).toEqual([])
    expect(oldState?.hasMore.value).toBe(true)
    expect(newState?.photos.value.map(item => item.id)).toEqual(['new-result'])
  })
})

describe('useDeletePhoto', () => {
  const fetchMock = vi.fn()
  const toastError = vi.fn()
  const toastSuccess = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset()
    toastError.mockClear()
    toastSuccess.mockClear()
    vi.spyOn(console, 'error').mockImplementation(() => {})

    vi.stubGlobal('ref', ref)
    vi.stubGlobal('$fetch', fetchMock)
    vi.stubGlobal('useI18n', () => ({
      t: (key: string) => key,
    }))
    vi.stubGlobal('getErrorMessage', getErrorMessage)
    vi.stubGlobal('toast', {
      error: toastError,
      success: toastSuccess,
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('returns true and shows the cleanup error when Nitro confirms the row was deleted', async () => {
    fetchMock.mockRejectedValueOnce(nitroError({
      photoDeleted: true,
      blobCleanupFailed: true,
      cachePurged: false,
    }))
    const { deletePhoto, deletingPhoto } = useDeletePhoto()

    await expect(deletePhoto('photo-1')).resolves.toBe(true)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/api/photos/photo-1', { method: 'DELETE' })
    expect(toastSuccess).not.toHaveBeenCalled()
    expect(toastError).toHaveBeenCalledWith('toast.delete_failed', {
      description: 'Photo deleted, but cleanup failed',
    })
    expect(deletingPhoto.value).toBeUndefined()
  })

  it('returns false for an ordinary failure before deletion', async () => {
    fetchMock.mockRejectedValueOnce(new Error('Network unavailable'))
    const { deletePhoto, deletingPhoto } = useDeletePhoto()

    await expect(deletePhoto('photo-1')).resolves.toBe(false)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(toastSuccess).not.toHaveBeenCalled()
    expect(toastError).toHaveBeenCalledWith('toast.delete_failed', {
      description: 'Network unavailable',
    })
    expect(deletingPhoto.value).toBeUndefined()
  })

  it('returns true and shows success for a successful delete', async () => {
    fetchMock.mockResolvedValueOnce({ success: true })
    const { deletePhoto, deletingPhoto } = useDeletePhoto()

    await expect(deletePhoto('photo-1')).resolves.toBe(true)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(toastSuccess).toHaveBeenCalledWith('toast.delete_success')
    expect(toastError).not.toHaveBeenCalled()
    expect(deletingPhoto.value).toBeUndefined()
  })

  it.each([
    {
      case: 'missing',
      outcome: { blobCleanupFailed: true, cachePurged: false },
    },
    {
      case: 'malformed',
      outcome: { photoDeleted: 'true', blobCleanupFailed: true, cachePurged: false },
    },
  ])('returns false when the photoDeleted flag is $case', async ({ outcome }) => {
    fetchMock.mockRejectedValueOnce(nitroError(outcome, 'Delete request failed'))
    const { deletePhoto } = useDeletePhoto()

    await expect(deletePhoto('photo-1')).resolves.toBe(false)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(toastSuccess).not.toHaveBeenCalled()
    expect(toastError).toHaveBeenCalledWith('toast.delete_failed', {
      description: 'Delete request failed',
    })
  })
})

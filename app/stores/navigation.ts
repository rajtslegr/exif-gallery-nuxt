import type { SerializeObject } from 'nitropack'

export type NavigationType = 'home' | 'tag' | 'camera' | 'lens' | 'grid' | 'admin' | 'direct'

export interface NavigationContext {
  type: NavigationType
  params?: {
    tag?: string
    camera?: string
    lens?: string
    orderBy?: string
    order?: string
    search?: string
  }
}

export interface NavigationState {
  context: NavigationContext | null
  photoIds: string[]
  hasMore: boolean
  loading: boolean
  offset: number
  limit: number
}

export const useNavigationStore = defineStore('navigation', () => {
  // Persisted in sessionStorage so a refresh keeps the context
  const context = useSessionStorage<NavigationContext | null>('nav-context', null)
  const photoIds = useSessionStorage<string[]>('nav-photo-ids', [])
  const hasMore = useSessionStorage<boolean>('nav-has-more', false)
  const offset = useSessionStorage<number>('nav-offset', 0)
  const limit = useSessionStorage<number>('nav-limit', 12)

  // Local state, not persisted
  const loading = ref(false)
  let contextVersion = 0
  let latestRequest = 0

  function invalidatePendingRequest() {
    contextVersion++
    latestRequest++
    loading.value = false
  }

  // Set the browsing context
  function setContext(
    navContext: NavigationContext,
    initialPhotos: IPhoto[],
    initialHasMore: boolean,
    initialLimit: number,
  ) {
    invalidatePendingRequest()
    context.value = navContext
    photoIds.value = initialPhotos.map(p => p.id)
    hasMore.value = initialHasMore
    offset.value = initialPhotos.length
    limit.value = initialLimit
  }

  // Clear the context
  function clearContext() {
    invalidatePendingRequest()
    context.value = null
    photoIds.value = []
    hasMore.value = false
    offset.value = 0
    limit.value = 12
  }

  // Check for a valid browsing context
  function hasValidContext(photoId: string): boolean {
    if (!context.value)
      return false
    return photoIds.value.includes(photoId)
  }

  // Get the index of the current photo in the queue
  function getCurrentIndex(photoId: string): number {
    return photoIds.value.indexOf(photoId)
  }

  // Whether there is a previous photo
  function hasPrev(photoId: string): boolean {
    const index = getCurrentIndex(photoId)
    return index > 0
  }

  // Whether there is a next photo
  function hasNext(photoId: string): boolean {
    const index = getCurrentIndex(photoId)
    if (index === -1)
      return false
    if (index < photoIds.value.length - 1)
      return true
    return hasMore.value
  }

  // Get the previous photo id
  function getPrevId(photoId: string): string | null {
    const index = getCurrentIndex(photoId)
    if (index <= 0)
      return null
    return photoIds.value[index - 1] ?? null
  }

  // Get the next photo id
  async function getNextId(photoId: string): Promise<string | null> {
    const index = getCurrentIndex(photoId)
    if (index === -1)
      return null

    // If the next photo is already queued
    if (index < photoIds.value.length - 1) {
      return photoIds.value[index + 1] ?? null
    }

    // Needs to load more
    if (hasMore.value) {
      const requestContextVersion = contextVersion
      await loadMorePhotos()
      if (requestContextVersion !== contextVersion)
        return null
      return photoIds.value[index + 1] ?? null
    }

    return null
  }

  // Load more photos
  async function loadMorePhotos(): Promise<void> {
    const targetContext = context.value
    if (loading.value || !hasMore.value || !targetContext)
      return

    const request = ++latestRequest
    const requestContextVersion = contextVersion
    const requestParams = { ...targetContext.params }
    const requestLimit = limit.value
    const requestOffset = offset.value
    const isStale = () => request !== latestRequest
      || requestContextVersion !== contextVersion

    loading.value = true

    try {
      const response = await $fetch('/api/photos', {
        params: {
          ...requestParams,
          limit: requestLimit,
          offset: requestOffset,
        },
      })

      if (isStale())
        return

      const newPhotos = (response.data as unknown as SerializeObject<APIDataPhoto>[]).map(deserializePhoto)

      hasMore.value = response.hasMore
      photoIds.value.push(...newPhotos.map(p => p.id))
      offset.value = requestOffset + newPhotos.length
    }
    catch (error) {
      if (isStale())
        return

      console.error('Failed to load more photos:', error)
      toast.error('Failed to load', {
        description: getErrorMessage(error, 'Could not load more photos'),
      })
    }
    finally {
      if (request === latestRequest)
        loading.value = false
    }
  }

  return {
    context,
    photoIds,
    hasMore,
    loading,
    setContext,
    clearContext,
    hasValidContext,
    getCurrentIndex,
    hasPrev,
    hasNext,
    getPrevId,
    getNextId,
    loadMorePhotos,
  }
})

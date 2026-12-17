import type { NavigationContext } from '../stores/navigation'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, nextTick, ref, toValue, watch } from 'vue'
import { useNavigationSetup } from './usePhotoNavigation'

function photo(id: string): IPhoto {
  return { id } as IPhoto
}

describe('useNavigationSetup', () => {
  const setContext = vi.fn()

  beforeEach(() => {
    setContext.mockClear()
    vi.stubGlobal('computed', computed)
    vi.stubGlobal('toValue', toValue)
    vi.stubGlobal('watch', watch)
    vi.stubGlobal('useNavigationStore', () => ({ setContext }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('updates the browsing context when reactive params change', async () => {
    const params = ref<NavigationContext['params']>({ orderBy: 'asc' })
    const photos = ref<IPhoto[]>([
      photo('one'),
    ])
    const hasMore = ref(true)
    const { setupNavigation } = useNavigationSetup('grid', params, photos, hasMore, 36)

    setupNavigation()
    expect(setContext).toHaveBeenLastCalledWith(
      {
        type: 'grid',
        params: { orderBy: 'asc' },
      },
      photos.value,
      true,
      36,
    )

    setContext.mockClear()
    params.value = { orderBy: 'desc', search: 'mountains' }
    await nextTick()

    expect(setContext).toHaveBeenCalledTimes(1)
    expect(setContext).toHaveBeenCalledWith(
      {
        type: 'grid',
        params: { orderBy: 'desc', search: 'mountains' },
      },
      photos.value,
      true,
      36,
    )
  })
})

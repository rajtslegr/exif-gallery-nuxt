<script setup lang="ts">
import type { SerializeObject } from 'nitropack'
import pLimit from 'p-limit'
import { usePhotosStore } from '~/stores/photos'

const { loggedIn } = useUserSession()
const { orderBy, order } = usePhotoSort()

const LIMIT = 36
const params = computed(() => ({
  orderBy: orderBy.value,
  order: order.value,
}))

const { photos, hasMore, loadMore, loading } = usePhotosInfinite(params, LIMIT)

useInfiniteScroll(window, loadMore, {
  distance: 320,
  canLoadMore: () => hasMore.value,
})

const selectedPhoto = ref<IPhoto>()
const editOpen = ref(false)

function openEditDialog(photo: IPhoto) {
  selectedPhoto.value = photo
  editOpen.value = true
}

// ---- Batch AI tagging ----
const { config: aiConfig } = useAIConfig()
const pStore = usePhotosStore()
const { t } = useI18n()

const selectMode = ref(false)
const selected = ref<Map<string, IPhoto>>(new Map())
const selecting = ref(false)
const tagging = ref<{ done: number, total: number } | null>(null)

const { deletingPhoto, deletePhoto: _deletePhoto } = useDeletePhoto()
async function deletePhoto(photo: IPhoto) {
  // The list must only lose the tile once the server confirmed the delete.
  if (!await _deletePhoto(photo.id))
    return

  photos.value = photos.value.filter(item => item.id !== photo.id)
  selected.value.delete(photo.id)
}

function needsTags(photo: IPhoto) {
  return !photo.title && !photo.caption && !photo.semanticDescription && !photo.tags?.length
}

function toggleSelect(photo: IPhoto, checked: boolean) {
  // The Map is reactive, so no copy per click
  checked
    ? selected.value.set(photo.id, photo)
    : selected.value.delete(photo.id)
}

// The dashboard only holds the first page of the infinite list, so "untagged"
// has to walk every page; otherwise a batch silently stops after the loaded tiles
async function selectUntagged() {
  selecting.value = true
  try {
    const untagged = new Map<string, IPhoto>()
    let offset = 0
    while (true) {
      const response = await $fetch('/api/photos', {
        params: { ...params.value, limit: 100, offset },
      })
      response.data.forEach((raw) => {
        const photo = deserializePhoto(raw)
        if (needsTags(photo))
          untagged.set(photo.id, photo)
      })
      if (!response.hasMore)
        break
      offset += response.data.length
    }
    selected.value = untagged
  }
  catch (error) {
    console.error('Failed to load untagged photos', error)
    toast.error(t('batch_tag.load_failed'), {
      description: getErrorMessage(error, 'Failed to load photos'),
    })
  }
  finally {
    selecting.value = false
  }
}

const tagLimit = pLimit(1)
async function tagPhoto(photo: IPhoto) {
  const blob = await fetch(`/photos/${photoThumbnail(photo)}`).then(r => r.blob())
  // Providers throttle and drop connections; without a retry a single 429 leaves
  // the photo permanently untagged in the middle of a batch.
  const ai = await withRetry(
    () => tagLimit(() => getAiImageAnalysis(new File([blob], 'thumbnail', { type: blob.type }), false)),
    {
      attempts: 3,
      baseDelay: 800,
      maxDelay: 5000,
      shouldRetry: (error) => {
        const status = getErrorStatus(error)
        return status === undefined || status === 429 || status >= 500
      },
    },
  )
  if (!ai.title && !ai.caption && !ai.tags.length)
    throw new Error(t('batch_tag.no_result'))

  // Store the saved row, not the AI guess: the server owns tag normalization and
  // the edit dialog must show exactly what the database holds
  const saved = await $fetch<SerializeObject<APIDataPhoto>>(`/api/photos/${photo.id}`, {
    method: 'PUT',
    body: {
      title: ai.title,
      caption: ai.caption,
      semanticDescription: ai.semanticDescription,
      tags: ai.tags.join(','),
    },
  })
  pStore.updatePhoto(deserializePhoto(saved))
}

const taggingPhoto = ref<string>()

async function tagOne(photo: IPhoto) {
  if (!aiConfig.value.enabled) {
    toast.error(t('batch_tag.ai_disabled'))
    return
  }
  taggingPhoto.value = photo.id
  try {
    await tagPhoto(photo)
    toggleSelect(photo, false)
    toast.success(t('batch_tag.tagged_one'))
  }
  catch (error: unknown) {
    console.error('AI tag failed', photo.id, error)
    toast.error(t('batch_tag.photo_failed'), {
      description: getErrorMessage(error, 'AI analysis failed'),
    })
  }
  finally {
    taggingPhoto.value = undefined
  }
}

async function tagSelected() {
  if (!aiConfig.value.enabled) {
    toast.error(t('batch_tag.ai_disabled'))
    return
  }
  const targets = [
    ...selected.value.values(),
  ]
  tagging.value = { done: 0, total: targets.length }
  const failed: string[] = []
  for (const photo of targets) {
    try {
      await tagPhoto(photo)
      toggleSelect(photo, false)
    }
    catch (error: unknown) {
      failed.push(photo.fileName)
      console.error('Batch tag failed', photo.id, error)
    }
    finally {
      tagging.value.done++
    }
  }
  tagging.value = null
  failed.length
    ? toast.error(t('batch_tag.done_with_errors', { count: failed.length }), {
        description: failed.join(', '),
      })
    : toast.success(t('batch_tag.done'))
}
</script>

<template>
  <div class="mx-auto p-4 flex flex-col gap-4 max-w-[1600px]">
    <div class="flex flex-wrap gap-2 items-center">
      <h1 class="text-xl font-medium mr-auto">
        {{ $t('header.admin_dashboard') }}
      </h1>
      <template v-if="photos.length">
        <Button
          :variant="selectMode ? 'default' : 'outline'"
          size="sm"
          :disabled="!!tagging"
          @click="selectMode = !selectMode; selected.clear()"
        >
          <div class="i-lucide-check-square" />
          <span>{{ $t('batch_tag.select') }}</span>
        </Button>
        <template v-if="selectMode">
          <Button variant="outline" size="sm" :disabled="!!tagging || selecting" @click="selectUntagged">
            <span>{{ selecting ? $t('batch_tag.selecting') : $t('batch_tag.select_untagged') }}</span>
          </Button>
          <Button
            size="sm"
            :disabled="!selected.size || !!tagging || !aiConfig.enabled"
            @click="tagSelected"
          >
            <div class="i-lucide-sparkles" />
            <span v-if="tagging">{{ $t('batch_tag.progress', { done: tagging.done, total: tagging.total }) }}</span>
            <span v-else>{{ $t('batch_tag.run', { count: selected.size }) }}</span>
          </Button>
        </template>
      </template>
      <NuxtLinkLocale to="/admin/upload">
        <Button variant="outline" size="sm">
          <div class="i-lucide-upload" />
          <span>{{ $t('go_to_upload') }}</span>
        </Button>
      </NuxtLinkLocale>
    </div>

    <div
      v-if="(photos && photos.length) || loading"
      class="gap-px grid grid-cols-3 md:gap-1 2xl:grid-cols-8 lg:grid-cols-5 sm:grid-cols-4 xl:grid-cols-6"
    >
      <AdminPhotoTile
        v-for="photo in photos"
        :key="photo.id"
        :photo="photo"
        :select-mode="selectMode"
        :selected="selected.has(photo.id)"
        :tagging="taggingPhoto === photo.id"
        :deleting="deletingPhoto === photo.id"
        :tag-disabled="!loggedIn || !!tagging || !!taggingPhoto || !aiConfig.enabled"
        @select="toggleSelect(photo, $event)"
        @edit="openEditDialog(photo)"
        @tag="tagOne(photo)"
        @delete="deletePhoto(photo)"
      />
      <template v-if="loading">
        <Skeleton
          v-for="i in LIMIT"
          :key="i"
          class="w-full aspect-square"
        />
      </template>
    </div>

    <div
      v-else
      class="py-16 text-center flex flex-col gap-3 items-center justify-center"
    >
      <div class="i-lucide-image-off text-10 text-muted-foreground" />
      <p class="text-sm text-muted-foreground">
        {{ $t('no_photos') }}
      </p>
      <NuxtLinkLocale to="/admin/upload">
        <Button size="sm">
          {{ $t('go_to_upload') }}
        </Button>
      </NuxtLinkLocale>
    </div>
  </div>
  <EditPhotoDialog
    v-model:open="editOpen"
    :photo="selectedPhoto"
  />
</template>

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

function photoLabel(photo: IPhoto) {
  return photo.semanticDescription || photo.caption || photo.title || photo.fileName || 'Photo'
}

// Tiles are small, so the thumbnail is always the cheapest sharp-enough source
function photoSrc(photo: IPhoto) {
  const path = photo.thumbnail || photo.webp || photo.jpeg || photo.avif
  if (!path)
    throw new Error('Photo has no Image File')
  return path
}

const { deletingPhoto, deletePhoto: _deletePhoto } = useDeletePhoto()
function deletePhoto(id: string) {
  _deletePhoto(id).then(() =>
    photos.value = photos.value.filter(photo => photo.id !== id),
  )
}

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

function needsTags(photo: IPhoto) {
  return !photo.title && !photo.caption && !photo.semanticDescription && !photo.tags?.length
}

function toggleSelect(photo: IPhoto, checked: boolean) {
  const next = new Map(selected.value)
  checked
    ? next.set(photo.id, photo)
    : next.delete(photo.id)
  selected.value = next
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
  const blob = await fetch(`/photos/${photoSrc(photo)}`).then(r => r.blob())
  const ai = await tagLimit(() => getAiImageAnalysis(new File([blob], 'thumbnail', { type: blob.type }), false))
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
    <div class="flex gap-2 items-center justify-between">
      <h1 class="text-xl font-medium">
        {{ $t('header.admin_dashboard') }}
      </h1>
      <NuxtLinkLocale to="/admin/upload">
        <Button variant="outline" size="sm">
          <div class="i-lucide-upload" />
          <span>{{ $t('go_to_upload') }}</span>
        </Button>
      </NuxtLinkLocale>
    </div>

    <div
      v-if="photos.length"
      class="flex flex-wrap gap-2 items-center"
    >
      <Button
        :variant="selectMode ? 'default' : 'outline'"
        size="sm"
        :disabled="!!tagging"
        @click="selectMode = !selectMode; selected = new Map()"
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
    </div>

    <div
      v-if="(photos && photos.length) || loading"
      class="gap-px grid grid-cols-3 md:gap-1 2xl:grid-cols-8 lg:grid-cols-5 sm:grid-cols-4 xl:grid-cols-6"
    >
      <div
        v-for="photo in photos"
        :key="photo.id"
        class="group aspect-square relative overflow-hidden"
      >
        <img
          :src="`/photos/${photoSrc(photo)}`"
          class="h-full w-full block object-contain"
          :alt="photoLabel(photo)"
          loading="lazy"
        >
        <Checkbox
          v-if="selectMode"
          class="bg-background/80 left-2 top-2 absolute backdrop-blur"
          :model-value="selected.has(photo.id)"
          :aria-label="photoLabel(photo)"
          @update:model-value="toggleSelect(photo, $event as boolean)"
        />
        <div v-else class="p-0.5 rounded-lg bg-background/60 op-100 flex gap-1 right-1 top-1 absolute backdrop-blur md:op-0 md:group-focus-within:op-100 md:group-hover:op-100">
          <TooltipIconButton
            icon="i-lucide-edit"
            :label="$t('button.edit')"
            variant="ghost"
            size="icon"
            @click="openEditDialog(photo)"
          />
          <TooltipIconButton
            icon="i-lucide-sparkles"
            :label="needsTags(photo) ? $t('batch_tag.generate') : $t('batch_tag.regenerate')"
            variant="ghost"
            size="icon"
            :loading="taggingPhoto === photo.id"
            :disabled="!loggedIn || !!tagging || !!taggingPhoto || !aiConfig.enabled"
            @click="tagOne(photo)"
          />
          <TooltipIconButton
            icon="i-lucide-trash"
            :label="$t('button.delete')"
            variant="ghost"
            size="icon"
            :loading="deletingPhoto === photo.id"
            :disabled="!loggedIn"
            @click="loggedIn && deletePhoto(photo.id)"
          />
        </div>
      </div>
      <template v-if="loading">
        <Skeleton
          v-for="i in LIMIT"
          :key="i"
          class="w-full aspect-square"
        />
      </template>
    </div>
  </div>
  <EditPhotoDialog
    v-model:open="editOpen"
    :photo="selectedPhoto"
  />
</template>

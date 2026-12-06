<script setup lang="ts">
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
const selectedIds = ref<Set<string>>(new Set())
const tagging = ref<{ done: number, total: number } | null>(null)

function needsTags(photo: IPhoto) {
  return !photo.title && !photo.caption && !photo.semanticDescription
}

function toggleSelect(id: string, checked: boolean) {
  const next = new Set(selectedIds.value)
  checked
    ? next.add(id)
    : next.delete(id)
  selectedIds.value = next
}

// Only loaded photos (infinite scroll) — scroll to load more first
function selectUntagged() {
  selectedIds.value = new Set(photos.value.filter(needsTags).map(p => p.id))
}

const untaggedCount = computed(() => photos.value.filter(needsTags).length)

const tagLimit = pLimit(1)
async function tagPhoto(photo: IPhoto) {
  const blob = await fetch(`/photos/${photoSrc(photo)}`).then(r => r.blob())
  const ai = await tagLimit(() => getAiImageAnalysis(new File([blob], 'thumbnail', { type: blob.type }), false))
  if (!ai.title && !ai.caption && !ai.tags.length)
    throw new Error(t('batch_tag.no_result'))

  const updated = {
    ...photo,
    ...ai,
    tags: ai.tags,
  }
  await $fetch(`/api/photos/${photo.id}`, {
    method: 'PUT',
    body: {
      title: updated.title,
      caption: updated.caption,
      semanticDescription: updated.semanticDescription,
      tags: ai.tags.join(','),
    },
  })
  pStore.updatePhoto(updated)
}

async function tagSelected() {
  if (!aiConfig.value.enabled) {
    toast.error(t('batch_tag.ai_disabled'))
    return
  }
  const targets = photos.value.filter(p => selectedIds.value.has(p.id))
  tagging.value = { done: 0, total: targets.length }
  const failed: string[] = []
  for (const photo of targets) {
    try {
      await tagPhoto(photo)
      toggleSelect(photo.id, false)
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
        @click="selectMode = !selectMode; selectedIds = new Set()"
      >
        <div class="i-lucide-check-square" />
        <span>{{ $t('batch_tag.select') }}</span>
      </Button>
      <template v-if="selectMode">
        <Button variant="outline" size="sm" :disabled="!!tagging" @click="selectUntagged">
          <span>{{ $t('batch_tag.select_untagged', { count: untaggedCount }) }}</span>
        </Button>
        <Button
          size="sm"
          :disabled="!selectedIds.size || !!tagging || !aiConfig.enabled"
          @click="tagSelected"
        >
          <div class="i-lucide-sparkles" />
          <span v-if="tagging">{{ $t('batch_tag.progress', { done: tagging.done, total: tagging.total }) }}</span>
          <span v-else>{{ $t('batch_tag.run', { count: selectedIds.size }) }}</span>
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
          :model-value="selectedIds.has(photo.id)"
          :aria-label="photoLabel(photo)"
          @update:model-value="toggleSelect(photo.id, $event as boolean)"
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

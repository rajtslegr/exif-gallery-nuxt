<script setup lang="ts">
import type { SerializeObject } from 'nitropack'

const { photo } = defineProps<{
  photo: IPhoto | undefined
}>()

const open = defineModel<boolean>('open', { default: false })

const { loggedIn } = useUserSession()
const pStore = usePhotosStore()
const { t } = useI18n()

// The form mutates its model in place, so it must hold a real local object: a
// computed copy would swallow every keystroke and Save would send the old row.
const draft = ref<IPhotoForm>()
const savedPayload = ref('')

function parseTags(value?: string) {
  return value
    ? value.split(',').map(tag => tag.trim()).filter(Boolean)
    : []
}

function toDraft(photo: IPhoto): IPhotoForm {
  // UploadPhotoForm works with the comma separated tag string, IPhoto with an array
  return {
    ...photo,
    tags: photo.tags.join(','),
  }
}

const previewPhoto = computed(() => draft.value
  ? {
      ...draft.value,
      tags: parseTags(draft.value.tags),
    } as IPhoto
  : undefined)

const aiSourceUrl = computed(() => draft.value
  ? `/photos/${photoThumbnail(draft.value)}`
  : undefined)

const isSaving = ref(false)
const showDiscardConfirm = ref(false)

const EDITABLE_FIELDS = [
  'title',
  'caption',
  'semanticDescription',
  'make',
  'model',
  'focalLength',
  'focalLengthIn35mmFormat',
  'lensMake',
  'lensModel',
  'fNumber',
  'iso',
  'exposureTime',
  'exposureCompensation',
  'locationName',
  'latitude',
  'longitude',
  'priorityOrder',
  'takenAt',
] as const

/**
 * Send only fields the dialog actually received. The list endpoint omits
 * coordinates for anonymous visitors, and a missing key must leave the stored
 * value alone instead of clearing it.
 */
function buildPayload(photo: IPhotoForm) {
  const body: Record<string, unknown> = {
    tags: photo.tags ?? '',
  }

  for (const field of EDITABLE_FIELDS) {
    const value = photo[field]
    if (value === undefined)
      continue

    body[field] = field === 'takenAt'
      ? value
        ? new Date(value as Date | string).toISOString()
        : null
      : value === ''
        ? null
        : value
  }

  return body
}

function payloadOf(photo: IPhotoForm) {
  return JSON.stringify(buildPayload(photo))
}

const isDirty = computed(() => !!draft.value && payloadOf(draft.value) !== savedPayload.value)

function resetDraft(nextPhoto?: IPhoto) {
  draft.value = nextPhoto
    ? toDraft(nextPhoto)
    : undefined
  savedPayload.value = nextPhoto
    ? payloadOf(toDraft(nextPhoto))
    : ''
  showDiscardConfirm.value = false
}

watch(() => photo, next => resetDraft(next), { immediate: true })

watch(open, (isOpen) => {
  if (isOpen)
    resetDraft(photo)
}, { immediate: true })

// Closing a dirty draft asks first; the dialog keeps its own state so a stray
// overlay click cannot throw away typed metadata.
const dialogOpen = computed({
  get: () => open.value ?? false,
  set: (value) => {
    if (value) {
      open.value = true
      return
    }
    if (isSaving.value)
      return
    if (isDirty.value) {
      showDiscardConfirm.value = true
      return
    }
    open.value = false
  },
})

function discardAndClose() {
  showDiscardConfirm.value = false
  open.value = false
}

async function saveChanges() {
  if (!draft.value || isSaving.value)
    return

  try {
    isSaving.value = true
    const saved = await $fetch<SerializeObject<APIDataPhoto>>(`/api/photos/${draft.value.id}`, {
      method: 'PUT',
      body: buildPayload(draft.value),
    })

    // The server trims text and normalizes tags, so store its row instead of the
    // local draft; otherwise the dialog shows values the database never kept.
    const persisted = deserializePhoto(saved)
    draft.value = toDraft(persisted)
    savedPayload.value = payloadOf(toDraft(persisted))
    pStore.updatePhoto(persisted)

    toast.success(t('edit_photo.updated'))

    open.value = false
  }
  catch (error) {
    console.error(error)
    toast.error(t('edit_photo.update_failed'), {
      description: getErrorMessage(error, t('edit_photo.update_failed')),
    })
  }
  finally {
    isSaving.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="dialogOpen">
    <DialogTrigger v-if="$slots.default" as-child>
      <slot />
    </DialogTrigger>
    <DialogContent class="grid-rows-[auto_minmax(0,1fr)_auto] max-h-[90dvh] max-w-[90dvw] sm:max-w-[90dvw] xl:max-w-300">
      <DialogHeader>
        <DialogTitle>{{ $t('edit_photo.title') }}</DialogTitle>
      </DialogHeader>
      <div class="mx--6 px-6 overflow-y-auto">
        <section class="mb-4 relative">
          <PhotoItem
            v-if="previewPhoto"
            class="min-h-60"
            :photo="previewPhoto"
            :logged-in="true"
            mini
            hide-action
          />
        </section>
        <div v-if="draft" :key="draft.id" class="pt-4 border-t">
          <UploadPhotoForm v-model="draft" :ai-url="aiSourceUrl" />
        </div>
      </div>
      <DialogFooter class="flex flex-row gap-4 items-center justify-center">
        <template v-if="showDiscardConfirm">
          <span class="text-sm text-muted-foreground">
            {{ $t('edit_photo.unsaved_changes') }}
          </span>
          <Button variant="outline" @click="showDiscardConfirm = false">
            {{ $t('edit_photo.keep_editing') }}
          </Button>
          <Button variant="destructive" @click="discardAndClose">
            {{ $t('edit_photo.discard') }}
          </Button>
        </template>
        <template v-else>
          <Button variant="outline" @click="dialogOpen = false">
            {{ $t('edit_photo.cancel') }}
          </Button>
          <ProButton
            :loading="isSaving"
            :disabled="!loggedIn || !isDirty || isSaving"
            @click="loggedIn && saveChanges()"
          >
            {{ $t('edit_photo.save_changes') }}
          </ProButton>
        </template>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>

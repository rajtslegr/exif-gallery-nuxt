<script setup lang="ts">
const props = defineProps<{
  photo: IPhoto
  selectMode: boolean
  selected: boolean
  tagging?: boolean
  deleting?: boolean
  tagDisabled?: boolean
}>()

const emit = defineEmits<{
  select: [checked: boolean]
  edit: []
  tag: []
  delete: []
}>()

const confirmOpen = ref(false)

const { t } = useI18n()

function needsTags(photo: IPhoto) {
  return !photo.title && !photo.caption && !photo.semanticDescription && !photo.tags?.length
}

function photoLabel(photo: IPhoto) {
  return photo.semanticDescription
    || photo.caption
    || photo.title
    || photo.fileName
    || t('admin.photo')
}
</script>

<template>
  <div class="group aspect-square relative overflow-hidden">
    <img
      :src="`/photos/${photoThumbnail(props.photo)}`"
      class="h-full w-full block object-contain"
      :alt="photoLabel(props.photo)"
      loading="lazy"
    >
    <Checkbox
      v-if="selectMode"
      class="bg-background/80 left-2 top-2 absolute backdrop-blur"
      :model-value="selected"
      :aria-label="photoLabel(props.photo)"
      @update:model-value="emit('select', $event as boolean)"
    />
    <div v-else class="p-0.5 rounded-lg bg-background/60 op-100 flex gap-1 right-1 top-1 absolute backdrop-blur md:op-0 md:group-focus-within:op-100 md:group-hover:op-100">
      <TooltipIconButton
        icon="i-lucide-edit"
        :label="$t('button.edit')"
        variant="ghost"
        size="icon"
        @click="emit('edit')"
      />
      <TooltipIconButton
        icon="i-lucide-sparkles"
        :label="needsTags(props.photo) ? $t('batch_tag.generate') : $t('batch_tag.regenerate')"
        variant="ghost"
        size="icon"
        :loading="tagging"
        :disabled="tagDisabled"
        @click="emit('tag')"
      />
      <DeleteConfirmPopover
        v-model:open="confirmOpen"
        :loading="deleting"
        @confirm="emit('delete')"
      >
        <TooltipIconButton
          icon="i-lucide-trash"
          :label="$t('button.delete')"
          variant="ghost"
          size="icon"
        />
      </DeleteConfirmPopover>
    </div>
  </div>
</template>

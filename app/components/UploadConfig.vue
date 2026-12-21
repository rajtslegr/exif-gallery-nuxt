<script setup lang="ts">
defineProps<{
  disabled?: boolean
}>()

const { config: uploadConfig } = useUploadConfig()
</script>

<template>
  <div
    class="p-4 border border-input rounded-lg flex flex-col gap-2"
    :class="{ 'opacity-50 pointer-events-none': disabled }"
  >
    <div class="flex gap-2 items-center">
      <Checkbox
        id="enable-compression"
        :model-value="uploadConfig.enableCompression"
        @update:model-value="uploadConfig.enableCompression = $event as boolean"
      />
      <Label for="enable-compression">{{ $t('compression_config.enable') }}</Label>
      <Tooltip>
        <TooltipTrigger as-child>
          <div class="i-lucide-info cursor-help" />
        </TooltipTrigger>
        <TooltipContent>
          <p>{{ $t('compression_config.info') }}</p>
        </TooltipContent>
      </Tooltip>
    </div>
    <div v-if="uploadConfig.enableCompression" class="pl-6 flex flex-col gap-2">
      <Label class="text-muted-foreground font-medium">{{ $t('compression_config.formats') }}</Label>
      <div class="flex flex-wrap gap-2">
        <div class="flex gap-2 items-center">
          <Checkbox
            id="formats-jpeg"
            :model-value="uploadConfig.formats.jpeg"
            @update:model-value="uploadConfig.formats.jpeg = $event as boolean"
          />
          <Label for="formats-jpeg">{{ $t('compression_config.jpeg') }}</Label>
        </div>
        <div class="flex gap-2 items-center">
          <Checkbox
            id="formats-webp"
            :model-value="uploadConfig.formats.webp"
            @update:model-value="uploadConfig.formats.webp = $event as boolean"
          />
          <Label for="formats-webp">{{ $t('compression_config.webp') }}</Label>
        </div>
        <div class="flex gap-2 items-center">
          <Checkbox
            id="formats-avif"
            :model-value="uploadConfig.formats.avif"
            @update:model-value="uploadConfig.formats.avif = $event as boolean"
          />
          <Label for="formats-avif">{{ $t('compression_config.avif') }}</Label>
          <Tooltip>
            <TooltipTrigger as-child>
              <div class="i-lucide-info cursor-help" />
            </TooltipTrigger>
            <TooltipContent>
              <p>{{ $t('compression_config.avif_info') }}</p>
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
    </div>
    <div class="flex gap-2 items-center">
      <Checkbox
        id="enable-auto-resize"
        :model-value="uploadConfig.enableAutoResize"
        @update:model-value="uploadConfig.enableAutoResize = $event as boolean"
      />
      <Label for="enable-auto-resize">{{ $t('compression_config.auto_resize') }}</Label>
      <Tooltip>
        <TooltipTrigger as-child>
          <div class="i-lucide-info cursor-help" />
        </TooltipTrigger>
        <TooltipContent>
          <p>{{ $t('compression_config.auto_resize_info') }}</p>
        </TooltipContent>
      </Tooltip>
    </div>
    <div class="flex gap-2 items-center">
      <Checkbox
        id="formats-thumbnail"
        :model-value="uploadConfig.formats.thumbnail"
        @update:model-value="uploadConfig.formats.thumbnail = $event as boolean"
      />
      <Label for="formats-thumbnail">{{ $t('compression_config.thumbnail') }}</Label>
    </div>
  </div>
</template>

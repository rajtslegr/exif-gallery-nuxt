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
        v-model="uploadConfig.enableCompression"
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
            v-model="uploadConfig.formats.jpeg"
          />
          <Label for="formats-jpeg">{{ $t('compression_config.jpeg') }}</Label>
        </div>
        <div class="flex gap-2 items-center">
          <Checkbox
            id="formats-webp"
            v-model="uploadConfig.formats.webp"
          />
          <Label for="formats-webp">{{ $t('compression_config.webp') }}</Label>
        </div>
        <div class="flex gap-2 items-center">
          <Checkbox
            id="formats-avif"
            v-model="uploadConfig.formats.avif"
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
        v-model="uploadConfig.enableAutoResize"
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
        v-model="uploadConfig.formats.thumbnail"
      />
      <Label for="formats-thumbnail">{{ $t('compression_config.thumbnail') }}</Label>
    </div>
  </div>
</template>

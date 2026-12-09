<script setup lang="ts">
import type { AiImageAnalysis } from '~/utils/ai-sanitize'

const props = defineProps<{
  /** Image the AI reads: a File in the upload flow, a URL for stored photos. */
  aiFile?: File
  aiUrl?: string
  aiCompress?: boolean
}>()

const photo = defineModel<IPhotoForm>({ required: true })

const { config: aiConfig, selectedProvider } = useAIConfig()
const { t } = useI18n()

type AiField = 'title' | 'caption' | 'tags' | 'semanticDescription'

const regenerating = ref<AiField>()
// The buttons stay visible without a key: hiding them made the feature look
// missing instead of misconfigured. Clicking explains what is missing.
const canRegenerate = computed(() => aiConfig.value.enabled && !!(props.aiFile || props.aiUrl))
const hasAiKey = computed(() => !!selectedProvider.value?.apiKey)

function isRegenerating(field: AiField) {
  return regenerating.value === field
}

async function resolveAiImage() {
  if (props.aiFile)
    return props.aiFile

  if (!props.aiUrl)
    throw new Error(t('field_ai.no_source'))

  const blob = await fetch(props.aiUrl).then(response => response.blob())
  return new File([blob], 'thumbnail', { type: blob.type })
}

function applyAiField(field: AiField, ai: AiImageAnalysis) {
  switch (field) {
    case 'title':
      photo.value.title = ai.title
      break
    case 'caption':
      photo.value.caption = ai.caption
      break
    case 'tags':
      photo.value.tags = ai.tags.join(',')
      break
    case 'semanticDescription':
      photo.value.semanticDescription = ai.semanticDescription
      break
  }
}

function hasAiValue(field: AiField, ai: AiImageAnalysis) {
  return field === 'tags'
    ? ai.tags.length > 0
    : !!ai[field]
}

/**
 * One analysis fills every AI field, so regenerating a single field costs the
 * same request as regenerating all of them; only the clicked field is written.
 */
async function regenerate(field: AiField) {
  if (!canRegenerate.value || regenerating.value)
    return

  if (!hasAiKey.value) {
    toast.error(t('field_ai.needs_key'), {
      description: t('field_ai.needs_key_hint'),
    })
    return
  }

  regenerating.value = field
  try {
    const image = await resolveAiImage()
    const ai = await withRetry(
      () => getAiImageAnalysis(image, props.aiCompress ?? false),
      {
        attempts: 2,
        baseDelay: 800,
        maxDelay: 4000,
        shouldRetry: (error) => {
          const status = getErrorStatus(error)
          return status === undefined || status === 429 || status >= 500
        },
      },
    )

    if (!hasAiValue(field, ai)) {
      toast.error(t('batch_tag.no_result'))
      return
    }

    applyAiField(field, ai)
  }
  catch (error) {
    console.error('AI field regeneration failed', field, error)
    toast.error(t('upload_photo.ai_error'), {
      description: getErrorMessage(error, t('toast.try_again')),
    })
  }
  finally {
    regenerating.value = undefined
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <!-- Basic Information -->
    <div>
      <h3 class="text-sm text-muted-foreground font-medium">
        {{ $t('basic_info.title') }}
      </h3>
      <div class="gap-x-4 gap-y-1 grid grid-cols-1 lg:grid-cols-4 md:grid-cols-2">
        <div>
          <div class="flex gap-1 items-center justify-between">
            <Label class="text-sm font-medium">{{ $t('basic_info.photo_title') }}</Label>
            <TooltipIconButton
              v-if="canRegenerate"
              icon="i-lucide-sparkles"
              :label="hasAiKey ? $t('field_ai.regenerate') : $t('field_ai.needs_key')"
              variant="ghost"
              size="icon"
              class="h-6 w-6"
              :loading="isRegenerating('title')"
              :disabled="!!regenerating"
              @click="regenerate('title')"
            />
          </div>
          <Input v-model="photo.title" />
        </div>
        <div>
          <div class="flex gap-1 items-center justify-between">
            <Label class="text-sm font-medium">{{ $t('basic_info.description') }}</Label>
            <TooltipIconButton
              v-if="canRegenerate"
              icon="i-lucide-sparkles"
              :label="hasAiKey ? $t('field_ai.regenerate') : $t('field_ai.needs_key')"
              variant="ghost"
              size="icon"
              class="h-6 w-6"
              :loading="isRegenerating('caption')"
              :disabled="!!regenerating"
              @click="regenerate('caption')"
            />
          </div>
          <Input v-model="photo.caption" />
        </div>
        <div class="lg:col-span-2">
          <div class="flex gap-1 items-center justify-between">
            <Label class="text-sm font-medium">{{ $t('basic_info.tags') }}</Label>
            <TooltipIconButton
              v-if="canRegenerate"
              icon="i-lucide-sparkles"
              :label="hasAiKey ? $t('field_ai.regenerate') : $t('field_ai.needs_key')"
              variant="ghost"
              size="icon"
              class="h-6 w-6"
              :loading="isRegenerating('tags')"
              :disabled="!!regenerating"
              @click="regenerate('tags')"
            />
          </div>
          <TagsInputString v-model="photo.tags">
            <TagsInputItem v-for="tag in (photo.tags ? photo.tags.split(',') : []) || []" :key="tag" :value="tag">
              <TagsInputItemText />
              <TagsInputItemDelete />
            </TagsInputItem>
            <TagsInputInput :placeholder="$t('basic_info.tags_placeholder')" />
          </TagsInputString>
        </div>
        <div class="lg:col-span-4">
          <div class="flex gap-1 items-center justify-between">
            <Label class="text-sm font-medium">{{ $t('basic_info.semantic_description') }}</Label>
            <TooltipIconButton
              v-if="canRegenerate"
              icon="i-lucide-sparkles"
              :label="hasAiKey ? $t('field_ai.regenerate') : $t('field_ai.needs_key')"
              variant="ghost"
              size="icon"
              class="h-6 w-6"
              :loading="isRegenerating('semanticDescription')"
              :disabled="!!regenerating"
              @click="regenerate('semanticDescription')"
            />
          </div>
          <Textarea v-model="photo.semanticDescription" class="py-1 min-h-12" />
        </div>
      </div>
    </div>

    <!-- Camera and Lens -->
    <div>
      <h3 class="text-sm text-muted-foreground font-medium">
        {{ $t('camera_lens.title') }}
      </h3>
      <div class="gap-x-4 gap-y-1 grid grid-cols-1 md:grid-cols-4 sm:grid-cols-2">
        <div>
          <Label class="text-sm font-medium">{{ $t('camera_lens.camera_make') }}</Label>
          <Input v-model="photo.make" />
        </div>
        <div>
          <Label class="text-sm font-medium">{{ $t('camera_lens.camera_model') }}</Label>
          <Input v-model="photo.model" />
        </div>
        <div>
          <Label class="text-sm font-medium">{{ $t('camera_lens.lens_make') }}</Label>
          <Input v-model="photo.lensMake" />
        </div>
        <div>
          <Label class="text-sm font-medium">{{ $t('camera_lens.lens_model') }}</Label>
          <Input v-model="photo.lensModel" />
        </div>
        <div>
          <Label class="text-sm font-medium">{{ $t('camera_lens.focal_length') }}</Label>
          <NumberFieldFull v-model="photo.focalLength" />
        </div>
        <div>
          <Label class="text-sm font-medium">{{ $t('camera_lens.focal_length_35mm') }}</Label>
          <NumberFieldFull v-model="photo.focalLengthIn35mmFormat" />
        </div>
      </div>
    </div>

    <!-- Exposure Settings -->
    <div>
      <h3 class="text-sm text-muted-foreground font-medium">
        {{ $t('exposure.title') }}
      </h3>
      <div class="gap-x-4 gap-y-1 grid grid-cols-1 lg:grid-cols-4 md:grid-cols-2">
        <div>
          <Label class="text-sm font-medium">{{ $t('exposure.aperture') }}</Label>
          <NumberFieldFull v-model="photo.fNumber" :step="0.1" :format-options="{ minimumFractionDigits: 1, maximumFractionDigits: 1 }" />
        </div>
        <div>
          <Label class="text-sm font-medium">{{ $t('exposure.iso') }}</Label>
          <NumberFieldFull v-model="photo.iso" />
        </div>
        <div>
          <Label class="text-sm font-medium">{{ $t('exposure.shutter_speed') }}</Label>
          <NumberFieldFull v-model="photo.exposureTime" :step="0.00001" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 5 }" />
        </div>
        <div>
          <Label class="text-sm font-medium">{{ $t('exposure.exposure_compensation') }}</Label>
          <NumberFieldFull v-model="photo.exposureCompensation" :step="0.1" :format-options="{ minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'always' }" />
        </div>
      </div>
    </div>

    <!-- Location Information -->
    <div>
      <h3 class="text-sm text-muted-foreground font-medium">
        {{ $t('location.title') }}
      </h3>
      <div class="gap-x-4 gap-y-1 grid grid-cols-1 lg:grid-cols-4 md:grid-cols-2">
        <div>
          <Label class="text-sm font-medium">{{ $t('location.location_name') }}</Label>
          <Input v-model="photo.locationName" />
        </div>
        <div>
          <Label class="text-sm font-medium">{{ $t('location.latitude') }}</Label>
          <NumberFieldFull v-model="photo.latitude" :step="0.000001" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 6 }" />
        </div>
        <div>
          <Label class="text-sm font-medium">{{ $t('location.longitude') }}</Label>
          <NumberFieldFull v-model="photo.longitude" :step="0.000001" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 6 }" />
        </div>
        <div>
          <Label class="text-sm font-medium">{{ $t('location.taken_at') }}</Label>
          <InputDatetime v-model="photo.takenAt" />
        </div>
      </div>
    </div>

    <!-- Gallery ordering -->
    <div>
      <h3 class="text-sm text-muted-foreground font-medium">
        {{ $t('sort.priority') }}
      </h3>
      <div class="gap-x-4 gap-y-1 grid grid-cols-1 lg:grid-cols-4 md:grid-cols-2">
        <div>
          <Label class="text-sm font-medium">{{ $t('sort.priority_value') }}</Label>
          <NumberFieldFull v-model="photo.priorityOrder" />
          <p class="text-xs text-muted-foreground">
            {{ $t('sort.priority_hint') }}
          </p>
        </div>
      </div>
    </div>
  </div>
</template>

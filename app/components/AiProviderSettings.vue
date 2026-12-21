<script setup lang="ts">
import type { AIProviderConfig } from '../composables/useAIConfig'
import { formatModelName } from '../utils/aiProviders'

const { config: aiConfig, addProvider, updateProvider, removeProvider, setSelectedProvider } = useAIConfig()

const showProviderDialog = ref(false)
const editingProvider = ref<AIProviderConfig | null>(null)

function openAddProviderDialog() {
  editingProvider.value = null
  showProviderDialog.value = true
}

function openEditProviderDialog(provider: AIProviderConfig) {
  editingProvider.value = provider
  showProviderDialog.value = true
}

function handleSaveProvider(providerData: Omit<AIProviderConfig, 'id' | 'createdAt'>) {
  if (editingProvider.value) {
    updateProvider(editingProvider.value.id, providerData)
  }
  else {
    addProvider(providerData)
  }
  editingProvider.value = null
}

function selectProvider(providerId: string) {
  setSelectedProvider(providerId)
  // Selecting a provider also enables it
  updateProvider(providerId, { enabled: true })
}
</script>

<template>
  <section class="p-4 border border-input rounded-lg flex flex-col gap-2">
    <div class="flex gap-2 items-center">
      <Checkbox
        id="enable-ai"
        :model-value="aiConfig.enabled"
        @update:model-value="aiConfig.enabled = $event as boolean"
      />
      <Label for="enable-ai">{{ $t('ai_config.enable') }}</Label>
    </div>
    <div v-if="aiConfig.enabled" class="flex flex-col gap-4">
      <div>
        <div class="mb-2 flex items-center justify-between">
          <Label>{{ $t('ai_config.providers') }}</Label>
          <Button
            variant="ghost"
            size="sm"
            class="text-xs h-7"
            @click="openAddProviderDialog"
          >
            <div class="i-lucide-plus" />
            {{ $t('ai_config.add_provider') }}
          </Button>
        </div>
        <div class="flex flex-col gap-2">
          <div
            v-for="provider in Object.values(aiConfig.providers)"
            :key="provider.id"
            class="group p-2 border rounded-lg flex gap-2 cursor-pointer transition-colors items-center justify-between hover:bg-muted"
            :class="{ 'border-primary': aiConfig.selectedProviderId === provider.id }"
            @click="selectProvider(provider.id)"
          >
            <div class="flex flex-1 gap-2 min-w-0 items-center">
              <div class="text-4 text-primary shrink-0 w-4">
                <div v-if="aiConfig.selectedProviderId === provider.id" class="i-lucide-check" />
              </div>
              <div class="flex-1 min-w-0">
                <div class="text-sm font-medium truncate">
                  {{ provider.name }}
                </div>
                <div class="text-xs text-muted-foreground truncate">
                  {{ provider.type }}
                  <span v-if="provider.model" class="ml-1">· {{ formatModelName(provider.model) }}</span>
                  <span v-if="!provider.apiKey" class="text-destructive ml-1">· {{ $t('ai_config.missing_key') }}</span>
                </div>
              </div>
              <Badge
                v-if="provider.id === aiConfig.selectedProviderId"
                variant="secondary"
                class="text-xs"
              >
                {{ $t('ai_config.selected') }}
              </Badge>
            </div>
            <div class="flex gap-1 items-center" @click.stop>
              <TooltipIconButton
                icon="i-lucide-pencil"
                :label="$t('ai_config.edit')"
                size="icon"
                variant="ghost"
                @click="openEditProviderDialog(provider)"
              />
              <TooltipIconButton
                v-if="provider.id !== 'openai' && provider.id !== 'gemini'"
                icon="i-lucide-trash-2"
                :label="$t('ai_config.delete')"
                size="icon"
                variant="destructive"
                @click="removeProvider(provider.id)"
              />
            </div>
          </div>
        </div>
      </div>
    </div>

    <ProviderEditDialog
      :provider="editingProvider ?? undefined"
      :open="showProviderDialog"
      @update:open="showProviderDialog = $event"
      @save="handleSaveProvider"
    />
  </section>
</template>

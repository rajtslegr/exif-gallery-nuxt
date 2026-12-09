import type { LanguageModel } from 'ai'
import type { AIProviderConfig } from '../composables/useAIConfig'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { DEFAULT_MODELS } from '../composables/useAIConfig'

// Subset of the Gemini /models response we care about
interface GeminiModelsResponse {
  models?: {
    name?: string
    baseModelId?: string
    displayName?: string
    description?: string
  }[]
}

// Subset of the OpenAI compatible /models response we care about
interface OpenAIModelsResponse {
  data?: {
    id: string
    name?: string
    description?: string
    created?: number
    owned_by?: string
  }[]
}

// Model info interface
export interface AIModel {
  id: string
  name?: string
  description?: string
  created?: number
  owned_by?: string
}

export function createAIClient(provider: AIProviderConfig): LanguageModel | null {
  if (!provider.apiKey) {
    console.error('[AI] API key is missing for provider:', provider.id)
    return null
  }

  try {
    switch (provider.type) {
      case 'openai': {
        const client = createOpenAICompatible({
          name: provider.id === 'openai'
            ? 'openai'
            : provider.id,
          baseURL: provider.baseURL || 'https://api.openai.com/v1',
          apiKey: provider.apiKey,
        })
        const modelId = provider.model || DEFAULT_MODELS.openai

        return client.chatModel(modelId)
      }
      case 'gemini': {
        const client = createGoogleGenerativeAI({
          baseURL: provider.baseURL || undefined,
          apiKey: provider.apiKey,
        })
        // Use the custom model or the default one
        const modelId = provider.model || DEFAULT_MODELS.gemini
        return client(modelId)
      }
      default:
        console.error('[AI] Unsupported provider type:', provider.type)
        return null
    }
  }
  catch (error) {
    console.error('[AI] Failed to create client for provider:', provider.id, error)
    return null
  }
}

/**
 * Fetch the model list from the provider. Failures throw so the settings dialog
 * can show what the provider actually answered instead of an empty list.
 * - OpenAI compatible: GET /models
 * - Gemini: the models.list endpoint https://generativelanguage.googleapis.com/v1beta/models
 */
export async function fetchModels(
  provider: AIProviderConfig,
): Promise<AIModel[]> {
  if (!provider.apiKey)
    throw new Error('API key is missing')

  switch (provider.type) {
    case 'gemini': {
      const url = new URL('https://generativelanguage.googleapis.com/v1beta/models')
      url.searchParams.append('key', provider.apiKey)

      const response = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
      })
      if (!response.ok)
        throw new Error(await describeFailedResponse(response))

      // Gemini response shape: { models: [{ name: "models/gemini-1.5-flash-001", baseModelId: "gemini-1.5-flash", ... }] }
      const data = await response.json() as GeminiModelsResponse
      if (!Array.isArray(data.models))
        throw new TypeError('Unexpected Gemini response format')

      return data.models
        .map(model => ({
          id: model.baseModelId || model.name || '',
          name: model.displayName || model.baseModelId,
          description: model.description,
        }))
        .filter(model => model.id)
    }

    case 'openai': {
      if (!provider.baseURL)
        throw new Error('Base URL is missing')

      // Ensure baseURL ends with / so URL joining works
      const normalizedBaseURL = provider.baseURL.endsWith('/')
        ? provider.baseURL
        : `${provider.baseURL}/`
      const url = new URL(`${normalizedBaseURL}models`)

      const response = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${provider.apiKey}`,
          'Content-Type': 'application/json',
        },
      })
      if (!response.ok)
        throw new Error(await describeFailedResponse(response))

      // OpenAI response shape: { object: "list", data: [{ id: "gpt-4o", object: "model", ... }] }
      const data = await response.json() as OpenAIModelsResponse
      if (!Array.isArray(data.data))
        throw new TypeError('Unexpected OpenAI response format')

      return data.data.map(model => ({
        id: model.id,
        name: model.name || model.id,
        description: model.description,
        created: model.created,
        owned_by: model.owned_by,
      }))
    }
  }
}

async function describeFailedResponse(response: Response) {
  const body = (await response.text()).trim()
  const detail = body
    ? `: ${body.slice(0, 200)}`
    : ''
  return `${response.status} ${response.statusText}${detail}`
}

/**
 * Format a model name for display
 */
export function formatModelName(modelId: string | undefined): string {
  if (!modelId)
    return ''
  return modelId
    .split('/')
    .pop() || modelId
}

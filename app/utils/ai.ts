import { generateText } from 'ai'
import { useAIConfig } from '../composables/useAIConfig'
import { extractAiJson, sanitizeAiAnalysis } from './ai-sanitize'
import { createAIClient } from './aiProviders'

// Helper function to remove base64 prefix
function removeBase64Prefix(base64: string) {
  return base64.replace(/^data:image\/(png|jpeg|jpg|webp);base64,/, '')
}

function base64ToUint8Array(base64: string): Uint8Array {
  const base64String = removeBase64Prefix(base64)
  const binary = atob(base64String)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

/**
 * Create the AI client
 * Uses the config of the selected provider
 */
function initializeAIClient() {
  const { config, selectedProvider } = useAIConfig()

  if (!config.value.enabled) {
    console.error('[DEV] AI is disabled. Please enable it in the settings.')
    return null
  }

  if (!selectedProvider.value) {
    console.error('[DEV] No provider selected. Please select a provider in the settings.')
    return null
  }

  if (!selectedProvider.value.apiKey) {
    throw new Error('AI secret key is missing. Please provide it in the settings.')
  }

  return createAIClient(selectedProvider.value)
}

/**
 * Analyze an image with the AI provider
 * @param imageFile the image file
 * @param compress whether to compress the image first
 * @returns the image analysis result
 */
export async function getAiImageAnalysis(imageFile: File, compress = true) {
  const model = initializeAIClient()
  const { t } = useNuxtApp().$i18n

  const AI_IMAGE_PROMPT = `${t('ai.question')}\n`
    + `- ${t('ai.title')}\n`
    + `- ${t('ai.caption')}\n`
    + `- ${t('ai.tags')}\n`
    + `- ${t('ai.semantic')}`

  const AI_RESPONSE_SHAPE = '{"title": "2-4 word phrase, at most 20 characters", "caption": "at most 6 words", "tags": ["keyword"], "semanticDescription": "one or two sentences"}'

  if (!model) {
    return {
      title: '',
      caption: '',
      tags: [],
      semanticDescription: '',
    }
  }

  try {
    const base64 = await getCompressedImageBase64(imageFile, compress)
    const { text } = await generateText({
      model,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `${AI_IMAGE_PROMPT}\n\nReply with JSON only, no prose, in this shape:\n${AI_RESPONSE_SHAPE}`,
            },
            {
              type: 'file',
              mediaType: 'image',
              data: base64ToUint8Array(base64),
            },
          ],
        },
      ],
    })

    // Models routinely violate the requested JSON shape (long titles, arrays for
    // scalars, trailing commas), so extract leniently and clamp instead of throwing
    return sanitizeAiAnalysis(extractAiJson(text))
  }
  catch (error) {
    console.error('Error generating image analysis:', error)
    throw error
  }
}

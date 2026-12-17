import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  createAIClient: vi.fn(),
  generateText: vi.fn(),
  getCompressedImageBase64: vi.fn(),
}))

vi.mock('ai', () => ({ generateText: mocks.generateText }))
vi.mock('../composables/useAIConfig', () => ({
  useAIConfig: () => ({
    config: {
      value: { enabled: true },
    },
    selectedProvider: {
      value: { apiKey: 'test-key' },
    },
  }),
}))
vi.mock('./aiProviders', () => ({ createAIClient: mocks.createAIClient }))
vi.mock('./ai-sanitize', () => ({
  extractAiJson: (text: string) => JSON.parse(text) as unknown,
  sanitizeAiAnalysis: (value: unknown) => value,
}))

let aiModule: typeof import('./ai')

beforeEach(async () => {
  vi.resetModules()
  mocks.createAIClient.mockReset()
  mocks.generateText.mockReset()
  mocks.getCompressedImageBase64.mockReset()
  mocks.createAIClient.mockReturnValue({})
  mocks.generateText.mockResolvedValue({ text: '{}' })
  vi.stubGlobal('getCompressedImageBase64', mocks.getCompressedImageBase64)
  vi.stubGlobal('useNuxtApp', () => ({
    $i18n: {
      t: (key: string) => key,
    },
  }))
  aiModule = await import('./ai')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('getAiImageAnalysis', () => {
  it('decodes AVIF data URLs and sends the specific media type', async () => {
    mocks.getCompressedImageBase64.mockResolvedValue('data:image/avif;base64,AAEC/w==')
    const file = new File(['avif'], 'photo.avif', { type: 'image/avif' })

    await aiModule.getAiImageAnalysis(file, false)

    const request = mocks.generateText.mock.calls[0]?.[0] as {
      messages: { content: { type: string, mediaType?: string, data?: Uint8Array }[] }[]
    }
    const filePart = request.messages[0]?.content[1]
    expect(filePart).toMatchObject({
      type: 'file',
      mediaType: 'image/avif',
    })
    expect(Array.from(filePart?.data ?? [])).toEqual([0, 1, 2, 255])
  })
})

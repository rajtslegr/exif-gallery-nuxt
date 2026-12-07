export const AI_TITLE_MAX = 20
export const AI_CAPTION_MAX = 60
export const AI_TAGS_MAX = 4

export interface AiImageAnalysis {
  title: string
  caption: string
  tags: string[]
  semanticDescription: string
}

// Helper function to clean up AI response text
export function cleanUpAiTextResponse(text: string) {
  return text.trim().replace(/[\n\r]+/g, ' ')
}

// Models return arrays for scalar fields and oversized strings; coerce instead of failing
function toAiText(value: unknown, max?: number): string {
  const raw = Array.isArray(value)
    ? value.map(item => String(item)).join(', ')
    : typeof value === 'string'
      ? value
      : ''
  const text = cleanUpAiTextResponse(raw)
  if (max === undefined || text.length <= max)
    return text

  // Cut at a word boundary so a clamped title never ends mid-word
  const cut = text.slice(0, max)
  const lastSpace = cut.lastIndexOf(' ')
  return (lastSpace > max / 2
    ? cut.slice(0, lastSpace)
    : cut).trim()
}

/**
 * Extract the JSON object from a model response. Models frequently emit trailing
 * commas, so drop them before parsing.
 */
export function extractAiJson(text: string): unknown {
  const jsonMatch = text.match(/\{[\s\S]*\}/)
  let jsonStr = jsonMatch
    ? jsonMatch[0]
    : text
  jsonStr = jsonStr.replace(/,(\s*[}\]])/g, '$1')
  return JSON.parse(jsonStr)
}

/**
 * Turn whatever the model returned into the analysis shape, clamping lengths and
 * dropping invalid tags instead of throwing on schema violations.
 */
export function sanitizeAiAnalysis(parsed: unknown): AiImageAnalysis {
  const obj = parsed !== null && typeof parsed === 'object'
    ? parsed as Record<string, unknown>
    : {}

  return {
    title: toAiText(obj.title, AI_TITLE_MAX),
    caption: toAiText(obj.caption, AI_CAPTION_MAX),
    tags: Array.isArray(obj.tags)
      ? obj.tags
          .filter((tag): tag is string => typeof tag === 'string')
          .slice(0, AI_TAGS_MAX)
          .map(tag => cleanUpAiTextResponse(tag))
      : [],
    semanticDescription: toAiText(obj.semanticDescription),
  }
}

export const AI_TITLE_MAX = 20
export const AI_CAPTION_MAX = 60
export const AI_TAGS_MAX = 3
// Must match MAX_TAG_NAME_LENGTH in server/utils/tag-names.ts
const AI_TAG_MAX = 64

export interface AiImageAnalysis {
  title: string
  caption: string
  tags: string[]
  semanticDescription: string
}

// Words that leave a title hanging when the phrase stops there, e.g. a clamp
// that stops at "Purple Booklet on"
const DANGLING_TAIL_WORDS = new Set([
  'a',
  'an',
  'and',
  'as',
  'at',
  'by',
  'for',
  'from',
  'in',
  'into',
  'near',
  'of',
  'on',
  'onto',
  'or',
  'over',
  'the',
  'to',
  'under',
  'with',
])

// Helper function to clean up AI response text
export function cleanUpAiTextResponse(text: string) {
  return text.trim().replace(/[\n\r]+/g, ' ')
}

function stripTrailingPunctuation(text: string) {
  return text.replace(/[\s,.;:!?-]+$/, '')
}

/**
 * Drop connector words and punctuation left dangling at the end of a title.
 * "Purple Booklet on" and "Sunset over the" become "Purple Booklet" and
 * "Sunset"; a title made of nothing else is kept as-is.
 */
export function trimDanglingTail(text: string) {
  const words = stripTrailingPunctuation(text).split(' ')
  while (words.length > 1) {
    const last = words[words.length - 1]
    if (!last || !DANGLING_TAIL_WORDS.has(stripTrailingPunctuation(last).toLowerCase()))
      break
    words.pop()
  }
  return stripTrailingPunctuation(words.join(' '))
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

/** Index just past the brace that closes the object starting at `start`. */
function findObjectEnd(text: string, start: number): number | undefined {
  let depth = 0
  let inString = false
  let escaped = false

  for (let index = start; index < text.length; index++) {
    const char = text[index]

    if (inString) {
      if (escaped)
        escaped = false
      else if (char === '\\')
        escaped = true
      else if (char === '"')
        inString = false
      continue
    }

    if (char === '"')
      inString = true
    else if (char === '{')
      depth++
    else if (char === '}' && --depth === 0)
      return index + 1
  }

  return undefined
}

/**
 * Extract the first object that actually parses. Models emit trailing commas,
 * second objects and braces in prose; a greedy regex spans them into invalid JSON
 * and loses a whole analysis. Throws when the reply holds no parsable object.
 */
export function extractAiJson(text: string): unknown {
  const dropTrailingCommas = (json: string) => json.replace(/,(\s*[}\]])/g, '$1')

  for (let start = text.indexOf('{'); start !== -1; start = text.indexOf('{', start + 1)) {
    const end = findObjectEnd(text, start)
    if (end === undefined)
      break

    try {
      return JSON.parse(dropTrailingCommas(text.slice(start, end)))
    }
    catch {
      // Braces in prose or an inner object: try the next opening brace
    }
  }

  throw new Error('No JSON object in AI response')
}

/**
 * Tags are matched by name, so "#Sunset" and "sunset." would fork new tags and
 * split the photo counts.
 */
export function normalizeAiTag(tag: string) {
  return cleanUpAiTextResponse(tag)
    .replace(/^#+/, '')
    // Commas are the separator parseTagNames splits on: keeping one would let the
    // server save more than AI_TAGS_MAX tags
    .replace(/,/g, ' ')
    .replace(/[\s,.;:!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .slice(0, AI_TAG_MAX)
    .trim()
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
    title: trimDanglingTail(toAiText(obj.title, AI_TITLE_MAX)),
    caption: toAiText(obj.caption, AI_CAPTION_MAX),
    tags: Array.isArray(obj.tags)
      ? [
          ...new Set(obj.tags
            .filter((tag): tag is string => typeof tag === 'string')
            .map(normalizeAiTag)
            .filter(Boolean)),
        ].slice(0, AI_TAGS_MAX)
      : [],
    semanticDescription: toAiText(obj.semanticDescription),
  }
}

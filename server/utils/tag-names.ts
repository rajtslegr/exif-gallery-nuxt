const MAX_TAG_NAME_LENGTH = 64

/**
 * Tags are matched by name, so "Sunset", "sunset" and "#sunset." must resolve to
 * the same row; otherwise the same keyword splits into separate tag pages.
 */
function normalizeTagName(name: string) {
  return name
    .trim()
    .replace(/^#+/, '')
    .replace(/[\s,.;:!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .slice(0, MAX_TAG_NAME_LENGTH)
}

/**
 * Tags are edited as a comma separated string: normalize, drop empties, dedupe.
 */
export function parseTagNames(tags: string) {
  const names = tags
    .split(',')
    .map(normalizeTagName)
    .filter(Boolean)

  return [
    ...new Set(names),
  ]
}

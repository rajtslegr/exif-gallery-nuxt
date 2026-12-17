const MAX_TAG_NAME_LENGTH = 64

/**
 * Tags are matched by name, so "Sunset", "sunset" and "#sunset." must resolve to
 * the same row; otherwise the same keyword splits into separate tag pages.
 */
function normalizeTagName(name: string) {
  return name
    // JSON can contain lone surrogates; replace those before they reach URLs or
    // storage, while leaving every well-formed tag unchanged.
    .toWellFormed()
    .trim()
    .replace(/^#+/, '')
    .replace(/[\s,.;:!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    // Cap last, then trim again: a cut that lands mid-name can leave a trailing
    // space, which would miss the matching row. Do not leave half of a surrogate
    // pair when the cap falls between its two code units.
    .slice(0, MAX_TAG_NAME_LENGTH)
    .replace(/[\uD800-\uDBFF]$/, '')
    .trim()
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

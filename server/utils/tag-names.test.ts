import { describe, expect, it } from 'vitest'
import { parseTagNames } from './tag-names'

describe('parseTagNames', () => {
  it('splits, trims and drops empty entries', () => {
    expect(parseTagNames(' berlin, night ,, ')).toEqual(['berlin', 'night'])
  })

  it('dedupes while keeping the first occurrence order', () => {
    expect(parseTagNames('berlin,night,berlin')).toEqual(['berlin', 'night'])
  })

  it('caps the length so a tag cannot grow without bound', () => {
    const parsed = parseTagNames('x'.repeat(100))
    expect(parsed[0]).toHaveLength(64)
  })

  it('returns nothing for an empty string', () => {
    expect(parseTagNames('')).toEqual([])
  })

  it('does not treat commas inside a name as separators', () => {
    expect(parseTagNames('a,b')).toEqual(['a', 'b'])
  })

  it('normalizes case, a leading hash and trailing punctuation', () => {
    expect(parseTagNames('Sunset., #Sunset, GOLDEN  HOUR')).toEqual(['sunset', 'golden hour'])
  })

  it('does not leave a trailing space when a long name is capped', () => {
    const long = `${'a'.repeat(63)} b`
    expect(parseTagNames(long)).toEqual([
      'a'.repeat(63),
    ])
  })

  it('does not split a surrogate pair when capping a name', () => {
    const parsed = parseTagNames(`${'a'.repeat(63)}😀`)
    expect(parsed).toEqual([
      'a'.repeat(63),
    ])
    expect(() => encodeURIComponent(parsed[0]!)).not.toThrow()
  })

  it('replaces lone surrogates without changing well-formed unicode', () => {
    expect(parseTagNames('😀')).toEqual(['😀'])
    const parsed = parseTagNames('bad\uD800name')
    expect(parsed).toEqual(['bad\uFFFDname'])
    expect(() => encodeURIComponent(parsed[0]!)).not.toThrow()
  })
})

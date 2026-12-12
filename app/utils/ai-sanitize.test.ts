import { describe, expect, it } from 'vitest'
import { extractAiJson, sanitizeAiAnalysis } from './ai-sanitize'

describe('extractAiJson', () => {
  it('extracts the JSON object from surrounding prose', () => {
    expect(extractAiJson('Here you go:\n{"title": "Cat"}\nDone')).toEqual({ title: 'Cat' })
  })

  it('drops trailing commas before parsing', () => {
    expect(extractAiJson('{"title": "Cat", "tags": ["a",],}')).toEqual({
      title: 'Cat',
      tags: ['a'],
    })
  })

  it('stops at the first complete object when the reply has more than one', () => {
    expect(extractAiJson('{"title": "Cat"}\n{"title": "Dog"}')).toEqual({ title: 'Cat' })
  })

  it('ignores braces inside strings and prose', () => {
    expect(extractAiJson('Note { see below } -> {"title": "Cat {in} hat"}')).toEqual({
      title: 'Cat {in} hat',
    })
  })

  it('throws a readable error instead of a raw SyntaxError', () => {
    expect(() => extractAiJson('Sorry, I cannot analyze this image.')).toThrow('No JSON object')
  })
})

describe('sanitizeAiAnalysis', () => {
  it('clamps an oversized title', () => {
    const result = sanitizeAiAnalysis({
      title: 'a'.repeat(40),
    })
    expect(result.title).toHaveLength(20)
  })

  it('clamps at a word boundary instead of cutting a word', () => {
    const result = sanitizeAiAnalysis({ title: 'Golden hour over the city rooftops' })
    expect(result.title).toBe('Golden hour')
  })

  it('drops a dangling preposition left by the clamp', () => {
    expect(sanitizeAiAnalysis({ title: 'Purple Booklet on a wooden desk' }).title)
      .toBe('Purple Booklet')
    expect(sanitizeAiAnalysis({ title: 'Purple Booklet on' }).title)
      .toBe('Purple Booklet')
  })

  it('drops a trailing article and punctuation', () => {
    expect(sanitizeAiAnalysis({ title: 'Sunset over the' }).title).toBe('Sunset')
    expect(sanitizeAiAnalysis({ title: 'Red canoe.' }).title).toBe('Red canoe')
    expect(sanitizeAiAnalysis({ title: 'Red canoe, on' }).title).toBe('Red canoe')
  })

  it('keeps a single-word title even if it is a connector word', () => {
    expect(sanitizeAiAnalysis({ title: 'The' }).title).toBe('The')
  })

  it('joins an array caption into a string and clamps it', () => {
    const result = sanitizeAiAnalysis({
      caption: [
        'one',
        'two',
        'x'.repeat(100),
      ],
    })
    expect(typeof result.caption).toBe('string')
    expect(result.caption.length).toBeLessThanOrEqual(60)
    expect(result.caption).toContain('one, two')
  })

  it('keeps only string tags and caps them at three', () => {
    const result = sanitizeAiAnalysis({
      tags: ['a', 5, 'b', 'c', 'd', 'e'],
    })
    expect(result.tags).toEqual(['a', 'b', 'c'])
  })

  it('normalizes tags so they cannot fork from the stored ones', () => {
    const result = sanitizeAiAnalysis({
      tags: [
        '#Sunset',
        'Sunset.',
        'GOLDEN  HOUR',
        'sunset',
      ],
    })
    expect(result.tags).toEqual(['sunset', 'golden hour'])
  })

  it('never emits a comma, so the server cannot split a tag in two', () => {
    const result = sanitizeAiAnalysis({
      tags: ['cat, dog', 'red, sunset', 'night'],
    })
    expect(result.tags).toEqual(['cat dog', 'red sunset', 'night'])
  })

  it('normalizes newlines in text fields', () => {
    const result = sanitizeAiAnalysis({ semanticDescription: 'line one\n\nline two' })
    expect(result.semanticDescription).toBe('line one line two')
  })

  it('returns empty fields for non-object input', () => {
    expect(sanitizeAiAnalysis('nope')).toEqual({
      title: '',
      caption: '',
      tags: [],
      semanticDescription: '',
    })
    expect(sanitizeAiAnalysis(null).tags).toEqual([])
  })
})

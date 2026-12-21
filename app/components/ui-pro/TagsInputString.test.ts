import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import TagsInputString from './TagsInputString.vue'

vi.stubGlobal('computed', computed)

vi.mock('reka-ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('reka-ui')>()
  const { defineComponent, h: createElement } = await import('vue')

  return {
    ...actual,
    TagsInputRoot: defineComponent({
      emits: ['update:modelValue'],
      setup(_, { emit }) {
        emit('update:modelValue', ['alpha', 'beta'])
        return () => createElement('div')
      },
    }),
  }
})

describe('tagsInputString', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('emits exactly one comma-separated model update', async () => {
    const onUpdateModelValue = vi.fn()
    const app = createSSRApp({
      render: () => h(TagsInputString, {
        'modelValue': 'alpha',
        'onUpdate:modelValue': onUpdateModelValue,
      }),
    })

    await renderToString(app)

    expect(onUpdateModelValue).toHaveBeenCalledTimes(1)
    expect(onUpdateModelValue).toHaveBeenCalledWith('alpha,beta')
  })
})

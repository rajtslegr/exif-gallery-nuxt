import { describe, expect, it, vi } from 'vitest'
import { withRetry } from './retry'

describe('withRetry', () => {
  it('returns the first successful result without retrying', async () => {
    const task = vi.fn().mockResolvedValue('ok')

    await expect(withRetry(task, { baseDelay: 0 })).resolves.toBe('ok')
    expect(task).toHaveBeenCalledTimes(1)
  })

  it('retries until the task succeeds', async () => {
    const task = vi.fn()
      .mockRejectedValueOnce(new Error('429'))
      .mockRejectedValueOnce(new Error('429'))
      .mockResolvedValue('ok')

    await expect(withRetry(task, { baseDelay: 0 })).resolves.toBe('ok')
    expect(task).toHaveBeenCalledTimes(3)
  })

  it('throws the last error after the attempts run out', async () => {
    const task = vi.fn().mockRejectedValue(new Error('provider down'))

    await expect(withRetry(task, { attempts: 3, baseDelay: 0 })).rejects.toThrow('provider down')
    expect(task).toHaveBeenCalledTimes(3)
  })

  it('stops retrying when shouldRetry says the error is permanent', async () => {
    const task = vi.fn().mockRejectedValue(new Error('400'))
    const shouldRetry = vi.fn(() => false)

    await expect(withRetry(task, { baseDelay: 0, shouldRetry })).rejects.toThrow('400')
    expect(task).toHaveBeenCalledTimes(1)
    expect(shouldRetry).toHaveBeenCalledTimes(1)
  })
})

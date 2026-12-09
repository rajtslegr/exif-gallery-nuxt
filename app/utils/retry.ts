export interface RetryOptions {
  /** Total attempts, including the first one. */
  attempts?: number
  baseDelay?: number
  maxDelay?: number
  /** Return false to stop retrying and rethrow the last error immediately. */
  shouldRetry?: (error: unknown) => boolean
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Runs `task` again with exponential backoff when it throws. Provider calls fail
 * on transient throttling and network blips, and a single 429 must not leave a
 * photo permanently untagged, so callers wrap the request rather than the loop.
 */
export async function withRetry<T>(
  task: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const {
    attempts = 3,
    baseDelay = 500,
    maxDelay = 5000,
    shouldRetry = () => true,
  } = options

  let lastError: unknown

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await task()
    }
    catch (error) {
      lastError = error
      if (attempt === attempts || !shouldRetry(error))
        break

      await wait(Math.min(baseDelay * 2 ** (attempt - 1), maxDelay))
    }
  }

  throw lastError
}

/**
 * Lets all connected clients share one reading: calls made within `ttlMs` of the last one get the
 * same result, so the cost of polling does not grow with the number of open connections.
 */
export function shareResult<T>(read: () => Promise<T>, ttlMs: number): () => Promise<T> {
  let startedAt = -Infinity
  let result: Promise<T> | null = null

  return () => {
    const now = performance.now()
    if (!result || now - startedAt >= ttlMs) {
      startedAt = now
      const current = read()
      result = current
      // Do not keep serving a failed reading
      current.catch(() => {
        if (result === current) result = null
      })
    }
    return result
  }
}

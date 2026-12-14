// Never shorten the server's waiting period to fit a client-side timer.
export function getRetryAfterDelayMs(retryAfter?: string): number {
  const value = retryAfter?.trim()

  if (!value) return 5000
  const delay = /^\d+(?:\.\d+)?$/.test(value)
    ? Math.ceil(Number(value) * 1000)
    : /GMT$/i.test(value)
      ? Date.parse(value) - Date.now()
      : NaN

  return Number.isSafeInteger(delay) && delay > 0 ? delay : 5000
}

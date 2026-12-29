import axios from 'axios'
import { problemSlug } from '@/shared/utils/errorMessages'

const storageKey = 'iced-latte:pending-checkout:v1'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

// Keep the full intent in memory only. A page reload must never replay a POST
// automatically or restore the customer's contact and delivery fields.
export async function checkoutDigest(intent: string): Promise<string | null> {
  try {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(intent))

    return btoa(String.fromCharCode(...new Uint8Array(bytes)))
  } catch {
    return null
  }
}

export function reserveCheckoutKey(digest: string | null): string {
  const key = crypto.randomUUID()

  if (!digest) return key
  try {
    const saved = sessionStorage.getItem(storageKey)
    const prefix = digest + ':'

    if (saved?.startsWith(prefix)) {
      const previous = saved.slice(prefix.length)

      if (uuid.test(previous)) return previous
    }
    sessionStorage.setItem(storageKey, prefix + key)
  } catch {
    // Storage can be disabled. The mounted form still retains its retry key.
  }

  return key
}

export function clearCheckoutAttempt(key?: string): void {
  try {
    if (!key || sessionStorage.getItem(storageKey)?.endsWith(':' + key)) {
      sessionStorage.removeItem(storageKey)
    }
  } catch {
    // Storage is optional.
  }
}

// A failed challenge rejects only this verification token. A previous request
// using the same key may already have committed the order.
export function isCheckoutRejected(error: unknown): boolean {
  if (!axios.isAxiosError(error) || problemSlug(error) === 'turnstile-failed') return false

  return error.response?.status === 400 || error.response?.status === 422
}

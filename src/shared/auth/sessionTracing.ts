import {
  readOptionalItem,
  writeOptionalItem,
} from '@/shared/utils/optionalStorage'

const SESSION_KEY = 'il_session_id'
let tabSessionId: string | undefined

export function getSessionId(): string {
  if (typeof window === 'undefined') return ''

  const saved = readOptionalItem(SESSION_KEY)

  if (saved === undefined) {
    tabSessionId ??= crypto.randomUUID()

    return tabSessionId
  }
  if (saved) return saved

  // Tracing must not block API requests when storage is disabled or full.
  const id = tabSessionId ?? crypto.randomUUID()

  tabSessionId = writeOptionalItem(SESSION_KEY, id) ? undefined : id

  return id
}

export function generateTraceId(): string {
  return crypto.randomUUID()
}

import type { ErrorEvent } from '@sentry/core'

// Sentry 11 collects more data by default; preserve the previous restricted baseline.
export const SENTRY_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: {
    request: { deny: ['forwarded', '-ip', 'remote-', 'via', '-user'] },
    response: { deny: ['forwarded', '-ip', 'remote-', 'via', '-user'] },
  },
  httpBodies: [],
  urlQueryParams: {
    deny: [
      'forwarded',
      '-ip',
      'remote-',
      'via',
      '-user',
      'token',
      'code',
      'oauthCode',
      'codeChallenge',
    ],
  },
  genAI: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  graphQL: { document: false, variables: false },
}

const DIAGNOSTIC_HEADERS = new Set(['x-request-id', 'x-trace-id', 'content-type'])

export function parseTelemetrySampleRate(value: string | undefined): number {
  if (!value) return 0

  const parsed = Number(value)

  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : 0
}

export function cleanSentryDsn(value: string | undefined): string | undefined {
  const trimmed = value?.trim()

  return trimmed || undefined
}

export function sanitizeSentryEvent(event: ErrorEvent): ErrorEvent {
  delete event.user
  delete event.extra
  // Console, form and navigation breadcrumbs can contain account or checkout data.
  delete event.breadcrumbs
  if (event.request) {
    const { url, method, headers } = event.request

    event.request = {
      url: url?.split(/[?#]/, 1)[0],
      method,
      headers: Object.fromEntries(
        Object.entries(headers ?? {}).filter(([name]) =>
          DIAGNOSTIC_HEADERS.has(name.toLowerCase()),
        ),
      ),
    }
  }

  event.tags = { ...event.tags, application: 'iced-latte-frontend' }

  return event
}

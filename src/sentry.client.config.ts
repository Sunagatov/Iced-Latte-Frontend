import * as Sentry from '@sentry/nextjs'
import {
  cleanSentryDsn,
  parseTelemetrySampleRate,
  sanitizeSentryEvent,
  SENTRY_DATA_COLLECTION,
} from '@/shared/config/sentry'

const dsn = cleanSentryDsn(process.env.NEXT_PUBLIC_SENTRY_DSN)
const sentryEnabled =
  process.env.NEXT_PUBLIC_SENTRY_ENABLED === 'true' && dsn != null

// Sentry's Next.js SDK normalizes both local and external script URLs to app:/// paths.
// Classify the throwing frame locally. Never attach the original stack or URL.
function executorOrigin(reason: unknown) {
  try {
    if (!(reason instanceof Error) || typeof reason.stack !== 'string') {
      return 'unknown'
    }

    const filename = Sentry.defaultStackParser(reason.stack).at(-1)?.filename

    if (!filename) return 'unknown'

    const url = new URL(filename)

    if (url.pathname !== '/executors/200.js') return 'unknown'
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'unknown'

    return url.origin === window.location.origin ? 'same-origin' : 'cross-origin'
  } catch {
    return 'unknown'
  }
}

if (sentryEnabled) {
  const sessionRate = parseTelemetrySampleRate(
    process.env.NEXT_PUBLIC_SENTRY_REPLAYS_SESSION_SAMPLE_RATE,
  )
  const errorRate = parseTelemetrySampleRate(
    process.env.NEXT_PUBLIC_SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE,
  )

  Sentry.init({
    dsn,
    environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || 'production',
    dataCollection: SENTRY_DATA_COLLECTION,
    attachStacktrace: true,
    tracesSampleRate: parseTelemetrySampleRate(
      process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE,
    ),
    replaysSessionSampleRate: sessionRate,
    replaysOnErrorSampleRate: errorRate,
    integrations: sessionRate || errorRate
      ? [Sentry.replayIntegration({
        maskAllText: true,
        maskAllInputs: true,
        blockAllMedia: true,
      })]
      : [],
    beforeSend(event, hint) {
      const clean = sanitizeSentryEvent(event)
      const exception = clean.exception?.values?.at(-1)

      if (
        exception?.type === 'TypeError' &&
        exception.value === 'Cannot read properties of undefined (reading \'M_ID\')' &&
        exception.mechanism?.type ===
          'auto.browser.global_handlers.onunhandledrejection' &&
        exception.stacktrace?.frames?.at(-1)?.filename ===
          'app:///executors/200.js'
      ) {
        clean.tags = {
          ...clean.tags,
          executor_origin: executorOrigin(hint.originalException),
        }
      }

      return clean
    },
  })
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart

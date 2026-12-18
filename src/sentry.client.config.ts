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
    beforeSend: sanitizeSentryEvent,
  })
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart

jest.mock('@sentry/nextjs', () => ({
  init: jest.fn(),
  defaultStackParser: jest.requireActual('@sentry/browser').defaultStackParser,
  replayIntegration: jest.fn(() => ({ name: 'Replay' })),
  captureRouterTransitionStart: jest.fn(),
}))

describe('Sentry 11 initialization', () => {
  const originalEnv = process.env

  beforeEach(() => {
    jest.resetModules()
    process.env = {
      ...originalEnv,
      SENTRY_ENABLED: 'true',
      SENTRY_DSN: 'https://public@example.ingest.sentry.io/1',
      NEXT_PUBLIC_SENTRY_ENABLED: 'true',
      NEXT_PUBLIC_SENTRY_DSN: 'https://public@example.ingest.sentry.io/1',
    }
  })

  afterEach(() => {
    process.env = originalEnv
    jest.resetModules()
  })

  it('keeps session replay unloaded for error-only browser reporting', async () => {
    const sentry = await import('@sentry/nextjs')

    process.env.NEXT_PUBLIC_SENTRY_REPLAYS_SESSION_SAMPLE_RATE = '0'
    process.env.NEXT_PUBLIC_SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE = '0'
    await import('./sentry.client.config')

    expect(sentry.init).toHaveBeenCalled()
    expect(sentry.replayIntegration).not.toHaveBeenCalled()
  })

  describe('M_ID rejection attribution', () => {
    const message = 'Cannot read properties of undefined (reading \'M_ID\')'
    const executor = 'app:///executors/200.js'
    const rejection = 'auto.browser.global_handlers.onunhandledrejection'

    async function report(
      origin: string,
      { filename = executor, value = message, mechanism = rejection } = {},
    ) {
      const sentry = await import('@sentry/nextjs')

      await import('./sentry.client.config')
      const beforeSend = jest.mocked(sentry.init).mock.calls[0][0]!.beforeSend!
      const reason = new TypeError(value)

      reason.stack = origin
        ? `TypeError: ${value}\n    at h (${origin}/executors/200.js:1:761)`
        : undefined

      return beforeSend({
        type: undefined,
        exception: {
          values: [{
            type: 'TypeError',
            value,
            mechanism: { type: mechanism, handled: false },
            stacktrace: { frames: [{ filename }] },
          }],
        },
        request: { url: 'https://example.org/?token=private' },
        user: { id: 'private' },
        extra: { detail: 'private' },
        breadcrumbs: [{ message: 'private' }],
      }, { originalException: reason })
    }

    it.each([
      [location.origin, 'same-origin'],
      ['https://external.invalid', 'cross-origin'],
      ['app://', 'unknown'],
      ['', 'unknown'],
    ])('keeps the event and tags only the origin category for %s', async (origin, expected) => {
      const event = await report(origin)

      expect(event?.tags).toMatchObject({
        executor_origin: expected,
        application: 'iced-latte-frontend',
      })
      expect(JSON.stringify(event)).not.toMatch(/external\.invalid|private|at h/)
    })

    it.each([
      { filename: 'app:///_next/static/chunks/main.js' },
      { value: 'Other failure' },
      { mechanism: 'auto.browser.global_handlers.onerror' },
    ])('keeps other errors without the executor tag (%j)', async (changes) => {
      const event = await report(location.origin, changes)

      expect(event).not.toBeNull()
      expect(event?.tags).not.toHaveProperty('executor_origin')
    })
  })

  it.each([
    './sentry.client.config',
    './sentry.server.config',
    './sentry.edge.config',
  ])('keeps sensitive data collection disabled in %s', async (config) => {
    const sentry = await import('@sentry/nextjs')

    await import(config)

    expect(sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({
        dataCollection: expect.objectContaining({
          userInfo: false,
          cookies: false,
          httpBodies: [],
          genAI: { inputs: false, outputs: false },
          databaseQueryData: false,
          queues: false,
          graphQL: { document: false, variables: false },
        }),
        beforeSend: expect.any(Function),
      }),
    )
  })
})

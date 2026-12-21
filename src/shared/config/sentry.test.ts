import {
  cleanSentryDsn,
  parseTelemetrySampleRate,
  sanitizeSentryEvent,
} from '@/shared/config/sentry'

describe('Sentry config helpers', () => {
  it('retains diagnostic context without account or checkout fields', () => {
    const event = sanitizeSentryEvent({
      type: undefined,
      request: {
        url: 'https://example.org/checkout?token=private#fragment',
        query_string: 'token=private',
        data: { password: 'private' },
        cookies: { session: 'private' },
        method: 'POST',
      },
      user: { id: 'private' },
      breadcrumbs: [{ message: 'private' }],
      extra: { metadata: 'private' },
      tags: { component: 'payment' },
    })

    expect(JSON.stringify(event)).not.toMatch(/private|fragment/)
    expect(event.request?.url).toBe('https://example.org/checkout')
    expect(event.request?.method).toBe('POST')
    expect(event.tags).toMatchObject({
      component: 'payment',
      application: 'iced-latte-frontend',
    })
  })

  it('parses valid sample rates', () => {
    expect(parseTelemetrySampleRate('0')).toBe(0)
    expect(parseTelemetrySampleRate('0.25')).toBe(0.25)
    expect(parseTelemetrySampleRate('1')).toBe(1)
  })

  it('defaults invalid sample rates to zero', () => {
    expect(parseTelemetrySampleRate(undefined)).toBe(0)
    expect(parseTelemetrySampleRate('')).toBe(0)
    expect(parseTelemetrySampleRate('-1')).toBe(0)
    expect(parseTelemetrySampleRate('2')).toBe(0)
    expect(parseTelemetrySampleRate('abc')).toBe(0)
  })

  it('normalizes blank DSNs', () => {
    expect(cleanSentryDsn(undefined)).toBeUndefined()
    expect(cleanSentryDsn('   ')).toBeUndefined()
    expect(cleanSentryDsn(' https://public@sentry.example/1 ')).toBe(
      'https://public@sentry.example/1',
    )
  })

  it('removes sensitive request headers case-insensitively', () => {
    const event = sanitizeSentryEvent({
      type: undefined,
      request: {
        headers: {
          Authorization: 'Bearer token',
          Cookie: 'session=value',
          'X-OAuth-Verifier': 'private-verifier',
          'x-request-id': 'request-id',
        },
      },
    })

    expect(event.request?.headers).toEqual({
      'x-request-id': 'request-id',
    })
  })
})

/**
 * @jest-environment node
 */
process.env.NEXT_PUBLIC_API_URL = 'http://backend'
process.env.NEXT_PUBLIC_FRONTEND_URL = 'http://localhost'

import {
  GET,
  POST,
  PUT,
  PATCH,
  DELETE,
  OPTIONS,
} from '@/app/api/proxy/[...path]/route'
import { NextRequest } from 'next/server'
import { COOKIE_NAMES } from '@/shared/auth/cookieNames'
import { FETCH_TIMEOUT_MS } from '@/app/api/proxy/[...path]/proxyConstants'
import { rotateRefreshToken } from '@/app/api/proxy/[...path]/proxyAuth'

function makeJwt(
  expOffsetSeconds = 3600,
  extraClaims: Record<string, unknown> = {},
): string {
  const payload = Buffer.from(
    JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + expOffsetSeconds,
      ...extraClaims,
    }),
  ).toString('base64url')

  return `header.${payload}.signature`
}

function makeRequest(
  method: string,
  path: string,
  body?: unknown,
  headers?: Record<string, string>,
): NextRequest {
  const url = `http://localhost/api/proxy/${path}`

  return new NextRequest(url, {
    method,
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(method !== 'GET' && method !== 'HEAD'
        ? { origin: process.env.NEXT_PUBLIC_FRONTEND_URL ?? 'http://localhost' }
        : {}),
      ...(headers ?? {}),
    },
  })
}

function mockFetch(
  status: number,
  body: unknown,
  contentType = 'application/json',
  extraHeaders?: Record<string, string>,
) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: status < 400,
    status,
    headers: {
      get: (h: string) => {
        const normalized = h.toLowerCase()

        if (normalized === 'content-type') return contentType

        return extraHeaders?.[normalized] ?? null
      },
    },
    text: () => Promise.resolve(JSON.stringify(body)),
  })
}

describe('proxy route', () => {
  const originalNodeEnv = process.env.NODE_ENV
  const originalPublicApiUrl = process.env.NEXT_PUBLIC_API_URL
  const originalFrontendUrl = process.env.NEXT_PUBLIC_FRONTEND_URL
  const env = process.env as Record<string, string | undefined>

  afterEach(() => {
    delete process.env.INTERNAL_API_URL
    env.NODE_ENV = originalNodeEnv
    process.env.NEXT_PUBLIC_API_URL = originalPublicApiUrl
    process.env.NEXT_PUBLIC_FRONTEND_URL = originalFrontendUrl
    jest.restoreAllMocks()
  })

  it('OPTIONS returns 200', async () => {
    const res = await OPTIONS(
      new NextRequest('http://localhost/api/proxy/test', {
        method: 'OPTIONS',
        headers: { origin: 'http://localhost' },
      }),
    )

    expect(res.status).toBe(200)
  })

  it('keeps the timeout active while the upstream response body is pending', async () => {
    jest.useFakeTimers()

    try {
      global.fetch = jest.fn(async (_url, options) => {
        const signal = options?.signal

        if (!signal) throw new Error('Expected an upstream timeout signal')
        const body = new ReadableStream({
          start(controller) {
            signal.addEventListener('abort', () => {
              controller.error(signal.reason)
            })
          },
        })

        return new Response(body, { headers: { 'Content-Type': 'application/json' } })
      })

      const result = GET(makeRequest('GET', 'products'), {
        params: Promise.resolve({ path: ['products'] }),
      })

      await jest.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS)
      expect((await result).status).toBe(503)
    } finally {
      jest.useRealTimers()
    }
  })

  it('shares one rejected refresh and preserves the upstream status and retry hint', async () => {
    const refreshToken = makeJwt(3600, { sub: 'rejected-refresh-fixture' })

    mockFetch(429, { error: 'Try again later' }, 'application/json', {
      'retry-after': '30',
    })

    const context = { params: Promise.resolve({ path: ['auth', 'refresh'] }) }
    const request = () =>
      makeRequest('POST', 'auth/refresh', undefined, {
        cookie: `${COOKIE_NAMES.refresh}=${refreshToken}`,
      })
    const responses = await Promise.all([
      POST(request(), context),
      POST(request(), context),
    ])

    expect(global.fetch).toHaveBeenCalledTimes(1)
    for (const response of responses) {
      expect(response.status).toBe(429)
      expect(response.headers.get('Retry-After')).toBe('30')
      expect(await response.json()).toEqual({ error: 'Try again later' })
    }
  })

  it('evicts successful refreshes after five seconds without a repeated request', async () => {
    jest.useFakeTimers()

    try {
      global.fetch = jest.fn(async () => Response.json({
        token: 'fixture-access',
        refreshToken: 'fixture-refresh',
      }))

      await rotateRefreshToken('expiry-fixture-one')
      await rotateRefreshToken('expiry-fixture-two')
      expect(jest.getTimerCount()).toBe(2)
      await jest.advanceTimersByTimeAsync(5000)
      expect(jest.getTimerCount()).toBe(0)
      await rotateRefreshToken('expiry-fixture-one')
      expect(global.fetch).toHaveBeenCalledTimes(3)
    } finally {
      jest.useRealTimers()
    }
  })

  it('GET proxies request and returns data', async () => {
    mockFetch(200, { products: [] })

    const res = await GET(makeRequest('GET', 'products'), {
      params: Promise.resolve({ path: ['products'] }),
    })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ products: [] })
  })

  it.each(['Cold Brew', 'café 茶', 'latte &size=999#notes'])(
    'preserves the decoded search keyword %s without changing other parameters',
    async (keyword) => {
      mockFetch(200, { products: [] })
      const query = new URLSearchParams({ keyword, size: '6', _catalog_search: '2' })
      const response = await GET(makeRequest('GET', `products?${query}`), {
        params: Promise.resolve({ path: ['products'] }),
      })
      const upstream = new URL(
        jest.mocked(global.fetch).mock.calls[0][0] as string,
      )

      expect(response.status).toBe(200)
      expect(upstream.searchParams.get('keyword')).toBe(keyword)
      expect(upstream.searchParams.getAll('size')).toEqual(['6'])
      expect(upstream.searchParams.has('_catalog_search')).toBe(false)
      expect(upstream.hash).toBe('')
    },
  )

  it('uses internal API URL when configured', async () => {
    process.env.INTERNAL_API_URL = 'http://iced-latte-backend:8083/api/v1'
    mockFetch(200, { products: [] })

    const res = await GET(makeRequest('GET', 'products'), {
      params: Promise.resolve({ path: ['products'] }),
    })

    expect(res.status).toBe(200)
    expect(global.fetch).toHaveBeenCalledWith(
      'http://iced-latte-backend:8083/api/v1/products',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('fails closed in production when INTERNAL_API_URL is missing', async () => {
    env.NODE_ENV = 'production'
    process.env.NEXT_PUBLIC_API_URL = 'https://api.iced-latte.uk/api/v1'
    global.fetch = jest.fn()

    const res = await GET(makeRequest('GET', 'products'), {
      params: Promise.resolve({ path: ['products'] }),
    })

    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'API unavailable' })
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it('returns 400 for invalid path characters', async () => {
    const res = await GET(makeRequest('GET', 'bad path!'), {
      params: Promise.resolve({ path: ['bad path!'] }),
    })

    expect(res.status).toBe(400)
  })

  it('returns 503 when fetch throws', async () => {
    ;(global as { fetch: unknown }).fetch = jest
      .fn()
      .mockRejectedValue(new Error('network'))

    const res = await GET(makeRequest('GET', 'products'), {
      params: Promise.resolve({ path: ['products'] }),
    })

    expect(res.status).toBe(503)
  })

  it('returns error status from backend', async () => {
    mockFetch(404, { message: 'Not found' })

    const res = await GET(makeRequest('GET', 'products'), {
      params: Promise.resolve({ path: ['products'] }),
    })

    expect(res.status).toBe(404)
  })

  it('parses application/problem+json as JSON', async () => {
    mockFetch(
      400,
      {
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        detail: 'Validation failed',
      },
      'application/problem+json',
    )

    const res = await GET(makeRequest('GET', 'products'), {
      params: Promise.resolve({ path: ['products'] }),
    })

    expect(res.status).toBe(400)
    const body = await res.json()

    expect(body.detail).toBe('Validation failed')
    expect(body.type).toBe('about:blank')
  })

  it('POST proxies request', async () => {
    mockFetch(200, { ok: true })

    const res = await POST(
      makeRequest('POST', 'telemetry', { event: 'view' }),
      {
        params: Promise.resolve({ path: ['telemetry'] }),
      },
    )

    expect(res.status).toBe(200)
    expect(global.fetch).toHaveBeenCalled()
  })

  it('rejects mutating requests from disallowed origins', async () => {
    global.fetch = jest.fn()

    const res = await POST(
      makeRequest(
        'POST',
        'telemetry',
        { event: 'view' },
        {
          origin: 'https://evil.example',
        },
      ),
      {
        params: Promise.resolve({ path: ['telemetry'] }),
      },
    )

    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Invalid request origin' })
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it('accepts referer fallback for mutating requests', async () => {
    mockFetch(200, { ok: true })

    const res = await POST(
      makeRequest(
        'POST',
        'telemetry',
        { event: 'view' },
        {
          origin: '',
          referer: 'http://localhost/account',
        },
      ),
      {
        params: Promise.resolve({ path: ['telemetry'] }),
      },
    )

    expect(res.status).toBe(200)
    expect(global.fetch).toHaveBeenCalled()
  })

  it('returns 413 for oversized request bodies before proxying', async () => {
    global.fetch = jest.fn()

    const res = await POST(
      makeRequest(
        'POST',
        'telemetry',
        { event: 'view' },
        {
          'content-length': String(5 * 1024 * 1024 + 1),
        },
      ),
      {
        params: Promise.resolve({ path: ['telemetry'] }),
      },
    )

    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({ error: 'Request body too large' })
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it('returns 413 for invalid declared content lengths', async () => {
    global.fetch = jest.fn()

    const res = await POST(
      makeRequest(
        'POST',
        'telemetry',
        { event: 'view' },
        {
          'content-length': '-1',
        },
      ),
      {
        params: Promise.resolve({ path: ['telemetry'] }),
      },
    )

    expect(res.status).toBe(413)
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it('does not forward browser-supplied proxy identity headers', async () => {
    mockFetch(200, { ok: true })

    const res = await POST(
      makeRequest(
        'POST',
        'telemetry',
        { event: 'view' },
        {
          'x-forwarded-for': '203.0.113.10',
          'x-forwarded-proto': 'https',
          'x-real-ip': '203.0.113.11',
        },
      ),
      {
        params: Promise.resolve({ path: ['telemetry'] }),
      },
    )

    expect(res.status).toBe(200)
    expect(global.fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.not.objectContaining({
          'X-Forwarded-For': expect.any(String),
          'X-Forwarded-Proto': expect.any(String),
          'X-Real-IP': expect.any(String),
        }),
      }),
    )
  })

  it('does not forward backend Set-Cookie from non-auth-token paths', async () => {
    mockFetch(200, { ok: true }, 'application/json', {
      'set-cookie': 'backendSession=abc; Path=/; HttpOnly',
    })

    const res = await POST(
      makeRequest('POST', 'telemetry', { event: 'view' }),
      {
        params: Promise.resolve({ path: ['telemetry'] }),
      },
    )

    expect(res.status).toBe(200)
    expect(res.headers.getSetCookie()).toEqual([])
  })

  it('preserves backend 201 created responses', async () => {
    mockFetch(201, { id: 'created-id' })

    const res = await POST(
      makeRequest('POST', 'users/addresses', { city: 'London' }),
      {
        params: Promise.resolve({ path: ['users', 'addresses'] }),
      },
    )

    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ id: 'created-id' })
  })

  it.each(['', 'malformed', makeJwt(-60)])(
    'ends guest bootstrap locally when neither cookie is usable (case %#)',
    async (value) => {
      global.fetch = jest.fn()
      const headers = { cookie: `token=${value}; refreshToken=${value}` }
      const profile = await GET(makeRequest('GET', 'users', undefined, headers), {
        params: Promise.resolve({ path: ['users'] }),
      })
      const refresh = await POST(makeRequest('POST', 'auth/refresh', undefined, headers), {
        params: Promise.resolve({ path: ['auth', 'refresh'] }),
      })

      expect(profile.status).toBe(401)
      expect(await profile.json()).toEqual({ type: 'no-session' })
      expect(profile.headers.get('Cache-Control')).toContain('no-store')
      expect(refresh.status).toBe(401)
      expect(global.fetch).not.toHaveBeenCalled()
    },
  )

  it('keeps a usable access cookie eligible for a backend profile check', async () => {
    mockFetch(200, { id: 'account' })
    const res = await GET(makeRequest('GET', 'users', undefined, {
      cookie: `token=${makeJwt()}`,
    }), { params: Promise.resolve({ path: ['users'] }) })

    expect(res.status).toBe(200)
    expect(global.fetch).toHaveBeenCalledTimes(1)
  })

  it('never rotates a refresh cookie on GET', async () => {
    global.fetch = jest.fn()
    const res = await GET(makeRequest('GET', 'auth/refresh', undefined, {
      cookie: `refreshToken=${makeJwt()}`,
    }), { params: Promise.resolve({ path: ['auth', 'refresh'] }) })

    expect(res.status).toBe(405)
    expect(res.headers.get('Allow')).toBe('POST')
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it('refresh persists rotated auth cookies and redacts token body', async () => {
    global.fetch = jest.fn().mockResolvedValue(
      Response.json({ token: 'new-access', refreshToken: 'new-refresh' }),
    )

    const res = await POST(makeRequest('POST', 'auth/refresh', undefined, {
      cookie: `refreshToken=${makeJwt(3600, { testCase: 'rotation' })}`,
    }), {
      params: Promise.resolve({ path: ['auth', 'refresh'] }),
    })

    const setCookie = res.headers.getSetCookie()

    expect(res.status).toBe(200)
    expect(setCookie.some((value) => value.includes('token=new-access'))).toBe(
      true,
    )
    expect(
      setCookie.some((value) => value.includes('refreshToken=new-refresh')),
    ).toBe(true)
    expect(await res.json()).toEqual({ authenticated: true })
  })

  it('deduplicates concurrent auth refresh rotations for the same refresh cookie', async () => {
    let resolveRefresh: ((value: ResponseLike) => void) | null = null
    let refreshCalls = 0

    type ResponseLike = {
      ok: boolean
      status: number
      headers: { get: (name: string) => string | null }
      json: () => Promise<unknown>
      text: () => Promise<string>
    }
    ;(global as { fetch: unknown }).fetch = jest.fn((url: string) => {
      if (url.endsWith('/auth/refresh')) {
        refreshCalls += 1

        return new Promise((resolve) => {
          resolveRefresh = resolve
        })
      }

      throw new Error(`Unexpected fetch URL: ${url}`)
    })

    const refreshCookie = makeJwt(3600, { testCase: 'concurrent-refresh' })
    const requestHeaders = {
      cookie: `refreshToken=${refreshCookie}`,
    }

    const firstResponsePromise = POST(
      makeRequest('POST', 'auth/refresh', undefined, requestHeaders),
      {
        params: Promise.resolve({ path: ['auth', 'refresh'] }),
      },
    )
    const secondResponsePromise = POST(
      makeRequest('POST', 'auth/refresh', undefined, requestHeaders),
      {
        params: Promise.resolve({ path: ['auth', 'refresh'] }),
      },
    )

    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(refreshCalls).toBe(1)

    expect(resolveRefresh).not.toBeNull()
    resolveRefresh!({
      ok: true,
      status: 200,
      headers: {
        get: (name: string) =>
          name.toLowerCase() === 'content-type' ? 'application/json' : null,
      },
      json: () =>
        Promise.resolve({ token: 'new-access', refreshToken: 'new-refresh' }),
      text: () =>
        Promise.resolve(
          JSON.stringify({ token: 'new-access', refreshToken: 'new-refresh' }),
        ),
    })

    const [firstResponse, secondResponse] = await Promise.all([
      firstResponsePromise,
      secondResponsePromise,
    ])

    expect(firstResponse.status).toBe(200)
    expect(secondResponse.status).toBe(200)
    expect(await firstResponse.json()).toEqual({ authenticated: true })
    expect(await secondResponse.json()).toEqual({ authenticated: true })
  })

  it('reuses the just-rotated token pair when a stale refresh cookie arrives right after a successful refresh', async () => {
    let refreshCalls = 0

    ;(global as { fetch: unknown }).fetch = jest.fn((url: string) => {
      if (!url.endsWith('/auth/refresh')) {
        throw new Error(`Unexpected fetch URL: ${url}`)
      }

      refreshCalls += 1

      return Promise.resolve({
        ok: true,
        status: 200,
        headers: {
          get: (name: string) =>
            name.toLowerCase() === 'content-type' ? 'application/json' : null,
        },
        json: () =>
          Promise.resolve({ token: 'new-access', refreshToken: 'new-refresh' }),
        text: () =>
          Promise.resolve(
            JSON.stringify({
              token: 'new-access',
              refreshToken: 'new-refresh',
            }),
          ),
      })
    })

    const refreshCookie = makeJwt(3600, { testCase: 'stale-refresh-reuse' })
    const requestHeaders = {
      cookie: `refreshToken=${refreshCookie}`,
    }

    const firstResponse = await POST(
      makeRequest('POST', 'auth/refresh', undefined, requestHeaders),
      {
        params: Promise.resolve({ path: ['auth', 'refresh'] }),
      },
    )
    const secondResponse = await POST(
      makeRequest('POST', 'auth/refresh', undefined, requestHeaders),
      {
        params: Promise.resolve({ path: ['auth', 'refresh'] }),
      },
    )

    expect(refreshCalls).toBe(1)
    expect(firstResponse.status).toBe(200)
    expect(secondResponse.status).toBe(200)
    expect(await firstResponse.json()).toEqual({ authenticated: true })
    expect(await secondResponse.json()).toEqual({ authenticated: true })
  })

  it('deduplicates silent refresh when concurrent proxy requests share the same expired access cookie', async () => {
    let resolveRefresh: ((value: ResponseLike) => void) | null = null
    let refreshCalls = 0
    const userCalls: Array<Record<string, string> | undefined> = []

    type ResponseLike = {
      ok: boolean
      status: number
      headers: { get: (name: string) => string | null }
      json: () => Promise<unknown>
      text: () => Promise<string>
    }
    ;(global as { fetch: unknown }).fetch = jest.fn(
      (url: string, options?: RequestInit) => {
        if (url.endsWith('/auth/refresh')) {
          refreshCalls += 1

          return new Promise((resolve) => {
            resolveRefresh = resolve
          })
        }

        if (url.endsWith('/users')) {
          userCalls.push(options?.headers as Record<string, string> | undefined)

          return Promise.resolve({
            ok: true,
            status: 200,
            headers: {
              get: (name: string) =>
                name.toLowerCase() === 'content-type'
                  ? 'application/json'
                  : null,
            },
            text: () =>
              Promise.resolve(JSON.stringify({ email: 'alice@example.com' })),
          })
        }

        throw new Error(`Unexpected fetch URL: ${url}`)
      },
    )

    const refreshCookie = makeJwt(3600, { testCase: 'silent-refresh-dedupe' })
    const requestHeaders = {
      cookie: `token=${makeJwt(-100, { testCase: 'expired-access' })}; refreshToken=${refreshCookie}`,
    }

    const firstResponsePromise = GET(
      makeRequest('GET', 'users', undefined, requestHeaders),
      {
        params: Promise.resolve({ path: ['users'] }),
      },
    )
    const secondResponsePromise = GET(
      makeRequest('GET', 'users', undefined, requestHeaders),
      {
        params: Promise.resolve({ path: ['users'] }),
      },
    )

    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(refreshCalls).toBe(1)

    expect(resolveRefresh).not.toBeNull()
    resolveRefresh!({
      ok: true,
      status: 200,
      headers: {
        get: (name: string) =>
          name.toLowerCase() === 'content-type' ? 'application/json' : null,
      },
      json: () =>
        Promise.resolve({ token: 'new-access', refreshToken: 'new-refresh' }),
      text: () =>
        Promise.resolve(
          JSON.stringify({ token: 'new-access', refreshToken: 'new-refresh' }),
        ),
    })

    const [firstResponse, secondResponse] = await Promise.all([
      firstResponsePromise,
      secondResponsePromise,
    ])

    expect(firstResponse.status).toBe(200)
    expect(secondResponse.status).toBe(200)
    expect(refreshCalls).toBe(1)
    expect(userCalls).toHaveLength(2)
    expect(userCalls).toEqual([
      expect.objectContaining({ Authorization: 'Bearer new-access' }),
      expect.objectContaining({ Authorization: 'Bearer new-access' }),
    ])
  })

  it('oauth token handoff persists auth cookies and does not expose tokens to client', async () => {
    mockFetch(200, { token: 'oauth-access', refreshToken: 'oauth-refresh' })

    const res = await POST(
      makeRequest('POST', 'auth/oauth/token?code=handoff-code', undefined, {
        cookie: 'oauth_browser_verifier=' + 'B'.repeat(43),
      }),
      {
        params: Promise.resolve({ path: ['auth', 'oauth', 'token'] }),
      },
    )

    const setCookie = res.headers.getSetCookie()

    expect(res.status).toBe(200)
    expect(
      setCookie.some((value) => value.includes('token=oauth-access')),
    ).toBe(true)
    expect(
      setCookie.some((value) => value.includes('refreshToken=oauth-refresh')),
    ).toBe(true)
    expect(await res.json()).toEqual({ authenticated: true })
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/auth/oauth/token?code=handoff-code'),
      expect.objectContaining({ method: 'POST' }),
    )
  })

  it('authenticate persists auth cookies and does not expose tokens to client', async () => {
    mockFetch(200, { token: 'access-token', refreshToken: 'refresh-token' })

    const res = await POST(
      makeRequest('POST', 'auth/authenticate', {
        email: 'olivia@example.com',
        password: 'p@ss1logic11',
      }),
      {
        params: Promise.resolve({ path: ['auth', 'authenticate'] }),
      },
    )

    const setCookie = res.headers.getSetCookie()

    expect(res.status).toBe(200)
    expect(
      setCookie.some((value) => value.includes('token=access-token')),
    ).toBe(true)
    expect(
      setCookie.some((value) => value.includes('refreshToken=refresh-token')),
    ).toBe(true)
    expect(await res.json()).toEqual({ authenticated: true })
  })

  it('register persists auth cookies and does not expose tokens to client', async () => {
    mockFetch(200, { token: 'access-token', refreshToken: 'refresh-token' })

    const res = await POST(
      makeRequest('POST', 'auth/register', {
        firstName: 'Olivia',
        lastName: 'Example',
        email: 'olivia@example.com',
        password: 'p@ss1logic11',
      }),
      {
        params: Promise.resolve({ path: ['auth', 'register'] }),
      },
    )

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ authenticated: true })
  })

  it('logout forwards access token as bearer auth and refresh token in X-Refresh-Token', async () => {
    mockFetch(200, {})
    const accessToken = makeJwt()

    const res = await POST(
      makeRequest('POST', 'auth/logout', undefined, {
        cookie: `token=${accessToken}; refreshToken=refresh.jwt.value`,
      }),
      {
        params: Promise.resolve({ path: ['auth', 'logout'] }),
      },
    )

    expect(res.status).toBe(200)
    expect(global.fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'Authorization': `Bearer ${accessToken}`,
          'X-Refresh-Token': 'refresh.jwt.value',
        }),
      }),
    )
  })

  it('PUT proxies request', async () => {
    mockFetch(200, { ok: true })

    const res = await PUT(makeRequest('PUT', 'users'), {
      params: Promise.resolve({ path: ['users'] }),
    })

    expect(res.status).toBe(200)
  })

  it('PATCH proxies request', async () => {
    mockFetch(200, { ok: true })

    const res = await PATCH(makeRequest('PATCH', 'users'), {
      params: Promise.resolve({ path: ['users'] }),
    })

    expect(res.status).toBe(200)
  })

  it('DELETE proxies request', async () => {
    mockFetch(200, {})

    const res = await DELETE(makeRequest('DELETE', 'cart/1'), {
      params: Promise.resolve({ path: ['cart', '1'] }),
    })

    expect(res.status).toBe(200)
  })

  it('preserves backend 204 no-content responses without forcing JSON', async () => {
    ;(global as { fetch: unknown }).fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 204,
      headers: {
        get: () => null,
      },
      text: () => Promise.resolve(''),
    })

    const res = await DELETE(makeRequest('DELETE', 'users/addresses/123'), {
      params: Promise.resolve({ path: ['users', 'addresses', '123'] }),
    })

    expect(res.status).toBe(204)
    expect(await res.text()).toBe('')
  })

  it('handles plain text response', async () => {
    ;(global as { fetch: unknown }).fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: {
        get: (h: string) => (h === 'content-type' ? 'text/plain' : null),
      },
      text: () => Promise.resolve('ok'),
    })

    const res = await GET(makeRequest('GET', 'health'), {
      params: Promise.resolve({ path: ['health'] }),
    })

    expect(res.status).toBe(200)
  })
})

describe('authentication transaction credentials', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_API_URL = 'http://backend'
    process.env.NEXT_PUBLIC_FRONTEND_URL = 'http://localhost'
  })
  it('rejects an unsolicited handoff, including a caller-supplied verifier header', async () => {
    mockFetch(200, { token: 'access', refreshToken: 'refresh' })
    const response = await POST(
      makeRequest(
        'POST',
        'auth/oauth/token?code=' + 'A'.repeat(43),
        undefined,
        { 'X-OAuth-Verifier': 'B'.repeat(43) },
      ),
      { params: Promise.resolve({ path: ['auth', 'oauth', 'token'] }) },
    )

    expect(response.status).toBe(400)
    expect(global.fetch).not.toHaveBeenCalled()
  })
  it('uses only the HttpOnly-cookie verifier and removes it after completion', async () => {
    mockFetch(200, { token: 'access', refreshToken: 'refresh' })
    const response = await POST(
      makeRequest(
        'POST',
        'auth/oauth/token?code=' + 'A'.repeat(43),
        undefined,
        {
          'cookie': 'oauth_browser_verifier=' + 'B'.repeat(43),
          'X-OAuth-Verifier': 'attacker',
        },
      ),
      { params: Promise.resolve({ path: ['auth', 'oauth', 'token'] }) },
    )

    expect(response.status).toBe(200)
    expect(jest.mocked(global.fetch).mock.calls[0][1]?.headers).toMatchObject({
      'X-OAuth-Verifier': 'B'.repeat(43),
    })
    expect(response.cookies.get('oauth_browser_verifier')?.value).toBe('')
    expect(await response.json()).toEqual({ authenticated: true })
  })
  it('redeems a stored recovery link without exposing the token to browser JavaScript', async () => {
    mockFetch(200, {})
    const response = await POST(
      makeRequest(
        'POST',
        'auth/password/change',
        {
          code: 'stored-recovery-link',
          password: 'gentle river coffee morning',
        },
        { cookie: 'password_recovery=' + 'C'.repeat(43) },
      ),
      { params: Promise.resolve({ path: ['auth', 'password', 'change'] }) },
    )

    expect(response.status).toBe(200)
    expect(
      JSON.parse(jest.mocked(global.fetch).mock.calls[0][1]?.body as string)
        .code,
    ).toBe('C'.repeat(43))
    expect(response.cookies.get('password_recovery')?.value).toBe('')
  })
  it('rejects a stored-link marker without a recovery cookie', async () => {
    mockFetch(200, {})
    const response = await POST(
      makeRequest('POST', 'auth/password/change', {
        code: 'stored-recovery-link',
        password: 'gentle river coffee morning',
      }),
      { params: Promise.resolve({ path: ['auth', 'password', 'change'] }) },
    )

    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ type: 'invalid-email-token' })
    expect(global.fetch).not.toHaveBeenCalled()
  })
})

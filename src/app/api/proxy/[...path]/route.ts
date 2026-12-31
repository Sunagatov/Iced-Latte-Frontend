import {
  OAUTH_VERIFIER_COOKIE,
  RECOVERY_COOKIE,
  STORED_RECOVERY_TOKEN,
} from '@/shared/auth/flowCookies'
import type { NextRequest } from 'next/server'
import { COOKIE_NAMES } from '@/shared/auth/cookieNames'
import { hasRecoverableSession, isTokenExpired, NO_SESSION } from '@/shared/auth/token'
import { NextResponse } from 'next/server'
import { createCorsResponse, handleOptions } from '@/shared/utils/corsUtils'
import { getAllowedFrontendOrigins } from '@/shared/config/frontendOrigins'
import { CATALOG_SEARCH_CACHE_PARAMETER } from '@/shared/config/constants'
import { getApiBaseUrl, type ProxyMethod } from './proxyConstants'
import {
  fetchWithTimeout,
  forwardHeaders,
  readProxyBody,
  sanitizePath,
  sanitizeQueryString,
} from './proxyRequest'
import { refreshAuthHeaderIfNeeded, rotateRefreshToken } from './proxyAuth'
import { createProxyResponse } from './proxyResponse'

type RouteContext = {
  params: Promise<{ path: string[] }>
}

const MUTATING_METHODS = new Set<ProxyMethod>([
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
])

function extractRequestOrigin(request: NextRequest): string | undefined {
  const rawOrigin =
    request.headers.get('origin') || request.headers.get('referer')

  if (!rawOrigin) return undefined

  try {
    return new URL(rawOrigin).origin
  } catch {
    return undefined
  }
}

function hasAllowedOrigin(request: NextRequest, method: ProxyMethod): boolean {
  if (!MUTATING_METHODS.has(method)) {
    return true
  }

  const requestOrigin = extractRequestOrigin(request)

  if (!requestOrigin) {
    return false
  }

  return getAllowedFrontendOrigins().includes(requestOrigin)
}

function noSessionResponse(origin?: string) {
  const response = createCorsResponse({ type: NO_SESSION }, 401, origin)

  response.headers.set('Cache-Control', 'private, no-store')

  return response
}

async function handleProxy(
  request: NextRequest,
  method: ProxyMethod,
  path: string[],
) {
  const requestOrigin = extractRequestOrigin(request)
  const safePath = sanitizePath(path)

  if (!safePath) {
    return createCorsResponse({ error: 'Invalid path' }, 400, requestOrigin)
  }

  const apiBaseUrl = getApiBaseUrl()

  if (!apiBaseUrl) {
    return createCorsResponse({ error: 'API unavailable' }, 503, requestOrigin)
  }

  if (!hasAllowedOrigin(request, method)) {
    return createCorsResponse(
      { error: 'Invalid request origin' },
      403,
      requestOrigin,
    )
  }

  const refreshToken = request.cookies.get(COOKIE_NAMES.refresh)?.value

  if (
    method === 'GET' &&
    safePath === 'users' &&
    !hasRecoverableSession(request.cookies.get(COOKIE_NAMES.access)?.value, refreshToken)
  ) {
    return noSessionResponse(requestOrigin)
  }

  if (safePath === 'auth/refresh') {
    if (method !== 'POST') {
      const response = createCorsResponse({ error: 'Method not allowed' }, 405, requestOrigin)

      response.headers.set('Allow', 'POST')

      return response
    }
    if (!refreshToken || isTokenExpired(refreshToken)) {
      return noSessionResponse(requestOrigin)
    }

    const refresh = await rotateRefreshToken(refreshToken)
    const response =
      'tokens' in refresh ? Response.json(refresh.tokens) : refresh.failure.clone()

    try {
      return await createProxyResponse(response, safePath, null, requestOrigin)
    } catch {
      return createCorsResponse({ error: 'API unavailable' }, 503, requestOrigin)
    }
  }

  const url = new URL(request.url)

  if (method === 'GET' && safePath === 'products') {
    url.searchParams.delete(CATALOG_SEARCH_CACHE_PARAMETER)
  }
  const apiUrl = `${apiBaseUrl}/${safePath}${sanitizeQueryString(url.searchParams)}`
  let body = await readProxyBody(request, method, requestOrigin)

  if (body instanceof NextResponse) return body

  const headers = forwardHeaders(request, safePath) as Record<string, string>

  if (safePath === 'auth/oauth/token') {
    const verifier = request.cookies.get(OAUTH_VERIFIER_COOKIE)?.value

    if (
      method !== 'POST' ||
      !verifier ||
      !/^[A-Za-z0-9_-]{43}$/.test(verifier)
    ) {
      return createCorsResponse(
        { error: 'Start sign-in again' },
        400,
        requestOrigin,
      )
    }
    headers['X-OAuth-Verifier'] = verifier
  }
  if (safePath === 'auth/password/change' && method === 'POST' && body) {
    try {
      const payload = JSON.parse(new TextDecoder().decode(body as ArrayBuffer))

      if (payload.code === STORED_RECOVERY_TOKEN) {
        const token = request.cookies.get(RECOVERY_COOKIE)?.value

        if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
          return createCorsResponse(
            {
              type: 'invalid-email-token',
              error: 'Recovery link expired',
            },
            400,
            requestOrigin,
          )
        }
        payload.code = token
        body = JSON.stringify(payload)
      }
    } catch {
      return createCorsResponse(
        { error: 'Invalid recovery request' },
        400,
        requestOrigin,
      )
    }
  }
  const refreshedTokens = await refreshAuthHeaderIfNeeded(
    request,
    safePath,
    headers,
  )

  try {
    return await fetchWithTimeout(apiUrl, { method, headers, body }, async (response) => {
      const proxyResponse = await createProxyResponse(
        response,
        safePath,
        refreshedTokens,
        requestOrigin,
      )

      if (safePath === 'auth/oauth/token')
        proxyResponse.cookies.set(OAUTH_VERIFIER_COOKIE, '', {
          path: '/api/proxy/auth/oauth/token',
          maxAge: 0,
        })
      if (safePath === 'auth/password/change' && response.ok)
        proxyResponse.cookies.set(RECOVERY_COOKIE, '', { path: '/', maxAge: 0 })

      return proxyResponse
    })
  } catch {
    return createCorsResponse({ error: 'API unavailable' }, 503, requestOrigin)
  }
}

export function OPTIONS(request: NextRequest) {
  return handleOptions(request)
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  const { path } = await params

  return handleProxy(request, 'GET', path)
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  const { path } = await params

  return handleProxy(request, 'POST', path)
}

export async function PUT(request: NextRequest, { params }: RouteContext) {
  const { path } = await params

  return handleProxy(request, 'PUT', path)
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const { path } = await params

  return handleProxy(request, 'PATCH', path)
}

export async function DELETE(request: NextRequest, { params }: RouteContext) {
  const { path } = await params

  return handleProxy(request, 'DELETE', path)
}

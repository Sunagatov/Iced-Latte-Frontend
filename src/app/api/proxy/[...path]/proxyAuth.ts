import type { NextRequest, NextResponse } from 'next/server'
import { COOKIE_NAMES } from '@/shared/auth/cookieNames'
import { isTokenExpired } from '@/shared/auth/token'
import { secureCookieSuffix } from '@/shared/config/runtime'
import {
  AUTH_COOKIE_OPTIONS,
  AUTH_TOKEN_RESPONSE_PATHS,
  getApiBaseUrl,
} from './proxyConstants'
import { fetchWithTimeout } from './proxyRequest'

export type TokenPair = {
  token: string
  refreshToken: string
}

type RefreshResult = { tokens: TokenPair } | { failure: Response }

const inFlightRefreshes = new Map<string, Promise<RefreshResult>>()
const recentRefreshes = new Map<
  string,
  { expiresAt: number; tokens: TokenPair; eviction: ReturnType<typeof setTimeout> }
>()
const RECENT_REFRESH_TTL_MS = 5000
const MAX_RECENT_REFRESHES = 512

function isTokenPair(data: unknown): data is TokenPair {
  if (typeof data !== 'object' || data === null) return false
  const d = data as Record<string, unknown>

  return (
    typeof d['token'] === 'string' &&
    typeof d['refreshToken'] === 'string'
  )
}

export function setAuthCookies(
  nextResponse: NextResponse,
  data: unknown,
  path: string,
): void {
  if (
    !AUTH_TOKEN_RESPONSE_PATHS.includes(path) ||
    !isTokenPair(data)
  ) {
    return
  }

  nextResponse.headers.append(
    'Set-Cookie',
    `token=; Path=/; HttpOnly; Max-Age=0; SameSite=Lax${secureCookieSuffix()}`,
  )
  nextResponse.headers.append(
    'Set-Cookie',
    `refreshToken=; Path=/; HttpOnly; Max-Age=0; SameSite=Lax${secureCookieSuffix()}`,
  )

  nextResponse.cookies.set(COOKIE_NAMES.access, data.token, AUTH_COOKIE_OPTIONS)
  nextResponse.cookies.set(
    COOKIE_NAMES.refresh,
    data.refreshToken,
    AUTH_COOKIE_OPTIONS,
  )
}

export function responseBodyForClient(data: unknown, path: string): unknown {
  if (
    AUTH_TOKEN_RESPONSE_PATHS.includes(path) &&
    isTokenPair(data)
  ) {
    return { authenticated: true }
  }

  return data
}

function unavailableRefresh(): RefreshResult {
  return { failure: Response.json({ error: 'API unavailable' }, { status: 503 }) }
}

async function refreshTokens(refreshToken: string): Promise<RefreshResult> {
  const apiBaseUrl = getApiBaseUrl()

  if (!apiBaseUrl) return unavailableRefresh()

  try {
    return await fetchWithTimeout(
      `${apiBaseUrl}/auth/refresh`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${refreshToken}`,
          'Content-Type': 'application/json',
        },
      },
      async (response) => {
        if (response.ok) {
          const data: unknown = await response.json()

          return isTokenPair(data) ? { tokens: data } : unavailableRefresh()
        }

        const headers = new Headers()

        for (const name of ['Content-Type', 'Retry-After']) {
          const value = response.headers.get(name)

          if (value) headers.set(name, value)
        }

        return {
          failure: new Response((await response.text()) || null, {
            status: response.status,
            headers,
          }),
        }
      },
    )
  } catch {
    return unavailableRefresh()
  }
}

function forgetRefresh(refreshToken: string): void {
  const entry = recentRefreshes.get(refreshToken)

  if (entry) clearTimeout(entry.eviction)
  recentRefreshes.delete(refreshToken)
}

function rememberRefresh(refreshToken: string, tokens: TokenPair): void {
  if (recentRefreshes.size >= MAX_RECENT_REFRESHES) {
    const oldest = recentRefreshes.keys().next().value

    if (oldest !== undefined) forgetRefresh(oldest)
  }

  const eviction = setTimeout(() => recentRefreshes.delete(refreshToken), RECENT_REFRESH_TTL_MS)

  eviction.unref?.()
  recentRefreshes.set(refreshToken, {
    expiresAt: Date.now() + RECENT_REFRESH_TTL_MS,
    tokens,
    eviction,
  })
}

export function rotateRefreshToken(refreshToken: string): Promise<RefreshResult> {
  const recentRefresh = recentRefreshes.get(refreshToken)

  if (recentRefresh) {
    if (recentRefresh.expiresAt > Date.now()) {
      return Promise.resolve({ tokens: recentRefresh.tokens })
    }

    forgetRefresh(refreshToken)
  }

  const existingRefresh = inFlightRefreshes.get(refreshToken)

  if (existingRefresh) {
    return existingRefresh
  }

  const refreshPromise = refreshTokens(refreshToken)
    .then((result) => {
      if ('tokens' in result) rememberRefresh(refreshToken, result.tokens)

      return result
    })
    .finally(() => {
      inFlightRefreshes.delete(refreshToken)
    })

  inFlightRefreshes.set(refreshToken, refreshPromise)

  return refreshPromise
}

export async function refreshAuthHeaderIfNeeded(
  request: NextRequest,
  safePath: string,
  headers: Record<string, string>,
): Promise<TokenPair | null> {
  if (safePath === 'auth/refresh' || headers['Authorization']) {
    return null
  }

  const refreshToken = request.cookies.get(COOKIE_NAMES.refresh)?.value

  if (!refreshToken || isTokenExpired(refreshToken)) {
    return null
  }

  const result = await rotateRefreshToken(refreshToken)

  if ('failure' in result) return null

  headers['Authorization'] = `Bearer ${result.tokens.token}`

  return result.tokens
}

export function setRefreshedAuthCookies(
  nextResponse: NextResponse,
  refreshedTokens: TokenPair | null,
): void {
  if (!refreshedTokens) return

  nextResponse.cookies.set(
    COOKIE_NAMES.access,
    refreshedTokens.token,
    AUTH_COOKIE_OPTIONS,
  )
  nextResponse.cookies.set(
    COOKIE_NAMES.refresh,
    refreshedTokens.refreshToken,
    AUTH_COOKIE_OPTIONS,
  )
}

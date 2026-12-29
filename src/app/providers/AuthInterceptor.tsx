'use client'

import {
  CanceledError,
  type AxiosError,
  type InternalAxiosRequestConfig,
} from 'axios'
import { useRouter } from 'next/navigation'
import { useEffect, type ReactNode } from 'react'
import {
  clearClientSession,
  refreshAuthenticatedSession,
} from '@/features/session/public'
import { useAuthStore } from '@/features/auth/public'
import { api } from '@/shared/api/client'
import { ROUTES } from '@/shared/config/routes'

interface CustomAxiosRequestConfig extends InternalAxiosRequestConfig {
  accountVersion?: number
  isAuthRetry?: boolean
  isRateLimitRetry?: boolean
  skipAuthRetry?: boolean
  skipRateLimitRetry?: boolean
}

interface AuthInterceptorProps {
  children: ReactNode
}

let pendingRefresh:
  | {
      accountVersion: number
      promise: ReturnType<typeof refreshAuthenticatedSession>
    }
  | undefined

function refreshOnce(accountVersion: number) {
  if (pendingRefresh && pendingRefresh.accountVersion === accountVersion) {
    return pendingRefresh.promise
  }

  const promise = refreshAuthenticatedSession({ skipAuthRetry: true }).finally(
    () => {
      if (pendingRefresh?.promise === promise) pendingRefresh = undefined
    },
  )

  pendingRefresh = { accountVersion, promise }

  return promise
}

function ensureCurrentRequest(request: CustomAxiosRequestConfig) {
  if (
    request.signal?.aborted ||
    request.accountVersion !== useAuthStore.getState().accountVersion
  ) {
    throw new CanceledError('Request cancelled or account changed')
  }
}

export function getRetryAfterDelayMs(retryAfter?: string): number {
  const parsedSeconds = retryAfter ? Number(retryAfter) : Number.NaN
  const parsedDate = retryAfter ? Date.parse(retryAfter) : Number.NaN
  const secondsUntilDate = Number.isFinite(parsedDate)
    ? Math.ceil((parsedDate - Date.now()) / 1000)
    : Number.NaN
  const retryAfterSeconds = Number.isFinite(parsedSeconds)
    ? parsedSeconds
    : secondsUntilDate
  const safeSeconds =
    Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
      ? retryAfterSeconds
      : 5

  return Math.min(safeSeconds, 60) * 1000
}

export function isRateLimitRetrySafeRequest(
  method?: string,
  headers?: Record<string, unknown>,
): boolean {
  const normalizedMethod = method?.toUpperCase() ?? 'GET'

  if (['GET', 'HEAD', 'OPTIONS'].includes(normalizedMethod)) {
    return true
  }

  const idempotencyKey =
    headers?.['Idempotency-Key'] ?? headers?.['idempotency-key']

  return typeof idempotencyKey === 'string' && idempotencyKey.length > 0
}

function normalizeRequestPath(url?: string): string {
  if (!url) return ''

  try {
    const path = /^[a-z][a-z\d+\-.]*:\/\//i.test(url)
      ? new URL(url).pathname
      : url.split(/[?#]/)[0]

    return path
      .replace(/^\/api\/proxy(?=\/)/, '')
      .replace(/^\/api\/v1(?=\/)/, '')
  } catch {
    return ''
  }
}

export function isAuthRefreshExcludedRequest(url?: string): boolean {
  return normalizeRequestPath(url).startsWith('/auth/')
}

export function isBootstrapRefreshEligibleRequest(url?: string): boolean {
  const path = normalizeRequestPath(url)

  return path === '/users' || path.startsWith('/users/')
}

async function retryAfterRateLimit(
  error: AxiosError,
  request: CustomAxiosRequestConfig,
) {
  if (
    request.isRateLimitRetry ||
    request.skipRateLimitRetry ||
    !isRateLimitRetrySafeRequest(request.method, request.headers)
  ) {
    throw error
  }

  request.isRateLimitRetry = true
  const delayMs = getRetryAfterDelayMs(error.response?.headers['retry-after'])

  await new Promise((resolve) => setTimeout(resolve, delayMs))
  ensureCurrentRequest(request)

  return api.request(request)
}

const AuthInterceptor = ({ children }: Readonly<AuthInterceptorProps>) => {
  const router = useRouter()

  useEffect(() => {
    const requestInterceptor = api.interceptors.request.use((config) => {
      const request: CustomAxiosRequestConfig = config

      if (request.isAuthRetry || request.isRateLimitRetry) {
        ensureCurrentRequest(request)
      } else {
        request.accountVersion = useAuthStore.getState().accountVersion
      }

      return request
    })

    const responseInterceptor = api.interceptors.response.use(
      (response) => response,
      async (error: AxiosError) => {
        const originalRequest: CustomAxiosRequestConfig | undefined =
          error.config
        const status = error.response?.status

        if (
          !originalRequest ||
          (status !== 401 && status !== 429) ||
          isAuthRefreshExcludedRequest(originalRequest.url)
        )
          throw error

        ensureCurrentRequest(originalRequest)
        if (status === 429) return retryAfterRateLimit(error, originalRequest)

        const {
          status: authStatus,
          accountVersion,
          sessionVersion,
        } = useAuthStore.getState()
        const shouldRetry =
          !originalRequest.isAuthRetry &&
          !originalRequest.skipAuthRetry &&
          (authStatus === 'authenticated' ||
            (authStatus === 'loading' &&
              isBootstrapRefreshEligibleRequest(originalRequest.url)))

        if (!shouldRetry) throw error

        originalRequest.isAuthRetry = true
        try {
          await refreshOnce(accountVersion)
        } catch (refreshError: unknown) {
          const status = (refreshError as AxiosError | null)?.response?.status

          if (
            (status === 401 || status === 403) &&
            useAuthStore.getState().sessionVersion === sessionVersion
          ) {
            await clearClientSession()
            router.push(ROUTES.signin)
          }
          throw refreshError
        }

        // Bootstrap establishes the initial account. Ordinary retries must keep their owner.
        if (authStatus === 'loading') {
          originalRequest.accountVersion =
            useAuthStore.getState().accountVersion
        }
        ensureCurrentRequest(originalRequest)

        return api.request(originalRequest)
      },
    )

    return () => {
      api.interceptors.request.eject(requestInterceptor)
      api.interceptors.response.eject(responseInterceptor)
    }
  }, [router])

  return <>{children}</>
}

export default AuthInterceptor

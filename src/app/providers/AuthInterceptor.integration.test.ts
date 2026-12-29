import { cleanup, render } from '@testing-library/react'
import { createElement } from 'react'
import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import AuthInterceptor from '@/app/providers/AuthInterceptor'
import {
  clearClientSession,
  refreshAuthenticatedSession,
} from '@/features/session/public'
import { api } from '@/shared/api/client'

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}))
jest.mock('@/features/session/public', () => ({
  refreshAuthenticatedSession: jest.fn().mockResolvedValue({ id: 'user-1' }),
  clearClientSession: jest.fn(),
}))
let mockVersion = 0

jest.mock('@/features/auth/public', () => ({
  useAuthStore: {
    getState: () => ({
      status: 'authenticated',
      accountVersion: mockVersion,
      sessionVersion: mockVersion,
    }),
  },
}))

afterEach(() => {
  cleanup()
  jest.clearAllMocks()
  jest.useRealTimers()
})

function rejected(config: InternalAxiosRequestConfig, status: number) {
  return new AxiosError(
    'Retry required',
    'ERR_BAD_REQUEST',
    config,
    {},
    {
      data: {},
      status,
      statusText: 'Retry required',
      headers: { 'retry-after': '0.001' },
      config,
    },
  )
}

it.each([401, 429])(
  'retries HTTP %s through the real client without duplicating the proxy path',
  async (status) => {
    render(createElement(AuthInterceptor, null, null))
    const urls: string[] = []

    await api.get('/users', {
      cache: false,
      adapter: async (config) => {
        urls.push(config.url!)
        if (urls.length === 1) {
          throw rejected(config, status)
        }

        return { data: {}, status: 200, statusText: 'OK', headers: {}, config }
      },
    })

    expect(urls).toEqual(['/api/proxy/users', '/api/proxy/users'])
  },
)

it('cancels an idempotent write if the account changes during Retry-After', async () => {
  jest.useFakeTimers()
  render(createElement(AuthInterceptor, null, null))
  const adapter = jest.fn(async (config: InternalAxiosRequestConfig) => {
    throw rejected(config, 429)
  })
  const result = api.post(
    '/cart',
    {},
    {
      cache: false,
      headers: { 'Idempotency-Key': 'test' },
      adapter,
    },
  )
  const assertion = expect(result).rejects.toMatchObject({
    code: 'ERR_CANCELED',
  })

  await jest.advanceTimersByTimeAsync(0)
  expect(adapter).toHaveBeenCalledTimes(1)
  mockVersion++
  await jest.advanceTimersByTimeAsync(10)
  await assertion
  expect(adapter).toHaveBeenCalledTimes(1)
})

it('ignores a late unauthorized response from a previous account', async () => {
  render(createElement(AuthInterceptor, null, null))
  const request = api.get('/users', {
    cache: false,
    adapter: async (config) => {
      mockVersion++
      throw rejected(config, 401)
    },
  })

  await expect(request).rejects.toMatchObject({ code: 'ERR_CANCELED' })
  expect(refreshAuthenticatedSession).not.toHaveBeenCalled()
})

it('does not clear a replacement session when a pending refresh fails', async () => {
  render(createElement(AuthInterceptor, null, null))
  const failure = { response: { status: 401 } }

  jest.mocked(refreshAuthenticatedSession).mockImplementationOnce(async () => {
    mockVersion++
    throw failure
  })

  await expect(
    api.get('/users', {
      cache: false,
      adapter: async (config) => {
        throw rejected(config, 401)
      },
    }),
  ).rejects.toBe(failure)
  expect(clearClientSession).not.toHaveBeenCalled()
})

it('shares one refresh across simultaneous unauthorized requests for the same account', async () => {
  render(createElement(AuthInterceptor, null, null))
  const send = () => {
    let retried = false

    return api.get('/users', {
      cache: false,
      adapter: async (config) => {
        if (!retried) {
          retried = true
          throw rejected(config, 401)
        }

        return { data: {}, status: 200, statusText: 'OK', headers: {}, config }
      },
    })
  }

  await Promise.all([send(), send()])
  expect(refreshAuthenticatedSession).toHaveBeenCalledTimes(1)
})

const setMock = jest.fn()
const getMock = jest.fn()

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    set: setMock,
    get: getMock,
  })),
}))

jest.mock('next/navigation', () => ({ redirect: jest.fn() }))

import { redirect } from 'next/navigation'
import * as cookieActions from '@/shared/auth/cookies'
import { requireRecoverableSession } from '@/shared/auth/guards'

describe('auth cookie boundary', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    getMock.mockReset()
  })

  it('exposes only the clear action to clients', () => {
    expect(Object.keys(cookieActions)).toEqual(['clearAuthCookies'])
  })

  it.each(['token', 'refreshToken'])('accepts a session with only a usable %s', async (name) => {
    const payload = btoa(JSON.stringify({ exp: Date.now() / 1000 + 600 }))

    getMock.mockImplementation(key => key === name ? { value: `test.${payload}.test` } : undefined)
    await requireRecoverableSession('/orders')
    expect(redirect).not.toHaveBeenCalled()
  })

  it('redirects users without a usable session to sign in', async () => {
    await requireRecoverableSession('/orders')
    expect(redirect).toHaveBeenCalledWith('/signin?next=%2Forders')
  })

  it('still clears auth cookies immediately', async () => {
    await cookieActions.clearAuthCookies()

    expect(setMock).toHaveBeenNthCalledWith(
      1,
      'token',
      '',
      expect.objectContaining({ maxAge: 0 }),
    )
    expect(setMock).toHaveBeenNthCalledWith(
      2,
      'refreshToken',
      '',
      expect.objectContaining({ maxAge: 0 }),
    )
  })
})

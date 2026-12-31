'use server'
import { cookies } from 'next/headers'
import { isHttpsFrontend } from '@/shared/config/runtime'
import { COOKIE_NAMES } from '@/shared/auth/cookieNames'

const AUTH_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24

const TOKEN_COOKIE_OPTIONS = {
  path: '/',
  httpOnly: true,
  secure: isHttpsFrontend(),
  sameSite: 'lax' as const,
  maxAge: AUTH_COOKIE_MAX_AGE_SECONDS,
}

// Exports in this module are callable actions. Keep cookie reads in server guards.
export async function clearAuthCookies() {
  const cookieStore = await cookies()

  cookieStore.set(COOKIE_NAMES.access, '', { ...TOKEN_COOKIE_OPTIONS, maxAge: 0 })
  cookieStore.set(COOKIE_NAMES.refresh, '', { ...TOKEN_COOKIE_OPTIONS, maxAge: 0 })
}

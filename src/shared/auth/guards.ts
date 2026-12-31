import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { COOKIE_NAMES } from '@/shared/auth/cookieNames'
import { hasRecoverableSession } from '@/shared/auth/token'

async function hasRecoverableServerSession(): Promise<boolean> {
  const store = await cookies()

  return hasRecoverableSession(
    store.get(COOKIE_NAMES.access)?.value,
    store.get(COOKIE_NAMES.refresh)?.value,
  )
}

export async function requireRecoverableSession(nextPath: string): Promise<void> {
  if (!(await hasRecoverableServerSession())) {
    redirect(`/signin?next=${encodeURIComponent(nextPath)}`)
  }
}

export async function redirectIfAuthenticated(destination = '/'): Promise<void> {
  if (await hasRecoverableServerSession()) {
    redirect(destination)
  }
}

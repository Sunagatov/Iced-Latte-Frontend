import { GOOGLE_ANALYTICS_MEASUREMENT_ID as id } from '@/shared/config/analytics'
import { ROUTES } from '@/shared/config/routes'

export const analyticsChoiceKey = 'iced-latte.analytics'
export type AnalyticsChoice = 'allow' | 'decline'

declare global {
  interface Window {
    dataLayer?: IArguments[]
    gtag?: (...args: unknown[]) => void
    [key: `ga-disable-${string}`]: boolean | undefined
  }
}

let storageUnavailable = false

export function saveAnalyticsChoice(choice: AnalyticsChoice): AnalyticsChoice {
  try {
    window.localStorage.setItem(analyticsChoiceKey, choice)
    storageUnavailable = false

    return choice
  } catch {
    // A failed withdrawal must take effect even if storage still reads "allow".
    storageUnavailable = true

    return 'decline'
  }
}

export function readAnalyticsChoice(): AnalyticsChoice | null {
  if (storageUnavailable) return 'decline'

  try {
    const choice = window.localStorage.getItem(analyticsChoiceKey)

    return choice === 'allow' || choice === 'decline' ? choice : null
  } catch {
    // Browsers can block storage entirely. Keep analytics off in that case.
    return 'decline'
  }
}

export function isPrivateRoute(path: string) {
  return (
    path.startsWith('/auth/') ||
    path === ROUTES.resetpass ||
    path === ROUTES.confirmRegistration
  )
}

export function canTrackAnalytics(): boolean {
  return Boolean(id) && typeof window !== 'undefined' &&
    readAnalyticsChoice() === 'allow' && !isPrivateRoute(location.pathname)
}

// Product and receipt effects may run before the footer mounts or the script loads.
export function getAnalyticsTag() {
  if (!id || typeof window === 'undefined') return

  const disabled = !canTrackAnalytics()

  window[`ga-disable-${id}`] = disabled
  if (disabled) return

  if (!window.gtag) {
    window.dataLayer ??= []
    window.gtag = function() {
      // eslint-disable-next-line prefer-rest-params -- gtag.js needs an arguments object, not an array.
      window.dataLayer?.push(arguments)
    }
    window.gtag('js', new Date())
    window.gtag('config', id, {
      page_location: location.origin + location.pathname,
      page_referrer: document.referrer.split(/[?#]/)[0],
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    })
  }

  return window.gtag
}

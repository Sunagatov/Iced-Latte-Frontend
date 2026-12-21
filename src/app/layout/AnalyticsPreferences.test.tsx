import { act, fireEvent, render, screen } from '@testing-library/react'
import { trackGoogleAnalyticsEvent } from '@/shared/analytics/googleAnalytics'
import {
  analyticsChoiceKey,
  saveAnalyticsChoice,
} from '@/shared/analytics/googleTag'
import AnalyticsPreferences from './AnalyticsPreferences'

jest.mock('@/shared/config/analytics', () => ({
  GOOGLE_ANALYTICS_MEASUREMENT_ID: 'G-TEST123',
}))
jest.mock('next/navigation', () => ({ usePathname: () => location.pathname }))
jest.mock(
  'next/script',
  () =>
    function MockScript({ src }: { src: string }) {
      return <span data-testid="script">{src}</span>
    },
)

const browser = window

afterEach(() => {
  jest.restoreAllMocks()
  saveAnalyticsChoice('decline')
  localStorage.clear()
  delete browser.gtag
  delete browser.dataLayer
  delete browser['ga-disable-G-TEST123']
  history.replaceState(null, '', '/')
})

it('requires opt-in, lets visitors withdraw, and keeps a previously loaded tag disabled', () => {
  render(<AnalyticsPreferences />)
  trackGoogleAnalyticsEvent('view_item')
  expect(browser.dataLayer).toBeUndefined()
  expect(screen.queryByTestId('script')).toBeNull()
  fireEvent.click(screen.getByText('Decline'))
  expect(screen.queryByTestId('script')).toBeNull()
  fireEvent.click(screen.getByText('Analytics settings'))
  fireEvent.click(screen.getByText('Allow'))
  expect(screen.getByTestId('script')).toHaveTextContent('gtag/js?id=G-TEST123')
  expect(browser['ga-disable-G-TEST123']).toBe(false)
  fireEvent.click(screen.getByText('Analytics settings'))
  fireEvent.click(screen.getByText('Decline'))
  expect(browser['ga-disable-G-TEST123']).toBe(true)
  expect(screen.queryByTestId('script')).toBeNull()
  const count = browser.dataLayer?.length ?? 0

  trackGoogleAnalyticsEvent('purchase')
  expect(browser.dataLayer).toHaveLength(count)
})

it('queues the first event once for a returning visitor and excludes URL parameters', () => {
  localStorage.setItem(analyticsChoiceKey, 'allow')
  history.replaceState(null, '', '/product/coffee?token=private#secret')
  trackGoogleAnalyticsEvent('view_item', { currency: 'USD' })
  render(<AnalyticsPreferences />)
  const commands = browser.dataLayer?.map((command) => Array.from(command))

  expect(commands).toEqual([
    ['js', expect.any(Date)],
    [
      'config',
      'G-TEST123',
      expect.objectContaining({
        page_location: location.origin + '/product/coffee',
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
      }),
    ],
    ['event', 'view_item', { currency: 'USD' }],
  ])
  expect(JSON.stringify(commands)).not.toMatch(/private|secret/)
  expect(screen.queryByText('Allow')).toBeNull()
})

it.each([
  '/auth/google/callback#oauthCode=code',
  '/auth/github/callback',
  '/resetpass?token=secret',
  '/confirm_registration',
])('does not load on %s', (path) => {
  history.replaceState(null, '', path)
  localStorage.setItem(analyticsChoiceKey, 'allow')
  render(<AnalyticsPreferences />)
  trackGoogleAnalyticsEvent('login')
  expect(screen.queryByTestId('script')).toBeNull()
  expect(browser.dataLayer).toBeUndefined()
})

it('respects withdrawal from another tab', () => {
  localStorage.setItem(analyticsChoiceKey, 'allow')
  render(<AnalyticsPreferences />)
  localStorage.removeItem(analyticsChoiceKey)
  act(() => {
    window.dispatchEvent(
      new StorageEvent('storage', { key: analyticsChoiceKey }),
    )
  })
  expect(browser['ga-disable-G-TEST123']).toBe(true)
  expect(screen.queryByTestId('script')).toBeNull()
})

it('keeps analytics off if storage is blocked', () => {
  jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  render(<AnalyticsPreferences />)
  expect(screen.queryByTestId('script')).toBeNull()
  expect(browser.dataLayer).toBeUndefined()
})

it('stops an active tag even if saving the withdrawal fails', () => {
  localStorage.setItem(analyticsChoiceKey, 'allow')
  render(<AnalyticsPreferences />)
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('read only')
  })
  fireEvent.click(screen.getByText('Analytics settings'))
  fireEvent.click(screen.getByText('Decline'))
  expect(browser['ga-disable-G-TEST123']).toBe(true)
  expect(screen.queryByTestId('script')).toBeNull()
})

'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import Script from 'next/script'
import { GOOGLE_ANALYTICS_MEASUREMENT_ID as id } from '@/shared/config/analytics'
import {
  analyticsChoiceKey,
  getAnalyticsTag,
  isPrivateRoute,
  readAnalyticsChoice,
  saveAnalyticsChoice,
  type AnalyticsChoice,
} from '@/shared/analytics/googleTag'

export default function AnalyticsPreferences() {
  const path = usePathname()
  const [choice, setChoice] = useState<AnalyticsChoice | null>()
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    function refresh() {
      setChoice(readAnalyticsChoice())
      getAnalyticsTag()
    }

    refresh()
    function onStorage(event: StorageEvent) {
      if (event.key === analyticsChoiceKey || event.key === null) refresh()
    }

    window.addEventListener('storage', onStorage)

    return () => window.removeEventListener('storage', onStorage)
  }, [path])

  function choose(next: AnalyticsChoice) {
    setChoice(saveAnalyticsChoice(next))
    getAnalyticsTag()
    setEditing(false)
  }

  if (!id || choice === undefined || isPrivateRoute(path)) return null

  return (
    <>
      {choice === 'allow' && (
        <Script src={`https://www.googletagmanager.com/gtag/js?id=${id}`} />
      )}
      <button
        type="button"
        className="text-sm text-white/80 underline underline-offset-4 hover:text-white"
        onClick={() => setEditing(true)}
      >
        Analytics settings
      </button>
      {(choice === null || editing) && (
        <section
          aria-label="Analytics cookies"
          className="fixed bottom-4 left-4 z-[60] max-w-[min(24rem,calc(100vw-2rem))] rounded-2xl border border-black/10 bg-white p-5 text-left text-sm text-gray-800 shadow-xl"
        >
          <h2 className="text-brand-solid text-base font-semibold">
            Analytics cookies
          </h2>
          <p className="my-3 leading-relaxed">
            May we use Google Analytics to understand which coffees you view and
            how you shop? You can change your choice in the footer.
          </p>
          <div className="flex gap-3">
            <button
              type="button"
              className="border-brand-solid text-brand-solid flex-1 rounded-full border px-4 py-2 font-medium"
              onClick={() => choose('decline')}
            >
              Decline
            </button>
            <button
              type="button"
              className="bg-brand-solid hover:bg-brand-solid-hover flex-1 rounded-full px-4 py-2 font-medium text-white"
              onClick={() => choose('allow')}
            >
              Allow
            </button>
          </div>
        </section>
      )}
    </>
  )
}

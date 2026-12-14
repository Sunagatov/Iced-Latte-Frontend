'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import { ROUTES } from '@/shared/config/routes'

type Props = {
  retryAt?: number
  retryProduct?: () => void
  onRetry?: () => void
  busy?: boolean
  more?: boolean
}

export default function ProductReadError({
  retryAt,
  retryProduct,
  onRetry,
  busy,
  more,
}: Readonly<Props>) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [elapsed, setElapsed] = useState<number>()
  const waiting = retryAt !== undefined && elapsed !== retryAt
  const retrying = pending || busy

  useEffect(() => {
    if (!retryAt) return
    let handle: ReturnType<typeof setTimeout>
    const check = () => {
      const remaining = retryAt - Date.now()

      if (remaining <= 0) setElapsed(retryAt)
      else handle = setTimeout(check, Math.min(remaining, 60_000))
    }

    handle = setTimeout(check, 0)

    return () => clearTimeout(handle)
  }, [retryAt])

  return (
    <div className="flex grow flex-col items-center justify-center gap-3 px-4 py-12 text-center">
      <h2 className="text-primary text-xl font-semibold">
        {more
          ? 'We couldn’t load more products'
          : onRetry
            ? 'We couldn’t load these products'
            : 'We couldn’t open this product'}
      </h2>
      <p className="text-secondary text-sm" role="status">
        {waiting
          ? 'The store is busy. You can try again when the button becomes available.'
          : 'Try again to reload the product information.'}
      </p>
      <button
        type="button"
        className="bg-brand-solid hover:bg-brand-solid-hover rounded-full px-6 py-2.5 text-sm font-medium text-white disabled:opacity-50"
        disabled={waiting || retrying}
        onClick={() =>
          onRetry
            ? onRetry()
            : startTransition(retryProduct ?? (() => router.refresh()))
        }
      >
        {retrying ? 'Retrying…' : 'Try again'}
      </button>
      {!onRetry && (
        <Link href={ROUTES.home} className="text-brand underline">
          Back to the store
        </Link>
      )}
    </div>
  )
}

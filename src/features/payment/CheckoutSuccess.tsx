'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useCartStore } from '@/features/cart/public'
import { useAuthStore } from '@/features/auth/store'
import { captureAccountScope, useAccountScopeKey } from '@/features/auth/accountScope'
import { fetchOrder } from '@/features/orders/ordersApi'
import { getCheckoutStatus } from '@/features/payment/public'
import {
  buildGoogleAnalyticsItem,
  trackGoogleAnalyticsEvent,
} from '@/shared/analytics/googleAnalytics'
import { canTrackAnalytics } from '@/shared/analytics/googleTag'
import { ROUTES } from '@/shared/config/routes'
import { receiptMessages, receiptStatus, type ConfirmationStatus } from './checkoutReceipt'

const MAX_RETRIES = 5
const POLL_INTERVAL_MS = 2000
const PAID_ORDER_STATUSES = new Set(['PAID', 'SHIPPED', 'DELIVERED'])

export function CheckoutSuccess({ orderId }: Readonly<{ orderId: string }>) {
  const accountKey = useAccountScopeKey()
  const signedOut = useAuthStore((state) => state.status === 'anonymous')
  const confirmationKey = JSON.stringify([accountKey, orderId])
  const hydrateCart = useCartStore((state) => state.hydrate)
  const [view, setView] = useState<{ key: string; status: ConfirmationStatus }>({
    key: confirmationKey, status: 'loading',
  })
  const trackedReceipt = useRef<string | null>(null)

  useEffect(() => {
    const account = captureAccountScope()
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let retries = 0
    const current = () => !controller.signal.aborted && account.isCurrent()
    const show = (status: ConfirmationStatus) => {
      if (current()) setView({ key: confirmationKey, status })
    }

    show('loading')
    if (useAuthStore.getState().status !== 'authenticated') return

    async function poll() {
      try {
        const result = await getCheckoutStatus(orderId, controller.signal)

        if (!current()) return
        if (result.orderId !== orderId) throw new Error('Unexpected checkout receipt')
        const status = receiptStatus(result)

        if (status === 'pending' && result.orderStatus === 'PENDING_PAYMENT' && retries < MAX_RETRIES) {
          timer = setTimeout(() => {
            retries += 1
            void poll()
          }, POLL_INTERVAL_MS)

          return
        }

        show(status)
        if (status !== 'paid') return

        // The server decides which items remain. An old receipt must never
        // clear a live cart that may already contain a different purchase.
        void hydrateCart().catch(() => {})
        if (trackedReceipt.current === confirmationKey || !canTrackAnalytics()) return
        try {
          const order = await fetchOrder(orderId, controller.signal)

          if (!current() || order.id !== orderId || !PAID_ORDER_STATUSES.has(order.status)) return
          trackedReceipt.current = confirmationKey
          trackGoogleAnalyticsEvent('purchase', {
            currency: 'USD', transaction_id: order.id, value: order.itemsTotalPrice,
            items: order.items.map(item => buildGoogleAnalyticsItem({
              id: item.productId, name: item.productName,
              price: item.productPrice, quantity: item.productsQuantity,
            })),
          })
        } catch {
          // Missing analytics data does not negate confirmed payment.
        }
      } catch {
        show('error')
      }
    }

    void poll()

    return () => {
      controller.abort()
      if (timer) clearTimeout(timer)
    }
  }, [accountKey, confirmationKey, hydrateCart, orderId])

  const receipt = view.key === confirmationKey ? view.status : 'loading'
  const status = signedOut ? 'signedOut' : receipt

  if (status === 'loading') {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-gray-300 border-t-black" />
        <p className="text-lg">Confirming your payment…</p>
        <p className="text-sm text-gray-500">
          Test payment only — no real money is charged.
        </p>
      </div>
    )
  }

  if (status === 'paid') {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4">
        <div className="text-4xl">✅</div>
        <h1 className="text-2xl font-bold">Payment confirmed!</h1>
        <p className="text-gray-600">Your order has been placed successfully.</p>
        <p className="text-sm text-gray-400">
          This was a test payment — no real money was charged.
        </p>
        <Link
          href={ROUTES.orders}
          className="mt-4 rounded-lg bg-black px-6 py-3 text-white hover:bg-gray-800"
        >
          View your orders
        </Link>
      </div>
    )
  }

  const { title, detail } = receiptMessages[status]

  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 text-center">
      {status === 'pending' && <div className="text-4xl" aria-hidden="true">⏳</div>}
      {status === 'error' && <div className="text-4xl" aria-hidden="true">⚠️</div>}
      <h1 className="text-xl font-bold">{title}</h1>
      <p className="text-gray-600">{detail}</p>
      <Link
        href={signedOut ? `${ROUTES.signin}?next=${encodeURIComponent(ROUTES.orders)}` : ROUTES.orders}
        className="mt-4 rounded-lg bg-black px-6 py-3 text-white hover:bg-gray-800"
      >
        {signedOut ? 'Sign in to view your orders' : 'View your orders'}
      </Link>
    </div>
  )
}

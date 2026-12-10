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
import { ROUTES } from '@/shared/config/routes'

const MAX_RETRIES = 5
const POLL_INTERVAL_MS = 2000
const FAILED_ORDER_STATUSES = new Set(['PAYMENT_FAILED', 'PAYMENT_EXPIRED'])
const FAILED_PAYMENT_STATUSES = new Set([
  'FAILED', 'EXPIRED', 'REFUNDED', 'RECONCILIATION_FAILED',
])
const FULFILLED_ORDER_STATUSES = new Set(['SHIPPED', 'DELIVERED', 'DELIVERY', 'FINISHED'])
const PAID_ORDER_STATUSES = new Set(['PAID', 'SHIPPED', 'DELIVERED'])

type ConfirmationStatus = 'loading' | 'paid' | 'pending' | 'failed' | 'error'

export function CheckoutSuccess({ orderId }: Readonly<{ orderId: string }>) {
  const accountKey = useAccountScopeKey()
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
        if (FAILED_ORDER_STATUSES.has(result.orderStatus) ||
          (result.paymentStatus && FAILED_PAYMENT_STATUSES.has(result.paymentStatus))) {
          show('failed')

          return
        }
        if (result.orderStatus === 'PAID' ||
          (result.paymentStatus === 'PAID' && FULFILLED_ORDER_STATUSES.has(result.orderStatus))) {
          show('paid')
          // The server decides which items remain. An old receipt must never
          // clear a live cart that may already contain a different purchase.
          void hydrateCart().catch(() => {})
          if (trackedReceipt.current === confirmationKey) return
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

          return
        }
        if (result.orderStatus === 'PENDING_PAYMENT' && retries < MAX_RETRIES) {
          timer = setTimeout(() => {
            retries += 1
            void poll()
          }, POLL_INTERVAL_MS)

          return
        }
        show('pending')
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

  const status = view.key === confirmationKey ? view.status : 'loading'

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

  if (status === 'error') {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4">
        <div className="text-4xl">⚠️</div>
        <h1 className="text-xl font-bold">Something went wrong</h1>
        <p className="text-gray-600">
          We couldn&apos;t confirm your payment status. Please check your orders.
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

  if (status === 'failed') {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
        <h1 className="text-xl font-bold">Payment could not be completed</h1>
        <p className="mt-2 text-gray-600">
          The payment failed or expired. Please check your orders before trying
          again.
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

  // status === 'pending'
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4">
      <div className="text-4xl">⏳</div>
      <h1 className="text-xl font-bold">Payment not yet confirmed</h1>
      <p className="text-gray-600">
        Your payment is still being processed. Check back in a moment.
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

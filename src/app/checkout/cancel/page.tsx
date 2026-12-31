import Link from 'next/link'
import { ROUTES } from '@/shared/config/routes'
import { requireRecoverableSession } from '@/shared/auth/guards'

export const dynamic = 'force-dynamic'

export default async function CheckoutCancelPage() {
  await requireRecoverableSession(ROUTES.orders)

  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4">
      <div className="text-4xl">🛒</div>
      <h1 className="text-2xl font-bold">Checkout closed</h1>
      <p className="text-gray-600">
        Check your order status before trying again.
      </p>
      <p className="text-sm text-gray-400">
        This is a test payment flow — no real money is ever charged.
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-4">
        <Link
          href={ROUTES.orders}
          className="rounded-lg bg-black px-6 py-3 text-white hover:bg-gray-800"
        >
          View your orders
        </Link>
        <Link
          href={ROUTES.checkout}
          className="rounded-lg border border-gray-300 px-6 py-3 hover:bg-gray-50"
        >
          Try again
        </Link>
        <Link
          href={ROUTES.cart}
          className="rounded-lg border border-gray-300 px-6 py-3 hover:bg-gray-50"
        >
          Back to cart
        </Link>
      </div>
    </div>
  )
}

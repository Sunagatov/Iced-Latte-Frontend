import type { Metadata } from 'next'
import CartPage from '@/features/cart/routes/CartPage'

export const metadata: Metadata = {
  title: 'Cart',
  description: 'Review the items in your Iced Latte cart.',
}

export default function CartRoute() {
  // Keep the footer below the fold across loading, empty, failed and full carts.
  return (
    <div className="min-h-[calc(100svh-3.5rem)]">
      <CartPage />
    </div>
  )
}

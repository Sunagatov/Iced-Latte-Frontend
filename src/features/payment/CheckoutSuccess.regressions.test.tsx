import { act, render, screen, waitFor } from '@testing-library/react'
import { CheckoutSuccess } from './CheckoutSuccess'
import { useAuthStore } from '@/features/auth/store'
import { useCartStore } from '@/features/cart/public'
import { fetchOrder } from '@/features/orders/ordersApi'
import { getCheckoutStatus } from './paymentApi'
import { trackGoogleAnalyticsEvent } from '@/shared/analytics/googleAnalytics'

jest.mock('./paymentApi')
jest.mock('@/features/orders/ordersApi')
jest.mock('@/shared/analytics/googleAnalytics', () => ({
  ...jest.requireActual('@/shared/analytics/googleAnalytics'),
  trackGoogleAnalyticsEvent: jest.fn(),
}))

const originalHydrate = useCartStore.getState().hydrate
const hydrate = jest.fn().mockResolvedValue(undefined)

beforeEach(() => {
  jest.clearAllMocks()
  useAuthStore.getState().setAuthenticated({ id: 'owner-a', email: 'a@example.invalid' } as never)
  useCartStore.setState({ hydrate, count: 2, status: 'ready', totalPrice: 14,
    itemsIds: [{ productId: 'new-coffee', productQuantity: 2 }],
    tempItems: [{ id: 'new-item', productInfo: { id: 'new-coffee', name: 'Added later', price: 7 }, productQuantity: 2 }],
  })
  jest.mocked(getCheckoutStatus).mockResolvedValue({ orderId: 'paid-order', orderStatus: 'PAID', paymentStatus: 'PAID' })
  jest.mocked(fetchOrder).mockResolvedValue({ id: 'paid-order', status: 'PAID', createdAt: '', itemsQuantity: 1, itemsTotalPrice: 3,
    items: [{ id: 'old-item', productId: 'purchased-coffee', productName: 'Purchased earlier', productPrice: 3, productsQuantity: 1 }],
  })
})

afterEach(() => { useCartStore.setState({ hydrate: originalHydrate }) })

test('a paid receipt refreshes authoritative cart data without clearing items added later', async () => {
  render(<CheckoutSuccess orderId="paid-order" />)
  await screen.findByText('Payment confirmed!')
  expect(useCartStore.getState().count).toBe(2)
  await waitFor(() => expect(hydrate).toHaveBeenCalledTimes(1))
})

test('purchase analytics describe the immutable order instead of the current cart', async () => {
  render(<CheckoutSuccess orderId="paid-order" />)
  await waitFor(() => expect(trackGoogleAnalyticsEvent).toHaveBeenCalledWith('purchase', {
    currency: 'USD', transaction_id: 'paid-order', value: 3,
    items: [{ item_id: 'purchased-coffee', item_name: 'Purchased earlier', price: 3, quantity: 1 }],
  }))
  expect(screen.getByText(/no real money was charged/i)).toBeInTheDocument()
})

test('an old payment poll cannot confirm a different order after navigation', async () => {
  let complete!: (value: Awaited<ReturnType<typeof getCheckoutStatus>>) => void

  jest.mocked(getCheckoutStatus).mockReturnValueOnce(new Promise(resolve => { complete = resolve }))
    .mockResolvedValue({ orderId: 'new-order', orderStatus: 'PAYMENT_FAILED', paymentStatus: 'FAILED' })
  const { rerender } = render(<CheckoutSuccess orderId="paid-order" />)

  rerender(<CheckoutSuccess orderId="new-order" />)
  await screen.findByText('Payment could not be completed')
  await act(async () => { complete({ orderId: 'paid-order', orderStatus: 'PAID', paymentStatus: 'PAID' }) })
  expect(screen.queryByText('Payment confirmed!')).not.toBeInTheDocument()
  expect(trackGoogleAnalyticsEvent).not.toHaveBeenCalled()
  expect(hydrate).not.toHaveBeenCalled()
})

test('a paid shipment is still confirmed using its paid order snapshot', async () => {
  jest.mocked(getCheckoutStatus).mockResolvedValue({ orderId: 'paid-order', orderStatus: 'SHIPPED', paymentStatus: 'PAID' })
  render(<CheckoutSuccess orderId="paid-order" />)
  await screen.findByText('Payment confirmed!')
})

test.each([
  ['PAID', 'RECONCILIATION_FAILED', 'Payment needs review'],
  ['PAID', 'AWAITING_ASYNC_CONFIRMATION', 'Payment needs review'],
  ['PENDING_PAYMENT', 'RECONCILIATION_FAILED', 'Payment needs review'],
  ['CANCELLED', 'PAID', 'Order cancelled'],
  ['REFUND_REQUESTED', 'PAID', 'Refund requested'],
  ['REFUNDED', 'REFUNDED', 'Payment refunded'],
  ['PAID', 'REFUNDED', 'Payment refunded'],
] as const)('receipt for %s and %s shows %s without purchase effects', async (orderStatus, paymentStatus, heading) => {
  jest.mocked(getCheckoutStatus).mockResolvedValue({ orderId: 'paid-order', orderStatus, paymentStatus })
  render(<CheckoutSuccess orderId="paid-order" />)
  await screen.findByRole('heading', { name: heading })
  expect(screen.getByRole('link', { name: 'View your orders' })).toHaveAttribute('href', '/orders')
  expect(screen.queryByText(/payment failed or expired|still being processed/i)).not.toBeInTheDocument()
  expect(getCheckoutStatus).toHaveBeenCalledTimes(1)
  expect(fetchOrder).not.toHaveBeenCalled()
  expect(hydrate).not.toHaveBeenCalled()
  expect(trackGoogleAnalyticsEvent).not.toHaveBeenCalled()
})

test('a late paid response from the previous account cannot refresh the new account cart', async () => {
  let complete!: (value: Awaited<ReturnType<typeof getCheckoutStatus>>) => void

  jest.mocked(getCheckoutStatus).mockReturnValueOnce(new Promise(resolve => { complete = resolve }))
    .mockResolvedValue({ orderId: 'paid-order', orderStatus: 'PAYMENT_FAILED', paymentStatus: 'FAILED' })
  render(<CheckoutSuccess orderId="paid-order" />)
  act(() => useAuthStore.getState().setAuthenticated({ id: 'owner-b', email: 'b@example.invalid' } as never))
  await screen.findByText('Payment could not be completed')
  await act(async () => { complete({ orderId: 'paid-order', orderStatus: 'PAID', paymentStatus: 'PAID' }) })
  expect(hydrate).not.toHaveBeenCalled()
  expect(trackGoogleAnalyticsEvent).not.toHaveBeenCalled()
  expect(useCartStore.getState().count).toBe(2)
})

test('missing order analytics data does not negate confirmed payment or fall back to cart data', async () => {
  jest.mocked(fetchOrder).mockRejectedValue(new Error('order details unavailable'))
  render(<CheckoutSuccess orderId="paid-order" />)
  await screen.findByText('Payment confirmed!')
  expect(trackGoogleAnalyticsEvent).not.toHaveBeenCalled()
  expect(useCartStore.getState().count).toBe(2)
})

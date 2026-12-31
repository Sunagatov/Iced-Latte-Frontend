import type { CheckoutStatus } from './paymentApi'

const fulfilledOrders = new Set(['SHIPPED', 'DELIVERED', 'DELIVERY', 'FINISHED'])

export function receiptStatus({ orderStatus, paymentStatus }: CheckoutStatus) {
  if (paymentStatus === 'RECONCILIATION_FAILED') return 'review'
  if (orderStatus === 'REFUNDED' || paymentStatus === 'REFUNDED') return 'refunded'
  if (orderStatus === 'REFUND_REQUESTED') return 'refundRequested'
  if (orderStatus === 'CANCELLED') return 'cancelled'

  const failedOrder = orderStatus === 'PAYMENT_FAILED' || orderStatus === 'PAYMENT_EXPIRED'
  const failedPayment = paymentStatus === 'FAILED' || paymentStatus === 'EXPIRED'

  // Order and payment can be read on opposite sides of a webhook commit.
  if (orderStatus === 'PAID') {
    return !paymentStatus || paymentStatus === 'PAID' ? 'paid' : 'review'
  }
  if (fulfilledOrders.has(orderStatus)) return paymentStatus === 'PAID' ? 'paid' : 'review'
  if (failedOrder && paymentStatus === 'PAID') return 'review'
  if (failedOrder || failedPayment) return 'failed'

  return 'pending'
}

export type ConfirmationStatus = ReturnType<typeof receiptStatus> | 'loading' | 'error'

export const receiptMessages = {
  signedOut: {
    title: 'Sign in to check your payment',
    detail: 'Check your order status before trying again.',
  },
  error: {
    title: 'Something went wrong',
    detail: 'We couldn\'t confirm your payment status. Please check your orders.',
  },
  review: {
    title: 'Payment needs review',
    detail: 'We could not verify the payment against your order. Check your orders before making another payment.',
  },
  refunded: {
    title: 'Payment refunded',
    detail: 'You can find the original order in your order history.',
  },
  refundRequested: {
    title: 'Refund requested',
    detail: 'Check your order history for updates on your refund.',
  },
  cancelled: {
    title: 'Order cancelled',
    detail: 'Check your order history for payment or refund updates.',
  },
  failed: {
    title: 'Payment could not be completed',
    detail: 'The payment failed or expired. Please check your orders before trying again.',
  },
  pending: {
    title: 'Payment not yet confirmed',
    detail: 'Your payment is still being processed. Check back in a moment.',
  },
} satisfies Record<Exclude<ConfirmationStatus, 'loading' | 'paid'> | 'signedOut', { title: string; detail: string }>

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { toast } from 'react-toastify'
import OrderCard from '@/features/orders/components/OrderCard'
import * as ordersApi from '@/features/orders/ordersApi'
import { type CartSliceStore, useCartStore } from '@/features/cart/public'
import type {
  OrderDetailDto,
  OrderSummaryDto,
} from '@/features/orders/orderTypes'

const push = jest.fn()

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}))

jest.mock('@/features/orders/ordersApi')
jest.mock('react-toastify', () => ({ toast: { info: jest.fn(), warning: jest.fn() } }))

const mockedOrdersApi = jest.mocked(ordersApi)
const originalHydrate = useCartStore.getState().hydrate

const order: OrderSummaryDto = {
  id: 'order-123456',
  status: 'PAID',
  createdAt: '2026-05-01T12:00:00Z',
  itemsQuantity: 1,
  itemsTotalPrice: 12,
  firstItemName: 'Coffee',
  itemCount: 1,
}

const detail: OrderDetailDto = {
  ...order,
  items: [
    {
      id: 'item-1',
      productId: 'product-1',
      productName: 'Coffee',
      productPrice: 12,
      productsQuantity: 1,
    },
  ],
  canCancel: false,
  canRefund: false,
}

describe('OrderCard', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.spyOn(window, 'alert').mockImplementation(() => {})
    useCartStore.getState().resetCart()
  })

  afterEach(() => {
    cleanup()
    useCartStore.setState({
      hydrate: originalHydrate,
    } as Partial<CartSliceStore>)
    jest.restoreAllMocks()
  })

  async function buyAgain(addedItems: number) {
    const hydrate = jest.fn().mockResolvedValue(undefined)

    useCartStore.setState({ hydrate })
    mockedOrdersApi.fetchOrder.mockResolvedValue(detail)
    mockedOrdersApi.reorderOrder.mockResolvedValue({
      addedItems,
      unavailableItems: [{ productName: 'Coffee', reason: 'Unavailable' }],
    })

    render(<OrderCard order={order} />)
    fireEvent.click(screen.getByRole('button', { name: /order #order-12/i }))
    const button = await screen.findByRole('button', { name: /buy again/i })

    await act(async () => { fireEvent.click(button) })

    return hydrate
  }

  it('keeps the order visible when nothing was added', async () => {
    const hydrate = await buyAgain(0)

    expect(await screen.findByRole('alert')).toHaveTextContent(/no items were added/i)
    expect(hydrate).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
  })

  it('reports partial additions across navigation to the cart', async () => {
    const hydrate = await buyAgain(1)

    await waitFor(() => expect(push).toHaveBeenCalledWith('/cart'))
    expect(hydrate).toHaveBeenCalledTimes(1)
    expect(toast.info).toHaveBeenCalledWith(expect.stringMatching(/1 item added.*1 unavailable/i))
  })

  it('warns when hydration stores an error without rejecting the promise', async () => {
    useCartStore.setState({
      hydrate: async () => {
        useCartStore.setState({ status: 'error', lastError: 'Offline' })
      },
    })
    mockedOrdersApi.fetchOrder.mockResolvedValue(detail)
    mockedOrdersApi.reorderOrder.mockResolvedValue({ addedItems: 1, unavailableItems: [] })
    render(<OrderCard order={order} />)
    fireEvent.click(screen.getByRole('button', { name: /order #order-12/i }))
    fireEvent.click(await screen.findByRole('button', { name: /buy again/i }))

    await waitFor(() => expect(push).toHaveBeenCalledWith('/cart'))
    expect(toast.warning).toHaveBeenCalledWith(expect.stringMatching(/added.*refresh/i))
    expect(mockedOrdersApi.reorderOrder).toHaveBeenCalledTimes(1)
  })

  it('hydrates the cart after a successful reorder before routing to cart', async () => {
    const hydrate = jest.fn().mockResolvedValue(undefined)

    useCartStore.setState({ hydrate } as Partial<CartSliceStore>)

    mockedOrdersApi.fetchOrder.mockResolvedValue(detail)
    mockedOrdersApi.reorderOrder.mockResolvedValue({
      addedItems: 1,
      unavailableItems: [],
    })

    render(<OrderCard order={order} />)

    fireEvent.click(screen.getByRole('button', { name: /order #order-12/i }))

    await screen.findByRole('button', { name: /buy again/i })

    fireEvent.click(screen.getByRole('button', { name: /buy again/i }))

    await waitFor(() => {
      expect(hydrate).toHaveBeenCalled()
    })
    expect(push).toHaveBeenCalledWith('/cart')
  })

  it('does not report reorder failure when only cart hydration fails', async () => {
    const hydrate = jest.fn().mockRejectedValue(new Error('hydrate failed'))

    useCartStore.setState({ hydrate } as Partial<CartSliceStore>)

    mockedOrdersApi.fetchOrder.mockResolvedValue(detail)
    mockedOrdersApi.reorderOrder.mockResolvedValue({
      addedItems: 1,
      unavailableItems: [],
    })

    render(<OrderCard order={order} />)

    fireEvent.click(screen.getByRole('button', { name: /order #order-12/i }))

    await screen.findByRole('button', { name: /buy again/i })

    fireEvent.click(screen.getByRole('button', { name: /buy again/i }))

    await waitFor(() => {
      expect(push).toHaveBeenCalledWith('/cart')
    })

    expect(screen.queryByText('Could not re-order.')).not.toBeInTheDocument()
  })

  it('labels the optional refund reason and enforces the API limit', async () => {
    mockedOrdersApi.fetchOrder.mockResolvedValue({ ...detail, canRefund: true })
    render(<OrderCard order={order} />)
    fireEvent.click(screen.getByRole('button', { name: /order #order-12/i }))
    fireEvent.click(await screen.findByRole('button', { name: 'Request refund' }))
    const reason = screen.getByRole('textbox', { name: /reason for refund/i })

    expect(reason).toHaveAttribute('maxlength', '500')
    expect(mockedOrdersApi.refundOrder).not.toHaveBeenCalled()
  })

  it('refreshed order status must supersede previously expanded details', async () => {
    mockedOrdersApi.fetchOrder.mockResolvedValue(detail)
    const { rerender } = render(<OrderCard order={order} />)

    fireEvent.click(screen.getByRole('button', { name: /order #order-12/i }))
    await screen.findByRole('button', { name: /buy again/i })
    expect(screen.getByText('Paid')).toBeInTheDocument()
    rerender(<OrderCard order={{ ...order, status: 'SHIPPED' }} />)
    expect(screen.getByText('Shipped')).toBeInTheDocument()
    expect(screen.queryByText('Paid')).not.toBeInTheDocument()
  })

  it('exposes a detail-load failure and retries without collapsing the order', async () => {
    mockedOrdersApi.fetchOrder.mockRejectedValueOnce(new Error('temporary read failure'))
      .mockResolvedValueOnce(detail)
    render(<OrderCard order={order} />)
    const opener = screen.getByRole('button', { name: /order #order-12/i })

    fireEvent.click(opener)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load order details.')
    fireEvent.click(screen.getByRole('button', { name: 'Retry order details' }))
    await screen.findByRole('button', { name: /buy again/i })

    expect(opener).toHaveAttribute('aria-expanded', 'true')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(mockedOrdersApi.fetchOrder).toHaveBeenCalledTimes(2)
  })
})

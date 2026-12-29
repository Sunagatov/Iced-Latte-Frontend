import { act, renderHook } from '@testing-library/react'
import { useOrderCardController } from './useOrderCardController'
import { useAuthStore } from '@/features/auth/store'
import { useCartStore } from '@/features/cart/public'
import * as orders from './ordersApi'

const push = jest.fn()

jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
jest.mock('./ordersApi')

test('a late reorder from another account does not hydrate its cart or navigate', async () => {
  useAuthStore.getState().setAuthenticated({ id: 'a', email: 'a@example.invalid' } as never)
  const originalHydrate = useCartStore.getState().hydrate
  const hydrate = jest.fn().mockResolvedValue(undefined)

  useCartStore.setState({ hydrate })
  let complete!: (value: Awaited<ReturnType<typeof orders.reorderOrder>>) => void

  jest.mocked(orders.reorderOrder).mockReturnValueOnce(new Promise(resolve => { complete = resolve }))
  const { result, unmount } = renderHook(() => useOrderCardController({ order: {
    id: 'order-a', status: 'PAID', createdAt: '', itemsQuantity: 1, itemsTotalPrice: 3,
  } }))

  try {
    await act(async () => {
      const pending = result.current.handleReorder()

      useAuthStore.getState().setAuthenticated({ id: 'b', email: 'b@example.invalid' } as never)
      complete({ addedItems: 1, unavailableItems: [] })
      await pending
    })
    expect(hydrate).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
  } finally { unmount(); useCartStore.setState({ hydrate: originalHydrate }) }
})

test.each(['cancel', 'refund'] as const)('ignores a late %s result after the account changes', async (action) => {
  useAuthStore.getState().setAuthenticated({ id: 'owner-a', email: 'a@example.invalid' } as never)
  const changed = jest.fn()
  let complete!: (value: Awaited<ReturnType<typeof orders.cancelOrder>>) => void
  const pendingResult = new Promise<Awaited<ReturnType<typeof orders.cancelOrder>>>(resolve => { complete = resolve })

  if (action === 'cancel') jest.mocked(orders.cancelOrder).mockReturnValueOnce(pendingResult)
  else jest.mocked(orders.refundOrder).mockReturnValueOnce(pendingResult)
  const order = { id: 'order-a', status: 'PAID', createdAt: '', itemsQuantity: 1, itemsTotalPrice: 3 } as const
  const { result } = renderHook(() => useOrderCardController({ order, onStatusChange: changed }))

  await act(async () => {
    const pending = action === 'cancel' ? result.current.handleCancel() : result.current.handleRefund()

    useAuthStore.getState().setAuthenticated({ id: 'owner-b', email: 'b@example.invalid' } as never)
    complete({ ...order, status: 'CANCELLED', items: [] })
    await pending
  })
  expect(changed).not.toHaveBeenCalled()
  expect(result.current.detail).toBeNull()
  expect(result.current.actionLoading).toBe(false)
})

test('does not navigate when an in-flight reorder completes after unmount', async () => {
  useAuthStore.getState().setAuthenticated({ id: 'owner-a', email: 'a@example.invalid' } as never)
  let complete!: (value: Awaited<ReturnType<typeof orders.reorderOrder>>) => void

  jest.mocked(orders.reorderOrder).mockReturnValueOnce(new Promise(resolve => { complete = resolve }))
  const { result, unmount } = renderHook(() => useOrderCardController({ order: {
    id: 'order-a', status: 'PAID', createdAt: '', itemsQuantity: 1, itemsTotalPrice: 3,
  } }))
  let pending!: Promise<void>

  act(() => { pending = result.current.handleReorder() })
  unmount()
  await act(async () => { complete({ addedItems: 1, unavailableItems: [] }); await pending })
  expect(push).not.toHaveBeenCalled()
})

test('two invocations before React renders send only one cart addition', async () => {
  const order = { id: 'order-a', status: 'PAID', createdAt: '', itemsQuantity: 1, itemsTotalPrice: 3 } as const
  const reorder = jest.mocked(orders.reorderOrder)

  reorder.mockClear().mockResolvedValue({ addedItems: 0, unavailableItems: [] })
  const { result } = renderHook(() => useOrderCardController({ order }))

  await act(async () => {
    await Promise.all([result.current.handleReorder(), result.current.handleReorder()])
  })
  expect(reorder).toHaveBeenCalledTimes(1)
})

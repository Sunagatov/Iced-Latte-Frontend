import type { GuestDraftOwner } from '@/features/session/guestDraftOwner'
import type { ICartItem, ICartPushItem } from '@/features/cart/cartTypes'
import type { AuthStatus } from '@/shared/auth/sessionStatus'
import { getUserMessage } from '@/shared/utils/errorMessages'
import {
  createItemsIdsFromCart,
  normalizeCartItemList,
} from '@/features/cart/utils/cartUtils'

type CartStatus = 'idle' | 'loading' | 'syncing' | 'ready' | 'error'

export type CartStoreState = {
  guestConflict: (GuestDraftOwner & {
    items: ICartPushItem[]
    message: string
    names?: Record<string, string>
  }) | null
  pendingMerge: (GuestDraftOwner & {
    key: string
    items: ICartPushItem[]
  }) | null
  count: number
  isSync: boolean
  itemsIds: ICartPushItem[]
  lastError: string | null
  pendingProductIds: Set<string>
  status: CartStatus
  tempItems: ICartItem[]
  totalPrice: number
}

type CartStoreMethods = {
  hydrate: (signal?: AbortSignal, authStatus?: AuthStatus) => Promise<void>
}

export type StoreSet = {
  (partial: Partial<CartStoreState>): void
  (fn: (state: CartStoreState) => Partial<CartStoreState>): void
}

export type StoreGet = () => CartStoreState & CartStoreMethods

export function getCartSnapshot(
  items: ICartItem[],
): Pick<CartStoreState, 'count' | 'itemsIds' | 'tempItems' | 'totalPrice'> {
  const normalizedItems = normalizeCartItemList(items)

  return {
    count: normalizedItems.reduce((sum, item) => sum + item.productQuantity, 0),
    itemsIds: createItemsIdsFromCart(normalizedItems),
    tempItems: normalizedItems,
    totalPrice: normalizedItems.reduce(
      (sum, item) => sum + item.productInfo.price * item.productQuantity,
      0,
    ),
  }
}

export function setCartItems(
  set: StoreSet,
  items: ICartItem[],
  overrides?: Partial<CartStoreState>,
): void {
  set({
    ...getCartSnapshot(items),
    ...overrides,
  })
}

export function setCartError(
  set: StoreSet,
  fallbackMessage: string,
  err: unknown,
): void {
  const message = getUserMessage(err)

  set({
    lastError:
      message === 'Something went wrong. Please try again.'
        ? fallbackMessage
        : message,
    status: 'error',
  })
}

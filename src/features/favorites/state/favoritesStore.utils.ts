import type { GuestDraftOwner } from '@/features/session/guestDraftOwner'
import type { FavoriteProduct } from '@/features/favorites/favoritesTypes'
import type { AuthStatus } from '@/shared/auth/sessionStatus'

export type FavStatus = 'idle' | 'syncing' | 'ready' | 'error'

export type FavStoreSlice = {
  guestConflict: (GuestDraftOwner & {
    productIds: string[]
    message: string
    names?: Record<string, string>
  }) | null
  pendingSync: (GuestDraftOwner & {
    productIds: string[]
    key?: string
  }) | null
  favouriteIds: string[]
  favourites: FavoriteProduct[]
  isSync: boolean
  pendingIds: Set<string>
  status: FavStatus
}

export type FavStoreSet = {
  (partial: Partial<FavStoreSlice>): void
  (fn: (state: FavStoreSlice) => Partial<FavStoreSlice>): void
}

export type FavStoreGet = () => FavStoreSlice & {
  hydrate: (signal?: AbortSignal, authStatus?: AuthStatus) => Promise<void>
}

const uniqueIds = (ids: readonly string[]): string[] => Array.from(new Set(ids))

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const isProductId = (value: unknown): value is string =>
  typeof value === 'string' && UUID_PATTERN.test(value.trim())

export const normalizeFavouriteIds = (ids: unknown): string[] => {
  if (!Array.isArray(ids)) {
    return []
  }

  return uniqueIds(ids.filter(isProductId).map((id) => id.trim()))
}

const isProduct = (value: unknown): value is FavoriteProduct => {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  const candidate = value as Partial<FavoriteProduct>

  return isProductId(candidate.id)
}

export const normalizeProducts = (products: unknown): FavoriteProduct[] => {
  if (!Array.isArray(products)) {
    return []
  }

  const seen = new Set<string>()
  const unique: FavoriteProduct[] = []

  for (const item of products) {
    if (!isProduct(item) || seen.has(item.id)) {
      continue
    }

    seen.add(item.id)
    unique.push(item)
  }

  return unique
}

export function mapProductsToFavourites(products: unknown): {
  favouriteIds: string[]
  favourites: FavoriteProduct[]
} {
  const unique = normalizeProducts(products)

  return {
    favouriteIds: unique.map((product) => product.id),
    favourites: unique,
  }
}

export function setPendingFavourite(set: FavStoreSet, productId: string): void {
  set((state) => {
    const pendingIds = new Set(state.pendingIds)

    pendingIds.add(productId)

    return { pendingIds }
  })
}

export function clearPendingFavourite(
  set: FavStoreSet,
  productId: string,
): void {
  set((state) => {
    const pendingIds = new Set(state.pendingIds)

    pendingIds.delete(productId)

    return { pendingIds }
  })
}

// Merge into the current selection so late responses cannot undo later clicks.
export function mergeGuestFavourites(
  state: Pick<FavStoreSlice, 'favouriteIds' | 'favourites'>,
  incoming: FavoriteProduct[],
) {
  const byId = new Map(state.favourites.map((product) => [product.id, product]))

  incoming.forEach((product) => byId.set(product.id, product))

  return state.favouriteIds.flatMap((id) => {
    const product = byId.get(id)

    return product ? [product] : []
  })
}

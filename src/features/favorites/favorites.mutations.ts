import {
  removeFavourite,
  syncFavourites,
} from '@/features/favorites/favoritesApi'
import {
  clearPendingFavourite,
  type FavStoreGet,
  type FavStoreSet,
  mergeGuestFavourites,
  normalizeFavouriteIds,
  normalizeProducts,
  setPendingFavourite,
} from '@/features/favorites/state/favoritesStore.utils'
import { getProductByIds } from '@/features/products/api'
import { toastError } from '@/shared/utils/apiError'
import { captureAccountScope } from '@/features/auth/accountScope'

export async function toggleFavouriteInStore(
  set: FavStoreSet,
  get: FavStoreGet,
  productId: string,
  isAuthenticated: boolean,
): Promise<void> {
  const account = captureAccountScope()
  const [normalizedProductId] = normalizeFavouriteIds([productId])

  if (!normalizedProductId) {
    return
  }

  const { pendingIds, favouriteIds } = get()

  if (pendingIds.has(normalizedProductId)) {
    return
  }

  const normalizedFavouriteIds = normalizeFavouriteIds(favouriteIds)
  const adding = !normalizedFavouriteIds.includes(normalizedProductId)

  if (!isAuthenticated && !adding) {
    removeGuestFavourite(set, normalizedProductId)

    return
  }

  setPendingFavourite(set, normalizedProductId)
  if (isAuthenticated) {
    try {
      if (adding) await syncFavourites({ productIds: [normalizedProductId] })
      else await removeFavourite(normalizedProductId)
    } catch (error) {
      if (account.isCurrent()) {
        toastError(error)
        set({ status: 'error' })
      }
    } finally {
      clearPendingFavourite(set, normalizedProductId)
    }

    return
  }

  set({ favouriteIds: [...normalizedFavouriteIds, normalizedProductId] })
  try {
    const products = await getProductByIds([normalizedProductId])
    const added = normalizeProducts(products).filter(
      (product) => product.id === normalizedProductId,
    )

    set((state) => ({ favourites: mergeGuestFavourites(state, added) }))
  } catch (error) {
    if (!account.isCurrent()) return
    toastError(error)
    removeGuestFavourite(set, normalizedProductId)
  } finally {
    clearPendingFavourite(set, normalizedProductId)
  }
}

function removeGuestFavourite(set: FavStoreSet, productId: string) {
  set((state) => ({
    favouriteIds: normalizeFavouriteIds(state.favouriteIds).filter(
      (id) => id !== productId,
    ),
    favourites: state.favourites.filter((product) => product.id !== productId),
  }))
}

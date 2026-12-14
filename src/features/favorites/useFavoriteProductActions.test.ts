import { act, renderHook } from '@testing-library/react'
import { useAuthStore } from '@/features/auth/store'
import { MAX_CART_ITEM_QUANTITY, useCartStore } from '@/features/cart/public'
import { useFavouritesStore } from '@/features/favorites/public'
import { trackGoogleAnalyticsEvent } from '@/shared/analytics/googleAnalytics'
import { useFavoriteProductActions } from '@/features/favorites/useFavoriteProductActions'
import { getProductByIds } from '@/features/products/api'

jest.mock('@/features/products/api', () => ({ getProductByIds: jest.fn() }))

jest.mock('@/shared/analytics/googleAnalytics', () => ({
  __esModule: true,
  trackGoogleAnalyticsEvent: jest.fn(),
}))

const PRODUCT_ID = '418499f3-d951-40bf-9414-5cb90ab21ecb'
const mockedTrackGoogleAnalyticsEvent = jest.mocked(trackGoogleAnalyticsEvent)

describe('useFavoriteProductActions', () => {
  beforeEach(() => {
    useAuthStore.getState().setAnonymous()
    jest.clearAllMocks()
    jest.mocked(getProductByIds).mockReset().mockResolvedValue([])
    useCartStore.setState({
      count: 0,
      isSync: false,
      itemsIds: [],
      pendingProductIds: new Set(),
      tempItems: [],
      totalPrice: 0,
    })
    useFavouritesStore.setState({
      favouriteIds: [PRODUCT_ID],
      favourites: [],
      isSync: false,
      pendingIds: new Set(),
      status: 'ready',
    })
  })

  it('skips unrelated product renders and updates only the affected card', () => {
    const { result } = renderHook(() => useFavoriteProductActions(PRODUCT_ID))
    const before = result.current

    act(() => {
      useCartStore.setState({
        itemsIds: [{ productId: 'other', productQuantity: 1 }],
        pendingProductIds: new Set(['other']),
      })
      useFavouritesStore.setState({
        favouriteIds: [PRODUCT_ID, 'other'],
        pendingIds: new Set(['other']),
      })
    })
    expect(result.current).toBe(before)
    act(() => {
      useCartStore.setState({
        itemsIds: [{ productId: PRODUCT_ID, productQuantity: 2 }],
      })
      useFavouritesStore.setState({ favouriteIds: [] })
    })
    expect(result.current.quantity).toBe(2)
    expect(result.current.isFavourited).toBe(false)
  })

  it('reports cart pending state for the favourite product', () => {
    useCartStore.setState({ pendingProductIds: new Set([PRODUCT_ID]) })

    const { result } = renderHook(() => useFavoriteProductActions(PRODUCT_ID))

    expect(result.current.isCartPending).toBe(true)
  })

  it('handles a failed favourite mutation without reporting successful wishlist analytics', async () => {
    const originalToggle = useFavouritesStore.getState().toggleFavourite
    const toggleFavourite = jest.fn().mockRejectedValue(new Error('mutation failed'))

    useFavouritesStore.setState({ toggleFavourite })
    const { result } = renderHook(() => useFavoriteProductActions(PRODUCT_ID))

    try {
      await act(async () => {
        await expect(result.current.handleToggleFavourite()).resolves.toBeUndefined()
      })
      expect(toggleFavourite).toHaveBeenCalledWith(PRODUCT_ID)
      expect(mockedTrackGoogleAnalyticsEvent).not.toHaveBeenCalled()
    } finally {
      act(() => {
        useFavouritesStore.setState({ toggleFavourite: originalToggle })
      })
    }
  })

  it('tracks add to cart with a minimal analytics item when product details are unavailable', async () => {
    const { result } = renderHook(() => useFavoriteProductActions(PRODUCT_ID))

    await act(async () => {
      result.current.addToCart()
    })

    expect(mockedTrackGoogleAnalyticsEvent).toHaveBeenCalledWith(
      'add_to_cart',
      {
        currency: 'USD',
        items: [{ item_id: PRODUCT_ID, quantity: 1 }],
      },
    )
  })

  it('does not count a real guest favourite rollback as a successful wishlist change', async () => {
    useFavouritesStore.setState({ favouriteIds: [] })
    jest.mocked(getProductByIds).mockRejectedValueOnce(new Error('catalog unavailable'))
    const { result } = renderHook(() => useFavoriteProductActions(PRODUCT_ID))

    await act(async () => { await result.current.handleToggleFavourite() })

    expect(useFavouritesStore.getState().favouriteIds).not.toContain(PRODUCT_ID)
    expect(mockedTrackGoogleAnalyticsEvent).not.toHaveBeenCalled()
  })

  it('counts a pending guest favourite once and ignores a second overlapping click', async () => {
    useFavouritesStore.setState({ favouriteIds: [] })
    let resolve!: (products: Awaited<ReturnType<typeof getProductByIds>>) => void

    jest.mocked(getProductByIds).mockReturnValueOnce(new Promise(done => { resolve = done }))
    const { result } = renderHook(() => useFavoriteProductActions(PRODUCT_ID))
    const click = result.current.handleToggleFavourite

    await act(async () => {
      const first = click()

      await click()
      expect(mockedTrackGoogleAnalyticsEvent).not.toHaveBeenCalled()
      resolve([])
      await first
    })
    expect(mockedTrackGoogleAnalyticsEvent).toHaveBeenCalledTimes(1)
    expect(mockedTrackGoogleAnalyticsEvent).toHaveBeenCalledWith('add_to_wishlist', expect.any(Object))
  })

  it('does not attribute a late favourite completion to a different account', async () => {
    useFavouritesStore.setState({ favouriteIds: [] })
    let resolve!: (products: Awaited<ReturnType<typeof getProductByIds>>) => void

    jest.mocked(getProductByIds).mockReturnValueOnce(new Promise(done => { resolve = done }))
    const { result } = renderHook(() => useFavoriteProductActions(PRODUCT_ID))

    await act(async () => {
      const pending = result.current.handleToggleFavourite()

      useAuthStore.getState().setAnonymous()
      useAuthStore.getState().setAuthenticated({ id: 'another-user', email: 'other@example.invalid' } as never)
      resolve([])
      await pending
    })
    expect(mockedTrackGoogleAnalyticsEvent).not.toHaveBeenCalled()
  })

  it('does not track add to cart when the item is already at the quantity limit', () => {
    useCartStore.setState({
      count: MAX_CART_ITEM_QUANTITY,
      itemsIds: [
        { productId: PRODUCT_ID, productQuantity: MAX_CART_ITEM_QUANTITY },
      ],
      tempItems: [
        {
          id: PRODUCT_ID,
          productInfo: {
            id: PRODUCT_ID,
            name: 'Cold Brew',
            price: 12.5,
          },
          productQuantity: MAX_CART_ITEM_QUANTITY,
        },
      ],
    })

    const { result } = renderHook(() =>
      useFavoriteProductActions(PRODUCT_ID, {
        name: 'Cold Brew',
        price: 12.5,
      }),
    )

    act(() => {
      result.current.addToCart()
    })

    expect(mockedTrackGoogleAnalyticsEvent).not.toHaveBeenCalled()
  })
})

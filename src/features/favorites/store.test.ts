import { useFavouritesStore } from '@/features/favorites/public'
import type { FavStoreState } from '@/features/favorites/public'
import * as favsApi from '@/features/favorites/favoritesApi'
import { useAuthStore } from '@/features/auth/store'
import * as productsApi from '@/features/products/api'
import type { IProduct } from '@/features/products/types'
import { type AuthStatus } from '@/shared/auth/sessionStatus'

jest.mock('@/features/favorites/favoritesApi', () =>
  jest
    .requireActual('@/features/session/syncApi.testUtils')
    .favouritesApiMock(),
)

jest.mock('@/features/products/api', () => ({
  getProductByIds: jest.fn(),
}))

type FavStateSnapshot = Pick<
  FavStoreState,
  'favouriteIds' | 'favourites' | 'status' | 'pendingIds' | 'isSync'
>

const PRODUCT_ID_ONE = '418499f3-d951-40bf-9414-5cb90ab21ecb'
const PRODUCT_ID_TWO = 'ad0ef2b7-816b-4a11-b361-dfcbe705fc96'

const mockedSyncFavourites = jest.mocked(favsApi.syncFavourites)
const mockedRemoveFavourite = jest.mocked(favsApi.removeFavourite)
const mockedFetchFavourites = jest.mocked(favsApi.fetchFavourites)
const mockedGetProductByIds = jest.mocked(productsApi.getProductByIds)

const initialFavState: FavStateSnapshot = {
  favouriteIds: [],
  favourites: [],
  status: 'idle',
  pendingIds: new Set(),
  isSync: false,
}

function getFavState(): FavStoreState {
  return useFavouritesStore.getState()
}

function setFavState(overrides: Partial<FavStateSnapshot> = {}): void {
  useFavouritesStore.setState({
    ...initialFavState,
    ...overrides,
  })
}

function makeProduct(id: string): IProduct {
  return {
    id,
    name: 'p',
    description: '',
    price: 10,
    quantity: 10,
    active: true,
    productFileUrl: null,
    averageRating: 0,
    reviewsCount: 0,
    brandName: 'b',
    sellerName: 's',
  }
}

function setAuthStatus(status: AuthStatus): void {
  if (status === 'authenticated')
    useAuthStore
      .getState()
      .setAuthenticated({ id: 'user', email: 'favs@example.invalid' } as never)
  else if (status === 'loading') useAuthStore.getState().setLoading()
  else useAuthStore.getState().reset()
}

beforeEach(() => {
  jest.clearAllMocks()
  setFavState()
  setAuthStatus('anonymous')
})

it('does not restore a removed favourite when an earlier add finishes', async () => {
  setAuthStatus('authenticated')
  setFavState({
    favouriteIds: [PRODUCT_ID_ONE],
    favourites: [makeProduct(PRODUCT_ID_ONE)],
    isSync: true,
    status: 'ready',
  })
  let finish!: (
    response: Awaited<ReturnType<typeof favsApi.syncFavourites>>,
  ) => void

  mockedSyncFavourites.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve
    }),
  )
  mockedRemoveFavourite.mockResolvedValueOnce(undefined)
  const adding = getFavState().toggleFavourite(PRODUCT_ID_TWO)

  await getFavState().toggleFavourite(PRODUCT_ID_ONE)
  finish({
    products: [makeProduct(PRODUCT_ID_TWO)],
  })
  await adding
  expect(getFavState().favouriteIds).toEqual([PRODUCT_ID_TWO])
  expect(getFavState().favourites.map((product) => product.id)).toEqual([
    PRODUCT_ID_TWO,
  ])
})

describe('favourites store — toggleFavourite (guest add)', () => {
  it('requests only the new product and keeps already loaded favourites', async () => {
    const saved = makeProduct(PRODUCT_ID_ONE)
    const added = makeProduct(PRODUCT_ID_TWO)

    setFavState({ favouriteIds: [saved.id], favourites: [saved] })
    mockedGetProductByIds.mockResolvedValueOnce([added])
    await getFavState().toggleFavourite(added.id)

    expect(mockedGetProductByIds).toHaveBeenCalledWith([added.id])
    expect(getFavState().favourites).toEqual([saved, added])
  })

  it('keeps click order when two guest additions finish in reverse order', async () => {
    const first = makeProduct(PRODUCT_ID_ONE)
    const second = makeProduct(PRODUCT_ID_TWO)
    let finish!: (products: IProduct[]) => void

    mockedGetProductByIds
      .mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
      .mockResolvedValueOnce([second])
    const pending = getFavState().toggleFavourite(first.id)

    await getFavState().toggleFavourite(second.id)
    finish([first])
    await pending

    expect(getFavState().favourites).toEqual([first, second])
    expect(getFavState().pendingIds.size).toBe(0)
  })

  it('rolls back only the new id when the guest product request fails', async () => {
    const saved = makeProduct(PRODUCT_ID_ONE)

    setFavState({ favouriteIds: [saved.id], favourites: [saved] })
    mockedGetProductByIds.mockRejectedValueOnce(new Error('offline'))
    await getFavState().toggleFavourite(PRODUCT_ID_TWO)

    expect(getFavState().favouriteIds).toEqual([saved.id])
    expect(getFavState().favourites).toEqual([saved])
  })

  it('adds product locally', async () => {
    mockedGetProductByIds.mockResolvedValue([makeProduct(PRODUCT_ID_ONE)])

    await getFavState().toggleFavourite(PRODUCT_ID_ONE)

    expect(getFavState().favouriteIds).toContain(PRODUCT_ID_ONE)
  })
})

describe('favourites store — toggleFavourite (authenticated add)', () => {
  beforeEach(() => setAuthStatus('authenticated'))

  it('calls syncFavourites and updates state', async () => {
    mockedSyncFavourites.mockResolvedValue({
      products: [makeProduct(PRODUCT_ID_ONE)],
    })

    await getFavState().toggleFavourite(PRODUCT_ID_ONE)

    expect(mockedSyncFavourites).toHaveBeenCalledWith({
      productIds: [PRODUCT_ID_ONE],
    })
    expect(getFavState().favouriteIds).toContain(PRODUCT_ID_ONE)
  })

  it('rolls back on error', async () => {
    mockedSyncFavourites.mockRejectedValue(new Error('fail'))

    await getFavState().toggleFavourite(PRODUCT_ID_ONE)

    expect(getFavState().favouriteIds).not.toContain(PRODUCT_ID_ONE)
  })

  it('ignores repeat clicks while pending', async () => {
    let resolve!: () => void

    mockedSyncFavourites.mockReturnValue(
      new Promise((r) => {
        resolve = () => r({ products: [makeProduct(PRODUCT_ID_ONE)] })
      }),
    )

    const pendingRequest = getFavState().toggleFavourite(PRODUCT_ID_ONE)

    await getFavState().toggleFavourite(PRODUCT_ID_ONE)

    resolve()
    await pendingRequest

    expect(mockedSyncFavourites).toHaveBeenCalledTimes(1)
  })
})

describe('favourites store — toggleFavourite (remove)', () => {
  it('removes product from state when authenticated', async () => {
    setAuthStatus('authenticated')
    setFavState({
      favouriteIds: [PRODUCT_ID_ONE],
      favourites: [makeProduct(PRODUCT_ID_ONE)],
      status: 'ready',
    })
    mockedRemoveFavourite.mockResolvedValue(undefined)

    await getFavState().toggleFavourite(PRODUCT_ID_ONE)

    expect(getFavState().favouriteIds).not.toContain(PRODUCT_ID_ONE)
  })

  it('removes product locally when guest', async () => {
    setFavState({
      favouriteIds: [PRODUCT_ID_ONE],
      favourites: [makeProduct(PRODUCT_ID_ONE)],
      status: 'ready',
    })

    await getFavState().toggleFavourite(PRODUCT_ID_ONE)

    expect(mockedRemoveFavourite).not.toHaveBeenCalled()
    expect(getFavState().favouriteIds).not.toContain(PRODUCT_ID_ONE)
  })
})

describe('favourites store — hydrate', () => {
  it('fetches from server when authenticated', async () => {
    setAuthStatus('authenticated')
    mockedFetchFavourites.mockResolvedValue([makeProduct(PRODUCT_ID_ONE)])

    await getFavState().hydrate()

    expect(getFavState().favourites).toHaveLength(1)
    expect(getFavState().status).toBe('ready')
  })

  it('fetches by ids when guest', async () => {
    setFavState({ favouriteIds: [PRODUCT_ID_ONE] })
    mockedGetProductByIds.mockResolvedValue([makeProduct(PRODUCT_ID_ONE)])

    await getFavState().hydrate()

    expect(getFavState().favourites).toHaveLength(1)
    expect(getFavState().status).toBe('ready')
  })

  it('sets status to error on failure', async () => {
    setAuthStatus('authenticated')
    mockedFetchFavourites.mockRejectedValue(new Error('fail'))

    await getFavState().hydrate()

    expect(getFavState().status).toBe('error')
  })
})

describe('favourites store — syncSession', () => {
  it('merges and updates state', async () => {
    setAuthStatus('authenticated')
    setFavState({ favouriteIds: [PRODUCT_ID_ONE] })
    mockedSyncFavourites.mockResolvedValue({
      products: [makeProduct(PRODUCT_ID_ONE)],
    })

    await getFavState().syncSession()

    expect(getFavState().favouriteIds).toContain(PRODUCT_ID_ONE)
  })

  it('normalizes duplicate and invalid guest ids before login sync', async () => {
    setAuthStatus('authenticated')
    setFavState({
      favouriteIds: [
        PRODUCT_ID_ONE,
        'not-a-product-id',
        PRODUCT_ID_ONE,
        PRODUCT_ID_TWO,
        '',
      ],
    })
    mockedSyncFavourites.mockResolvedValue({
      products: [makeProduct(PRODUCT_ID_ONE), makeProduct(PRODUCT_ID_TWO)],
    })

    await getFavState().syncSession()

    expect(mockedSyncFavourites).toHaveBeenCalledWith(
      {
        productIds: [PRODUCT_ID_ONE, PRODUCT_ID_TWO],
      },
      undefined,
      expect.any(String),
    )
    expect(getFavState().favouriteIds).toEqual([PRODUCT_ID_ONE, PRODUCT_ID_TWO])
    expect(getFavState().isSync).toBe(true)
  })

  it('submits one immutable guest merge instead of partially applying batches', async () => {
    setAuthStatus('authenticated')
    const favouriteIds = [PRODUCT_ID_ONE, PRODUCT_ID_TWO]

    setFavState({ favouriteIds, isSync: false })
    mockedSyncFavourites.mockResolvedValueOnce({
      products: favouriteIds.map(makeProduct),
    })
    await getFavState().syncSession()
    expect(mockedSyncFavourites).toHaveBeenCalledTimes(1)
    expect(mockedSyncFavourites).toHaveBeenCalledWith(
      { productIds: favouriteIds },
      undefined,
      expect.any(String),
    )
    expect(getFavState().favouriteIds).toEqual(favouriteIds)
    expect(getFavState().isSync).toBe(true)
  })

  it('drops invalid stale guest ids without calling sync api', async () => {
    setAuthStatus('authenticated')
    setFavState({ favouriteIds: ['not-a-product-id', ''] })

    await getFavState().syncSession()

    expect(mockedSyncFavourites).not.toHaveBeenCalled()
    expect(getFavState().favouriteIds).toEqual([])
    expect(getFavState().isSync).toBe(false)
    expect(getFavState().status).toBe('ready')
  })
})

describe('favourites store — resetFav', () => {
  it('clears all state', () => {
    setFavState({
      favouriteIds: [PRODUCT_ID_ONE],
      favourites: [makeProduct(PRODUCT_ID_ONE)],
      status: 'ready',
    })

    getFavState().resetFav()

    expect(getFavState().favouriteIds).toHaveLength(0)
    expect(getFavState().favourites).toHaveLength(0)
    expect(getFavState().status).toBe('idle')
  })
})

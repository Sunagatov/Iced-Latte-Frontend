import { fireEvent, render, screen } from '@testing-library/react'
import FavElement from '@/features/favorites/components/FavElement'

const mockToggleFavourite = jest.fn<Promise<void>, []>()

jest.mock('@/features/favorites/useFavoriteProductActions', () => ({
  useFavoriteProductActions: () => ({
    addToCart: jest.fn(),
    decreaseCartQuantity: jest.fn(),
    handleToggleFavourite: mockToggleFavourite,
    isCartPending: false,
    isFavourited: true,
    isPending: false,
    quantity: 0,
    removeFromCart: jest.fn(),
  }),
}))

jest.mock('@/features/favorites/components/FavoriteCartStepper', () => ({
  __esModule: true,
  default: () => <div data-testid="favorite-cart-stepper" />,
}))

jest.mock('@/shared/ui/ProductImage', () => ({
  __esModule: true,
  default: ({ alt }: { alt: string }) => <img alt={alt} />,
}))

describe('FavElement', () => {
  beforeEach(() => {
    mockToggleFavourite.mockReset().mockResolvedValue(undefined)
  })

  it('toggles a grid favourite without following its enclosing product link or bubbling', () => {
    const onParentClick = jest.fn()

    render(
      <div onClick={onParentClick}>
        <FavElement
          view="grid"
          product={{ id: 'product-1', name: 'Cortado', price: 3.99 }}
        />
      </div>,
    )

    expect(fireEvent.click(screen.getByRole('button', { name: 'Remove from favourites' }))).toBe(false)
    expect(mockToggleFavourite).toHaveBeenCalledTimes(1)
    expect(onParentClick).not.toHaveBeenCalled()
  })

  it('renders enriched favorite product details', () => {
    render(
      <FavElement
        product={{
          id: 'product-1',
          name: 'Cortado',
          description: 'Balanced espresso with steamed milk.',
          price: 3.99,
          productFileUrl: null,
          averageRating: 4.3,
          reviewsCount: 9,
          brandName: 'Nescafe',
          sellerName: 'Iced Latte Shop',
          weight: 200,
        }}
      />,
    )

    expect(screen.getByText('Nescafe')).toBeInTheDocument()
    expect(screen.getByText('4.3')).toBeInTheDocument()
    expect(screen.getByText('(9)')).toBeInTheDocument()
    expect(screen.getByText('· 200 g.')).toBeInTheDocument()
    expect(
      screen.getByText('Balanced espresso with steamed milk.'),
    ).toBeInTheDocument()
  })
})

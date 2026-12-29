import { fireEvent, render, screen } from '@testing-library/react'
import FavouritesFull from './FavouritesFull'

jest.mock('@/features/favorites/public', () => ({
  useFavouritesStore: () => [{ id: 'test-product' }],
}))
jest.mock('./FavElement', () => ({
  __esModule: true,
  default: ({ view }: { view: string }) => <span>{view}</span>,
}))

describe('favourites display preference', () => {
  afterEach(() => {
    jest.restoreAllMocks()
    localStorage.clear()
  })

  it('restores and changes the saved layout', () => {
    localStorage.setItem('favourites-view', 'grid')
    render(<FavouritesFull />)
    expect(screen.getByText('grid')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'List view' }))
    expect(localStorage.getItem('favourites-view')).toBe('list')
    expect(screen.getByText('list')).toBeVisible()
  })

  it('switches layout even when storage access is blocked', () => {
    jest.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Storage unavailable', 'SecurityError')
    })
    render(<FavouritesFull />)
    expect(screen.getByText('list')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Grid view' }))
    expect(screen.getByText('grid')).toBeVisible()
  })
})

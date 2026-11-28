import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { getAllProducts } from '@/features/products/api'
import { useProductFiltersStore } from '@/features/products/store'
import type { IProductsList } from '@/features/products/types'
import ProductCatalog from './ProductCatalog/ProductCatalog'
import { useSearchBar } from './search/useSearchBar'

jest.mock('@/features/products/api')
jest.mock('usehooks-ts', () => ({
  ...jest.requireActual('usehooks-ts'),
  useMediaQuery: () => false,
}))
jest.mock('./ProductList', () => ({
  __esModule: true,
  default: ({ products }: { products: { id: string; name: string }[] }) => (
    <ul>{products.map(({ id, name }) => <li key={id}>{name}</li>)}</ul>
  ),
}))

const catalogPage = (page: number, name: string): IProductsList => ({
  page,
  totalPages: 2,
  totalElements: 2,
  products: [{ id: String(page), name }],
} as IProductsList)

describe('catalog recovery', () => {
  beforeEach(() => {
    useProductFiltersStore.getState().resetFilters()
  })

  it('retries the failed page and keeps the loaded products visible', async () => {
    let secondPageAttempts = 0

    jest.mocked(getAllProducts).mockImplementation(async (key) => {
      const page = Number(new URLSearchParams(key.split('?')[1]).get('page'))

      if (page === 1 && ++secondPageAttempts === 1) {
        throw Object.assign(new Error('Service unavailable'), { response: { status: 503 } })
      }

      return catalogPage(page, page === 0 ? 'First product' : 'Second product')
    })

    render(
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
        <ProductCatalog brands={[]} sellers={[]} />
      </SWRConfig>,
    )

    expect(await screen.findByText('First product')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Second product')).toBeVisible()
    expect(screen.getByText('First product')).toBeVisible()
    expect(secondPageAttempts).toBe(2)
  })

  it('submits the current query while its suggestions are pending', async () => {
    jest.mocked(getAllProducts).mockResolvedValue(catalogPage(0, 'Latte result'))
    const { result } = renderHook(() => useSearchBar())

    act(() => result.current.handleChange({ target: { value: 'Latte' } } as never))
    await waitFor(() => expect(result.current.suggestions[0]?.name).toBe('Latte result'))
    act(() => result.current.handleChange({ target: { value: 'Espresso' } } as never))
    expect(result.current.showSuggestions).toBe(false)

    act(() => result.current.handleKeyDown({ key: 'ArrowDown', preventDefault() {} } as never))
    act(() => result.current.handleKeyDown({ key: 'Enter', preventDefault() {} } as never))
    expect(useProductFiltersStore.getState().searchQuery).toBe('Espresso')
  })
})

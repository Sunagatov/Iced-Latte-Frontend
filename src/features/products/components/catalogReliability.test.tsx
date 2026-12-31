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
jest.mock('./ProductCard/ProductCard', () => ({
  __esModule: true,
  default: ({ product }: { product: { name: string } }) => <li>{product.name}</li>,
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

  it('does not add SWR retries after the client has handled a rate limit', async () => {
    jest.useFakeTimers()
    const request = jest.mocked(getAllProducts).mockClear()

    request.mockRejectedValue({ response: { status: 429, headers: { 'retry-after': '1' } } })
    try {
      render(
        <SWRConfig value={{ provider: () => new Map() }}>
          <ProductCatalog brands={[]} sellers={[]} />
        </SWRConfig>,
      )

      await act(async () => { await jest.advanceTimersByTimeAsync(6000) })

      expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible()
      expect(request).toHaveBeenCalledTimes(1)
    } finally {
      jest.useRealTimers()
    }
  })

  it('retries the first page of the current search without resetting the filters', async () => {
    useProductFiltersStore.getState().setFilters({ searchQuery: 'espresso' })
    jest.mocked(getAllProducts)
      .mockRejectedValueOnce(new Error('Service unavailable'))
      .mockResolvedValueOnce(catalogPage(0, 'Espresso result'))

    render(
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
        <ProductCatalog brands={[]} sellers={[]} />
      </SWRConfig>,
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Espresso result')).toBeVisible()
    const attempts = jest.mocked(getAllProducts).mock.calls.slice(-2)

    expect(attempts[0][0]).toContain('keyword=espresso')
    expect(attempts[1][0]).toBe(attempts[0][0])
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

it('does not request suggestions after a search has been submitted', async () => {
  jest.useFakeTimers()
  try {
    useProductFiltersStore.getState().resetFilters()
    jest.mocked(getAllProducts).mockClear()
    const { result } = renderHook(() => useSearchBar())

    act(() =>
      result.current.handleChange({ target: { value: 'Espresso' } } as never),
    )
    act(() => result.current.runSearch('Espresso'))
    await act(() => jest.runAllTimersAsync())
    expect(getAllProducts).not.toHaveBeenCalled()
  } finally {
    jest.useRealTimers()
  }
})

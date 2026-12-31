import { act, fireEvent, render, screen } from '@testing-library/react'
import PriceFilter from './PriceFilter'
import { usePriceFilter } from './usePriceFilter'
import { useProductFiltersStore } from '@/features/products/store'
import { PRICE_FILTER_DEBOUNCE_MS } from '@/shared/config/constants'

function PriceFilterHarness({ open = true }: { open?: boolean }) {
  const priceFilter = usePriceFilter()

  return open ? <PriceFilter {...priceFilter} /> : null
}

it.each(['', '10'])(
  'keeps cleared filters cleared during a pending edit (original value %s)',
  (original) => {
    jest.useFakeTimers()
    try {
      useProductFiltersStore.getState().resetFilters()
      useProductFiltersStore
        .getState()
        .setFilters({ fromPriceFilter: original })
      render(<PriceFilterHarness />)
      fireEvent.change(screen.getByPlaceholderText('Min'), {
        target: { value: '20' },
      })
      act(() => useProductFiltersStore.getState().resetFilters())
      expect(screen.getByPlaceholderText('Min')).toHaveValue('')
      act(() => jest.advanceTimersByTime(PRICE_FILTER_DEBOUNCE_MS + 1))
      expect(useProductFiltersStore.getState().fromPriceFilter).toBe('')
    } finally {
      jest.useRealTimers()
    }
  },
)

it('applies a valid edit after the drawer closes and preserves it when reopened', () => {
  jest.useFakeTimers()
  try {
    useProductFiltersStore.getState().resetFilters()
    const { rerender } = render(<PriceFilterHarness />)

    fireEvent.change(screen.getByPlaceholderText('Max'), { target: { value: '15' } })
    rerender(<PriceFilterHarness open={false} />)
    act(() => jest.advanceTimersByTime(PRICE_FILTER_DEBOUNCE_MS + 1))
    expect(useProductFiltersStore.getState().toPriceFilter).toBe('15')
    rerender(<PriceFilterHarness />)
    expect(screen.getByPlaceholderText('Max')).toHaveValue('15')
  } finally {
    jest.useRealTimers()
  }
})

it.each(['12.3.4.5', '-10', '12,50', '1e2', '.', '26'])(
  'keeps the last valid catalogue range when given %s and recovers on correction',
  (input) => {
    jest.useFakeTimers()
    try {
      const { resetFilters, setFilters } = useProductFiltersStore.getState()

      resetFilters()
      setFilters({ fromPriceFilter: '5', toPriceFilter: '25' })
      render(<PriceFilterHarness />)
      const min = screen.getByLabelText('Minimum price')

      fireEvent.change(min, { target: { value: input } })
      act(() => jest.advanceTimersByTime(PRICE_FILTER_DEBOUNCE_MS + 1))
      expect(useProductFiltersStore.getState().fromPriceFilter).toBe('5')
      expect(screen.getByRole('alert')).toBeVisible()
      expect(min).toHaveAccessibleDescription(input === '26' ? /greater than/ : /decimal point/)
      fireEvent.change(min, { target: { value: '.75' } })
      act(() => jest.advanceTimersByTime(PRICE_FILTER_DEBOUNCE_MS + 1))
      expect(useProductFiltersStore.getState().fromPriceFilter).toBe('0.75')
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    } finally {
      jest.useRealTimers()
    }
  },
)

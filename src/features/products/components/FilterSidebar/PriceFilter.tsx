'use client'

import { useId } from 'react'
import FiltersGroupTitle from '@/features/products/components/FilterSidebar/FiltersGroupTitle'
import type { usePriceFilter } from './usePriceFilter'

export type PriceFilterState = ReturnType<typeof usePriceFilter>

const PriceFilter = ({
  fromInput,
  toInput,
  rangeError,
  handleFromChange,
  handleToChange,
}: Readonly<PriceFilterState>) => {
  const errorId = useId()

  return (
    <div>
      <FiltersGroupTitle title="Price" />
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-xs text-black/30">
            $
          </span>
          <input
            className="text-primary h-9 w-full rounded-lg border border-black/8 bg-white pr-3 pl-6 text-sm outline-none placeholder:text-black/30 focus:border-black/30"
            id="from-price-input"
            onChange={handleFromChange}
            placeholder="Min"
            aria-label="Minimum price"
            aria-describedby={rangeError ? errorId : undefined}
            inputMode="decimal"
            type="text"
            value={fromInput}
          />
        </div>
        <span className="text-black/20">—</span>
        <div className="relative flex-1">
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-xs text-black/30">
            $
          </span>
          <input
            className="text-primary h-9 w-full rounded-lg border border-black/8 bg-white pr-3 pl-6 text-sm outline-none placeholder:text-black/30 focus:border-black/30"
            id="to-price-input"
            onChange={handleToChange}
            placeholder="Max"
            aria-label="Maximum price"
            aria-describedby={rangeError ? errorId : undefined}
            inputMode="decimal"
            type="text"
            value={toInput}
          />
        </div>
      </div>
      {rangeError && (
        <p id={errorId} role="alert" className="mt-1.5 text-xs text-red-700">
          {rangeError}
        </p>
      )}
    </div>
  )
}

export default PriceFilter

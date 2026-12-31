import { type ChangeEvent, useEffect, useRef, useState } from 'react'
import { useProductFiltersStore } from '@/features/products/store'
import { PRICE_FILTER_DEBOUNCE_MS } from '@/shared/config/constants'

function isValidPrice(input: string): boolean {
  if (!input) return true

  return /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(input) && Number.isFinite(Number(input))
}

export function usePriceFilter() {
  const setFilters = useProductFiltersStore((s) => s.setFilters)
  const toPriceFilter: string = useProductFiltersStore((s) => s.toPriceFilter)
  const fromPriceFilter: string = useProductFiltersStore(
    (s) => s.fromPriceFilter,
  )

  const [fromInput, setFromInput] = useState(fromPriceFilter)
  const [toInput, setToInput] = useState(toPriceFilter)
  const [rangeError, setRangeError] = useState('')
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const priceRevision = useProductFiltersStore((s) => s.priceRevision)

  // Sync local state when store is reset externally
  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current)
    setFromInput(fromPriceFilter)
    setToInput(toPriceFilter)
    setRangeError('')
  }, [fromPriceFilter, toPriceFilter, priceRevision])

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
      }
    }
  }, [])

  const scheduleUpdate = (from: string, to: string) => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      if (!isValidPrice(from) || !isValidPrice(to)) {
        setRangeError('Enter a non-negative price using a decimal point, for example 12.50.')

        return
      }
      if (from && to && Number(from) > Number(to)) {
        setRangeError('Min price cannot be greater than max price')

        return
      }
      setRangeError('')
      setFilters({
        fromPriceFilter: from.startsWith('.') ? '0' + from : from,
        toPriceFilter: to.startsWith('.') ? '0' + to : to,
      })
    }, PRICE_FILTER_DEBOUNCE_MS)
  }

  const handleFromChange = (e: ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value

    setFromInput(val)
    setRangeError('')
    scheduleUpdate(val, toInput)
  }

  const handleToChange = (e: ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value

    setToInput(val)
    setRangeError('')
    scheduleUpdate(fromInput, val)
  }

  return { fromInput, toInput, rangeError, handleFromChange, handleToChange }
}

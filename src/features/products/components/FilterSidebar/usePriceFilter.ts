import { type ChangeEvent, useEffect, useRef, useState } from 'react'
import { useProductFiltersStore } from '@/features/products/store'
import { PRICE_FILTER_DEBOUNCE_MS } from '@/shared/config/constants'

const toDecimal = (input: string) => {
  const cleaned = input.replace(/[^\d.]/g, '')
  const dot = cleaned.indexOf('.')

  if (dot === 0) return '0.' + cleaned.replace(/\D/g, '')
  if (dot !== -1)
    return cleaned.slice(0, dot + 1) + cleaned.slice(dot + 1).replace(/\./, '')

  return cleaned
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
      const fromNum = parseFloat(from)
      const toNum = parseFloat(to)

      if (from && to && !isNaN(fromNum) && !isNaN(toNum) && fromNum > toNum) {
        setRangeError('Min price cannot be greater than max price')

        return
      }
      setRangeError('')
      setFilters({ fromPriceFilter: from, toPriceFilter: to })
    }, PRICE_FILTER_DEBOUNCE_MS)
  }

  const handleFromChange = (e: ChangeEvent<HTMLInputElement>) => {
    const val = toDecimal(e.target.value)

    setFromInput(val)
    setRangeError('')
    scheduleUpdate(val, toInput)
  }

  const handleToChange = (e: ChangeEvent<HTMLInputElement>) => {
    const val = toDecimal(e.target.value)

    setToInput(val)
    setRangeError('')
    scheduleUpdate(fromInput, val)
  }

  return { fromInput, toInput, rangeError, handleFromChange, handleToChange }
}

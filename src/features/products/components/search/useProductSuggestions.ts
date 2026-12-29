import { useEffect, useState } from 'react'
import { useDebounceValue } from 'usehooks-ts'
import { getAllProducts } from '@/features/products/api'
import { SEARCH_DEBOUNCE_MS } from '@/shared/config/constants'
import { buildAutocompleteProductsPath } from '@/features/products/catalogQuery'
import type { IProduct, IProductsList } from '@/features/products/types'

const AUTOCOMPLETE_SIZE = 6

export function useProductSuggestions(inputValue: string): IProduct[] {
  const query = inputValue.trim()
  const [debouncedQuery] = useDebounceValue(query, SEARCH_DEBOUNCE_MS)
  const [suggestionResult, setSuggestionResult] = useState<{
    query: string
    products: IProduct[]
  }>({ query: '', products: [] })

  useEffect(() => {
    if (!query || query !== debouncedQuery) return

    let cancelled = false

    void getAllProducts(buildAutocompleteProductsPath(query, AUTOCOMPLETE_SIZE))
      .then((data: IProductsList): void => {
        if (!cancelled) {
          setSuggestionResult({
            query,
            products: Array.isArray(data.products) ? data.products : [],
          })
        }
      })
      .catch((): void => {
        if (!cancelled) {
          setSuggestionResult({ query, products: [] })
        }
      })

    return () => {
      cancelled = true
    }
  }, [debouncedQuery, query])

  return suggestionResult.query === query ? suggestionResult.products : []
}

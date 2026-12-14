'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { isAxiosError, type AxiosError } from 'axios'
import { getRetryAfterDelayMs } from '@/shared/api/retryAfter'
import useSWRInfinite from 'swr/infinite'
import { twMerge } from 'tailwind-merge'
import { useMediaQuery } from 'usehooks-ts'
import {
  CATALOG_PAGE_SIZE_WIDE,
  CATALOG_PAGE_SIZE_DEFAULT,
} from '@/shared/config/constants'
import FilterSidebar from '@/features/products/components/FilterSidebar/FilterSidebar'
import Filters from '@/features/products/components/FilterSidebar/Filters'
import { usePriceFilter } from '@/features/products/components/FilterSidebar/usePriceFilter'
import MobileFilterSidebar from '@/features/products/components/FilterSidebar/MobileFilterSidebar'
import { getAllProducts } from '@/features/products/api'
import {
  buildCatalogProductsPath,
  flattenProductPages,
} from '@/features/products/catalogQuery'
import { useProductFiltersStore } from '@/features/products/store'
import type { IProductsList } from '@/features/products/types'
import ScrollUpBtn from '@/shared/ui/ScrollUpButton'
import ActiveFilterChips from './ActiveFilterChips'
import CatalogToolbar from './CatalogToolbar'
import LoadMoreControl from './LoadMoreControl'
import ProductList from '../ProductList'
import ProductReadError from '../ProductReadError'

type CatalogError = AxiosError & { retryAt?: number }

interface IProductCatalogProps {
  brands: string[]
  sellers: string[]
}

export default function ProductCatalog({
  brands,
  sellers,
}: Readonly<IProductCatalogProps>) {
  const toPriceFilter = useProductFiltersStore((state) => state.toPriceFilter)
  const fromPriceFilter = useProductFiltersStore(
    (state) => state.fromPriceFilter,
  )
  const selectedBrandOptions = useProductFiltersStore(
    (state) => state.selectedBrandOptions,
  )
  const selectedSellerOptions = useProductFiltersStore(
    (state) => state.selectedSellerOptions,
  )
  const selectedSortOption = useProductFiltersStore(
    (state) => state.selectedSortOption,
  )
  const ratingFilter = useProductFiltersStore((state) => state.ratingFilter)
  const searchQuery = useProductFiltersStore((state) => state.searchQuery)
  const setFilters = useProductFiltersStore((state) => state.setFilters)
  const resetFilters = useProductFiltersStore((state) => state.resetFilters)
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false)
  const priceFilter = usePriceFilter()
  const isDesktop = useMediaQuery('(min-width: 1100px)', {
    initializeWithValue: false,
  })
  const isMobileDrawerVisible = isMobileFilterOpen && !isDesktop
  const closeMobileFilter = useCallback(() => setIsMobileFilterOpen(false), [])
  const previousProductSize = useRef<number | null>(null)
  const isWideScreen = useMediaQuery('(min-width: 1440px)')
  const productSize = isWideScreen
    ? CATALOG_PAGE_SIZE_WIDE
    : CATALOG_PAGE_SIZE_DEFAULT

  const limitedRead = useRef<CatalogError | null>(null)
  const { data, error, isLoading, isValidating, mutate, size, setSize } =
    useSWRInfinite<IProductsList, CatalogError>(
      (pageIndex: number, previousData: IProductsList) => {
        if (previousData && previousData.totalPages - 1 === previousData.page) {
          return null
        }

        return buildCatalogProductsPath({
          brandOptions: selectedBrandOptions,
          fromPriceFilter,
          pageIndex,
          productSize,
          ratingFilter,
          searchQuery,
          sellerOptions: selectedSellerOptions,
          sortOption: selectedSortOption,
          toPriceFilter,
        })
      },
      async (key: string) => {
        // Focus, reconnect and pagination must also respect the last rate limit.
        const previous = limitedRead.current

        if (previous?.retryAt && previous.retryAt > Date.now()) throw previous
        try {
          return await getAllProducts(key)
        } catch (err) {
          if (isAxiosError(err) && err.response?.status === 429) {
            const delay = getRetryAfterDelayMs(
              err.response.headers?.['retry-after'],
            )
            const retryAt = Math.max(
              Date.now() + delay,
              limitedRead.current?.retryAt ?? 0,
            )

            limitedRead.current = Object.assign(err, { retryAt })
          }
          throw err
        }
      },
      {
        initialSize: 1,
        onErrorRetry: (
          retryError,
          _key,
          _config,
          revalidate,
          { retryCount },
        ) => {
          const status = retryError?.response?.status

          // The API interceptor already owns the single rate-limit retry.
          if (status && status >= 400 && status < 500) return
          if (retryCount >= 3) return

          setTimeout(() => {
            void revalidate({ retryCount })
          }, 5000)
        },
      },
    )

  const totalPages = data?.[0]?.totalPages ?? 0
  const products = flattenProductPages(data)
  const loadedPages = data?.length ?? 0
  const hasNextPage = loadedPages < totalPages
  const isWaitingForNextPage = loadedPages > 0 && size > loadedPages
  const isFetchingNextPage = isWaitingForNextPage && isValidating
  const loadMoreError = isWaitingForNextPage && !isValidating && Boolean(error)
  const limited = error?.response?.status === 429

  useEffect(() => {
    if (previousProductSize.current === null) {
      previousProductSize.current = productSize

      return
    }

    if (previousProductSize.current !== productSize) {
      previousProductSize.current = productSize
      void setSize(1)
    }
  }, [productSize, setSize])

  useEffect(() => {
    if (isDesktop) closeMobileFilter()
  }, [isDesktop, closeMobileFilter])

  const hasPriceFilter = fromPriceFilter !== '' || toPriceFilter !== ''
  const priceChipLabel =
    fromPriceFilter && toPriceFilter
      ? `$${fromPriceFilter} – $${toPriceFilter}`
      : fromPriceFilter
        ? `From $${fromPriceFilter}`
        : `Up to $${toPriceFilter}`
  const hasActiveChips =
    Boolean(searchQuery) ||
    selectedBrandOptions.length > 0 ||
    selectedSellerOptions.length > 0 ||
    hasPriceFilter ||
    Boolean(ratingFilter)

  const handleLoadMore = (): void => {
    void setSize(loadedPages + 1)
  }

  return (
    <section
      id="catalog"
      className={twMerge(
        'mx-4 mt-2 mb-4 scroll-mt-[120px] text-center min-[1124px]:mt-4',
      )}
    >
      <div
        className={
          'mx-auto flex max-w-[716px] flex-col items-center text-left min-[1100px]:max-w-[1014px] min-[1440px]:max-w-[1384px]'
        }
      >
        <div className="sticky top-[56px] z-20 mb-6 w-full bg-[#F8F7F4] pt-3 pb-3 shadow-[0_1px_0_0_rgba(0,0,0,0.06)]">
          <CatalogToolbar
            isMobileFilterOpen={isMobileDrawerVisible}
            onSelectSortOption={(selectedOption) =>
              setFilters({ selectedSortOption: selectedOption })
            }
            onToggleMobileFilter={() =>
              setIsMobileFilterOpen((previous) => !previous)
            }
            searchQuery={searchQuery}
            selectedSortOption={selectedSortOption}
            totalProducts={data?.[0]?.totalElements}
          />

          {hasActiveChips && (
            <ActiveFilterChips
              hasPriceFilter={hasPriceFilter}
              priceChipLabel={priceChipLabel}
              ratingFilter={ratingFilter}
              searchQuery={searchQuery}
              selectedBrandOptions={selectedBrandOptions}
              selectedSellerOptions={selectedSellerOptions}
              updateFilters={setFilters}
            />
          )}
        </div>

        <div className="flex w-full justify-center gap-x-8">
          {!isMobileDrawerVisible && (
            <FilterSidebar className="sticky top-[120px] hidden max-h-[calc(100vh-140px)] self-start overflow-y-auto min-[1100px]:block">
              <Filters
                brands={brands}
                sellers={sellers}
                priceFilter={priceFilter}
              />
            </FilterSidebar>
          )}
          {isMobileDrawerVisible && (
            <MobileFilterSidebar
              id="mobile-filter-sidebar"
              onClose={closeMobileFilter}
            >
              <Filters
                brands={brands}
                sellers={sellers}
                priceFilter={priceFilter}
              />
            </MobileFilterSidebar>
          )}
          {limited && !loadedPages ? (
            <ProductReadError
              retryAt={error.retryAt}
              busy={isValidating}
              onRetry={() => {
                void mutate().catch(() => {})
              }}
            />
          ) : (
            <ProductList
              products={products}
              error={error}
              isLoading={isLoading}
              isRetrying={isValidating}
              searchQuery={searchQuery}
              onResetFilters={resetFilters}
              onRetry={() => {
                void mutate().catch(() => {})
              }}
              onSuggestionClick={(query) => setFilters({ searchQuery: query })}
              onPriceSuggestionClick={() => {
                resetFilters()
                setFilters({
                  searchQuery: '',
                  fromPriceFilter: '',
                  toPriceFilter: '20',
                })
              }}
            />
          )}
        </div>

        {limited && loadMoreError ? (
          <ProductReadError
            more
            retryAt={error.retryAt}
            busy={isValidating}
            onRetry={handleLoadMore}
          />
        ) : (
          <LoadMoreControl
            isFetchingNextPage={isFetchingNextPage}
            isVisible={hasNextPage && !isFetchingNextPage}
            loadMoreError={loadMoreError}
            onLoadMore={handleLoadMore}
          />
        )}
        <ScrollUpBtn />
      </div>
    </section>
  )
}

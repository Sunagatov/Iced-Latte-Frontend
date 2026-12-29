'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  ChangeEvent,
  KeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from 'react'
import { useProductFiltersStore } from '@/features/products/store'
import {
  deleteRecentSearch,
  getRecentSearches,
  saveRecentSearch,
} from '@/features/products/utils/productSearchHistory'
import { useProductSuggestions } from './useProductSuggestions'

type UseSearchBarOptions = {
  onBlur?: () => void
}

export function useSearchBar({ onBlur }: UseSearchBarOptions = {}) {
  const searchQuery = useProductFiltersStore((state) => state.searchQuery)
  const setFilters = useProductFiltersStore((state) => state.setFilters)
  const [inputValue, setInputValue] = useState(searchQuery)
  const [recent, setRecent] = useState<string[]>([])
  const [isOpen, setIsOpen] = useState(false)
  const [activeIdx, setActiveIdx] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const suggestions = useProductSuggestions(isOpen ? inputValue : '')

  useEffect(() => {
    setInputValue(searchQuery)
  }, [searchQuery])

  useEffect(() => {
    function handleClickOutside(event: MouseEvent): void {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false)
        setActiveIdx(-1)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)

    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  useEffect(() => {
    return () => {
      if (blurTimerRef.current) {
        clearTimeout(blurTimerRef.current)
      }
    }
  }, [])

  const runSearch = useCallback(
    (query: string): void => {
      const trimmedQuery = query.trim()

      setFilters({ searchQuery: trimmedQuery })
      setInputValue(trimmedQuery)
      setIsOpen(false)
      setActiveIdx(-1)

      if (trimmedQuery) {
        saveRecentSearch(trimmedQuery)
        setRecent(getRecentSearches())
      }

      document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' })
    },
    [setFilters],
  )

  const handleFocus = (): void => {
    setRecent(getRecentSearches())
    setIsOpen(true)
  }

  const handleBlur = (): void => {
    if (blurTimerRef.current) {
      clearTimeout(blurTimerRef.current)
    }

    blurTimerRef.current = setTimeout(() => {
      blurTimerRef.current = null
      if (!containerRef.current?.contains(document.activeElement)) {
        onBlur?.()
      }
    }, 150)
  }

  const handleChange = (event: ChangeEvent<HTMLInputElement>): void => {
    setInputValue(event.target.value)
    setIsOpen(true)
    setActiveIdx(-1)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    const items = inputValue.trim() ? suggestions : recent

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIdx((index) => Math.min(index + 1, items.length - 1))

      return
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIdx((index) => Math.max(index - 1, -1))

      return
    }

    if (event.key === 'Enter') {
      event.preventDefault()

      if (activeIdx >= 0 && inputValue.trim() && suggestions[activeIdx]) {
        runSearch(suggestions[activeIdx].name)

        return
      }

      if (activeIdx >= 0 && !inputValue.trim() && recent[activeIdx]) {
        runSearch(recent[activeIdx])

        return
      }

      runSearch(inputValue)

      return
    }

    if (event.key === 'Escape') {
      setIsOpen(false)
      setActiveIdx(-1)
      inputRef.current?.blur()
    }
  }

  const handleClear = (): void => {
    setActiveIdx(-1)
    setInputValue('')
    setFilters({ searchQuery: '' })
    setIsOpen(false)
    inputRef.current?.focus()
  }

  const deleteRecentQuery = (event: ReactMouseEvent, query: string): void => {
    event.stopPropagation()
    setActiveIdx(-1)
    deleteRecentSearch(query)
    setRecent(getRecentSearches())
  }

  const showRecent = isOpen && !inputValue.trim() && recent.length > 0
  const showSuggestions =
    isOpen && inputValue.trim().length > 0 && suggestions.length > 0

  return {
    activeIdx,
    containerRef,
    deleteRecentQuery,
    handleBlur,
    handleChange,
    handleClear,
    handleFocus,
    handleKeyDown,
    inputRef,
    inputValue,
    isDropdownOpen: showRecent || showSuggestions,
    recent,
    runSearch,
    setActiveIdx,
    showRecent,
    showSuggestions,
    suggestions,
  }
}

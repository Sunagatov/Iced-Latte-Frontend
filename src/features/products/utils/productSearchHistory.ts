import {
  readOptionalItem,
  writeOptionalItem,
} from '@/shared/utils/optionalStorage'

const RECENT_KEY = 'il_recent_searches'
const MAX_RECENT = 5

export const MAX_SEARCH_LENGTH = 200

export function getRecentSearches(): string[] {
  try {
    const parsed: unknown = JSON.parse(readOptionalItem(RECENT_KEY) ?? '[]')

    if (!Array.isArray(parsed)) return []

    const recent = new Set<string>()

    for (const item of parsed) {
      if (typeof item !== 'string') continue
      const query = item.trim()

      if (query && query.length <= MAX_SEARCH_LENGTH) recent.add(query)
      if (recent.size === MAX_RECENT) break
    }

    return [...recent]
  } catch {
    return []
  }
}

export function saveRecentSearch(query: string): void {
  const previous = getRecentSearches().filter((item) => item !== query)

  writeOptionalItem(
    RECENT_KEY,
    JSON.stringify([query, ...previous].slice(0, MAX_RECENT)),
  )
}

export function deleteRecentSearch(query: string): void {
  const remaining = getRecentSearches().filter((item) => item !== query)

  writeOptionalItem(RECENT_KEY, JSON.stringify(remaining))
}

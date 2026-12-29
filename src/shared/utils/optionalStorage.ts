// For disposable browser preferences only. Pending writes must surface storage failures.
export function readOptionalItem(key: string): string | null | undefined {
  try {
    return window.localStorage.getItem(key)
  } catch {
    // Distinguish denied access from an absent key (null).
    return undefined
  }
}

export function writeOptionalItem(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value)

    return true
  } catch {
    return false
  }
}

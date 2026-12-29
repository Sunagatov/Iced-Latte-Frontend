import {
  deleteRecentSearch,
  getRecentSearches,
  saveRecentSearch,
} from './productSearchHistory'

describe('recent searches', () => {
  afterEach(() => {
    jest.restoreAllMocks()
    localStorage.clear()
  })

  it('keeps five unique valid searches with the newest first', () => {
    localStorage.setItem(
      'il_recent_searches',
      JSON.stringify([
        null,
        '  ',
        'tea',
        'tea',
        'a'.repeat(201),
        'a',
        'b',
        'c',
        'd',
        'e',
      ]),
    )
    expect(getRecentSearches()).toEqual(['tea', 'a', 'b', 'c', 'd'])
    saveRecentSearch('c')
    expect(getRecentSearches()).toEqual(['c', 'tea', 'a', 'b', 'd'])
    deleteRecentSearch('tea')
    expect(getRecentSearches()).toEqual(['c', 'a', 'b', 'd'])
  })

  it('keeps storage write failures out of search and deletion', () => {
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('No space', 'QuotaExceededError')
    })
    expect(() => saveRecentSearch('latte')).not.toThrow()
    expect(() => deleteRecentSearch('latte')).not.toThrow()
  })
})

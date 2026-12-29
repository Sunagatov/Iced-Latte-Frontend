import {
  getSessionId,
  generateTraceId,
} from '@/shared/auth/sessionTracing'

describe('getSessionId', () => {
  beforeEach(() => localStorage.clear())

  it('generates and stores a session id', () => {
    const id = getSessionId()

    expect(id).toBeTruthy()
    expect(localStorage.getItem('il_session_id')).toBe(id)
  })

  it('returns the same id on subsequent calls', () => {
    expect(getSessionId()).toBe(getSessionId())
  })
})

describe('generateTraceId', () => {
  it('returns a non-empty string', () => {
    expect(generateTraceId()).toBeTruthy()
  })

  it('returns unique values', () => {
    expect(generateTraceId()).not.toBe(generateTraceId())
  })
})

describe('session tracing without persistent storage', () => {
  afterEach(() => jest.restoreAllMocks())

  it.each(['getItem', 'setItem'] as const)(
    'keeps requests working if %s is denied',
    (operation) => {
      localStorage.clear()
      jest.spyOn(Storage.prototype, operation).mockImplementation(() => {
        throw new DOMException('Storage unavailable', 'SecurityError')
      })

      const id = getSessionId()

      expect(id).toBeTruthy()
      expect(getSessionId()).toBe(id)
    },
  )
})

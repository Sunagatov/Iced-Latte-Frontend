import { webcrypto } from 'node:crypto'
import { renderHook, act, waitFor } from '@testing-library/react'
import { AxiosError } from 'axios'
import type * as React from 'react'
import { useCheckoutForm } from '@/features/checkout/useCheckoutForm'
import * as paymentApi from '@/features/payment/paymentApi'
import { useAddressStore } from '@/features/addresses/store'
import { useCartStore } from '@/features/cart/public'
import { useAuthStore } from '@/features/auth/public'
import { redirectToHostedCheckout } from '@/features/checkout/redirect'

let mockCheckoutTurnstileEnabled = false

jest.mock('@/features/payment/paymentApi')
jest.mock('@/features/checkout/redirect')
jest.mock('@/features/payment/config', () => ({
  get checkoutTurnstileEnabled() {
    return mockCheckoutTurnstileEnabled
  },
  hostedCheckoutEnabled: true,
  getCheckoutErrorMessage: () => 'Checkout failed with backend detail',
  getCheckoutUnavailableMessage: () => 'Checkout unavailable',
}))

const mockedPaymentApi = jest.mocked(paymentApi)
const mockedRedirectToHostedCheckout = jest.mocked(redirectToHostedCheckout)

function mockSubmitEvent() {
  return {
    preventDefault: jest.fn(),
  } as unknown as React.SyntheticEvent<HTMLFormElement>
}

function renderManualCheckout() {
  const view = renderHook(() => useCheckoutForm())

  act(() => view.result.current.setAddressMode('new'))

  return view
}

describe('useCheckoutForm', () => {
  beforeAll(() => {
    Object.defineProperty(crypto, 'subtle', { configurable: true, value: webcrypto.subtle })
  })

  beforeEach(() => {
    sessionStorage.clear()
    jest.clearAllMocks()
    useAddressStore.getState().reset()
    mockCheckoutTurnstileEnabled = false

    useAuthStore.setState({
      status: 'authenticated',
      userData: {
        id: 'u1',
        firstName: 'Test',
        lastName: 'User',
        email: 'test@example.com',
        address: {
          country: 'UK',
          city: 'London',
          line: '123 Main St',
          postcode: 'SW1A 1AA',
        },
      } as never,
      isLoggedIn: true,
    })
    useCartStore.setState({
      tempItems: [
        {
          id: 'ci1',
          productInfo: { id: 'p1', name: 'Coffee', price: 10 },
          productQuantity: 1,
        },
      ] as never,
      count: 1,
      totalPrice: 10,
    })
  })

  it('never silently submits the profile address while saved addresses are unresolved', async () => {
    const { result } = renderHook(() => useCheckoutForm())

    await act(async () => result.current.handleSubmit(mockSubmitEvent()))
    expect(mockedPaymentApi.createCheckout).not.toHaveBeenCalled()
    act(() => result.current.setAddressMode('saved'))
    await act(async () => result.current.handleSubmit(mockSubmitEvent()))
    expect(mockedPaymentApi.createCheckout).not.toHaveBeenCalled()
  })

  it('uses a confirmed saved address by ID and refuses a stale selection', async () => {
    const saved = { id: 'home', label: 'Home', isDefault: true, line: 'Test', city: 'Test', postcode: 'TEST', country: 'UK' }

    mockedPaymentApi.createCheckout.mockResolvedValue({
      orderId: 'o1', stripeSessionId: 'cs_test', checkoutUrl: 'https://checkout.stripe.com/test',
    })
    useAddressStore.setState({ addresses: [saved] })
    const { result } = renderHook(() => useCheckoutForm())

    act(() => {
      result.current.setAddressMode('saved')
      result.current.setSelectedAddress(saved)
    })
    await act(async () => result.current.handleSubmit(mockSubmitEvent()))
    const [payload] = mockedPaymentApi.createCheckout.mock.calls[0]

    expect(payload.deliveryAddressId).toBe('home')
    expect(payload).not.toHaveProperty('address')
    act(() => useAddressStore.setState({ addresses: [] }))
    await act(async () => result.current.handleSubmit(mockSubmitEvent()))
    expect(mockedPaymentApi.createCheckout).toHaveBeenCalledTimes(1)
  })

  it('calls createCheckout with correct payload on submit', async () => {
    mockedPaymentApi.createCheckout.mockResolvedValue({
      orderId: 'o1',
      stripeSessionId: 'cs_test',
      checkoutUrl: 'https://checkout.stripe.com/test',
    })

    const { result } = renderManualCheckout()

    await act(async () => {
      await result.current.handleSubmit(mockSubmitEvent())
    })

    expect(mockedPaymentApi.createCheckout).toHaveBeenCalledTimes(1)
    expect(mockedPaymentApi.createCheckout).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientName: 'Test',
        recipientSurname: 'User',
      }),
      expect.any(String),
    )
    expect(mockedRedirectToHostedCheckout).toHaveBeenCalledWith(
      'https://checkout.stripe.com/test',
    )
  })

  it('resets private form and address selection for a different UUID even with the same email', () => {
    const { result } = renderManualCheckout()

    act(() => result.current.setSelectedAddress({ id: 'address-old', city: 'Private city' } as never))
    act(() => useAuthStore.getState().setAuthenticated({
      ...useAuthStore.getState().userData!, id: 'another-account', firstName: 'Other person',
    }))
    expect(result.current.selectedAddress).toBeNull()
    expect(result.current.form.recipientName).toBe('Other person')
  })

  it('does not apply a checkout failure from the previous account to the new form', async () => {
    let reject!: (error: Error) => void

    mockedPaymentApi.createCheckout.mockReturnValueOnce(new Promise((_resolve, fail) => { reject = fail }))
    const { result } = renderManualCheckout()
    let pending!: Promise<void>

    act(() => { pending = result.current.handleSubmit(mockSubmitEvent()) })
    await waitFor(() => expect(mockedPaymentApi.createCheckout).toHaveBeenCalledTimes(1))
    act(() => useAuthStore.getState().setAuthenticated({
      ...useAuthStore.getState().userData!, id: 'u2', email: 'new@example.invalid',
    }))
    await act(async () => { reject(new Error('old request failed')); await pending })
    expect(result.current.error).toBe('')
  })

  it('keeps the new account request locked when an old request finishes', async () => {
    const complete: Array<(value: Awaited<ReturnType<typeof paymentApi.createCheckout>>) => void> = []

    mockedPaymentApi.createCheckout.mockImplementation(() => new Promise(resolve => { complete.push(resolve) }))
    const { result } = renderManualCheckout()
    let old!: Promise<void>
    let current!: Promise<void>

    act(() => { old = result.current.handleSubmit(mockSubmitEvent()) })
    await waitFor(() => expect(mockedPaymentApi.createCheckout).toHaveBeenCalledTimes(1))
    act(() => useAuthStore.getState().setAuthenticated({ ...useAuthStore.getState().userData!, id: 'new-account' }))
    act(() => result.current.setAddressMode('new'))
    act(() => { current = result.current.handleSubmit(mockSubmitEvent()) })
    await waitFor(() => expect(mockedPaymentApi.createCheckout).toHaveBeenCalledTimes(2))
    expect(mockedPaymentApi.createCheckout).toHaveBeenCalledTimes(2)
    const response = { orderId: 'o1', stripeSessionId: 'cs_test', checkoutUrl: 'https://checkout.stripe.com/test' }

    await act(async () => { complete[0](response); await old })
    expect(result.current.loading).toBe(true)
    expect(mockedRedirectToHostedCheckout).not.toHaveBeenCalled()
    await act(async () => { await result.current.handleSubmit(mockSubmitEvent()) })
    expect(mockedPaymentApi.createCheckout).toHaveBeenCalledTimes(2)
    await act(async () => { complete[1](response); await current })
    expect(result.current.loading).toBe(false)
    expect(mockedRedirectToHostedCheckout).toHaveBeenCalledTimes(1)
  })

  it('does not redirect to checkout after its form unmounts', async () => {
    let complete!: (value: Awaited<ReturnType<typeof paymentApi.createCheckout>>) => void

    mockedPaymentApi.createCheckout.mockReturnValueOnce(new Promise(resolve => { complete = resolve }))
    const { result, unmount } = renderManualCheckout()
    let pending!: Promise<void>

    act(() => { pending = result.current.handleSubmit(mockSubmitEvent()) })
    await waitFor(() => expect(mockedPaymentApi.createCheckout).toHaveBeenCalledTimes(1))
    unmount()
    await act(async () => { complete({ orderId: 'o1', stripeSessionId: 'cs_test', checkoutUrl: 'https://checkout.stripe.com/test' }); await pending })
    expect(mockedRedirectToHostedCheckout).not.toHaveBeenCalled()
  })

  it('does not create a checkout until the signed-in session is confirmed', async () => {
    useAuthStore.getState().setLoading()
    const { result } = renderManualCheckout()

    await act(async () => { await result.current.handleSubmit(mockSubmitEvent()) })
    expect(mockedPaymentApi.createCheckout).not.toHaveBeenCalled()
    expect(result.current.error).toMatch(/signed-in session/)
  })

  it('includes Turnstile token when checkout Turnstile is enabled', async () => {
    mockCheckoutTurnstileEnabled = true
    mockedPaymentApi.createCheckout.mockResolvedValue({
      orderId: 'o1',
      stripeSessionId: 'cs_test',
      checkoutUrl: 'https://checkout.stripe.com/test',
    })

    const { result } = renderManualCheckout()

    act(() => {
      result.current.handleTurnstileVerify('turnstile-token')
    })

    await act(async () => {
      await result.current.handleSubmit(mockSubmitEvent())
    })

    expect(mockedPaymentApi.createCheckout).toHaveBeenCalledWith(
      expect.objectContaining({ turnstileToken: 'turnstile-token' }),
      expect.any(String),
    )
  })

  it('does not submit checkout when Turnstile is enabled and token is missing', async () => {
    mockCheckoutTurnstileEnabled = true

    const { result } = renderManualCheckout()

    await act(async () => {
      await result.current.handleSubmit(mockSubmitEvent())
    })

    expect(mockedPaymentApi.createCheckout).not.toHaveBeenCalled()
    expect(result.current.error).toBe(
      'Please complete verification before placing your order.',
    )
  })

  it('clears missing Turnstile error after verification succeeds', async () => {
    mockCheckoutTurnstileEnabled = true

    const { result } = renderManualCheckout()

    await act(async () => {
      await result.current.handleSubmit(mockSubmitEvent())
    })

    expect(result.current.error).toBe(
      'Please complete verification before placing your order.',
    )

    act(() => {
      result.current.handleTurnstileVerify('turnstile-token')
    })

    expect(result.current.error).toBe('')
  })

  it('trims recipient and address fields before submitting checkout', async () => {
    mockedPaymentApi.createCheckout.mockResolvedValue({
      orderId: 'o1',
      stripeSessionId: 'cs_test',
      checkoutUrl: 'https://checkout.stripe.com/test',
    })

    useAuthStore.setState({
      status: 'authenticated',
      userData: {
        id: 'u1',
        firstName: ' Test ',
        lastName: ' User ',
        email: 'test@example.com',
        address: {
          country: ' UK ',
          city: ' London ',
          line: ' 123 Main St ',
          postcode: ' SW1A 1AA ',
        },
      } as never,
      isLoggedIn: true,
    })

    const { result } = renderManualCheckout()

    await act(async () => {
      await result.current.handleSubmit(mockSubmitEvent())
    })

    expect(mockedPaymentApi.createCheckout).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientName: 'Test',
        recipientSurname: 'User',
        address: {
          country: 'UK',
          city: 'London',
          line: '123 Main St',
          postcode: 'SW1A 1AA',
        },
      }),
      expect.any(String),
    )
  })

  it('does not submit whitespace-only required checkout fields', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      userData: {
        id: 'u1',
        firstName: ' ',
        lastName: 'User',
        email: 'test@example.com',
        address: {
          country: 'UK',
          city: 'London',
          line: ' ',
          postcode: 'SW1A 1AA',
        },
      } as never,
      isLoggedIn: true,
    })

    const { result } = renderManualCheckout()

    await act(async () => {
      await result.current.handleSubmit(mockSubmitEvent())
    })

    expect(mockedPaymentApi.createCheckout).not.toHaveBeenCalled()
    expect(result.current.error).toBe(
      'Please complete all required checkout fields.',
    )
  })

  it('sends Idempotency-Key in UUID format', async () => {
    mockedPaymentApi.createCheckout.mockResolvedValue({
      orderId: 'o1',
      stripeSessionId: 'cs_test',
      checkoutUrl: 'https://checkout.stripe.com/test',
    })

    const { result } = renderManualCheckout()

    await act(async () => {
      await result.current.handleSubmit(mockSubmitEvent())
    })

    const idempotencyKey = mockedPaymentApi.createCheckout.mock.calls[0][1]

    expect(idempotencyKey).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    )
  })

  it('ignores duplicate submissions while checkout creation is in flight', async () => {
    let resolveCheckout!: (value: {
      orderId: string
      stripeSessionId: string
      checkoutUrl: string
    }) => void

    mockedPaymentApi.createCheckout.mockReturnValue(
      new Promise((resolve) => {
        resolveCheckout = resolve
      }),
    )

    const { result } = renderManualCheckout()

    await act(async () => {
      void result.current.handleSubmit(mockSubmitEvent())
      await result.current.handleSubmit(mockSubmitEvent())
    })

    await waitFor(() => expect(mockedPaymentApi.createCheckout).toHaveBeenCalledTimes(1))

    await act(async () => {
      resolveCheckout({
        orderId: 'o1',
        stripeSessionId: 'cs_test',
        checkoutUrl: 'https://checkout.stripe.com/test',
      })
    })
  })

  it('does not reset cart on submit (cart cleared only after payment confirmation)', async () => {
    mockedPaymentApi.createCheckout.mockResolvedValue({
      orderId: 'o1',
      stripeSessionId: 'cs_test',
      checkoutUrl: 'https://checkout.stripe.com/test',
    })

    const { result } = renderManualCheckout()

    await act(async () => {
      await result.current.handleSubmit(mockSubmitEvent())
    })

    expect(useCartStore.getState().count).toBe(1)
  })

  it('recovers a lost response across reload without storing delivery details or verification tokens', async () => {
    mockCheckoutTurnstileEnabled = true
    useAuthStore.setState({ accountVersion: 7 })
    mockedPaymentApi.createCheckout.mockRejectedValueOnce(new Error('Lost response')).mockResolvedValue({
      orderId: 'o1', stripeSessionId: 'cs_test', checkoutUrl: 'https://checkout.stripe.com/test',
    })
    const first = renderManualCheckout()

    act(() => first.result.current.handleTurnstileVerify('test-challenge'))
    await act(async () => first.result.current.handleSubmit(mockSubmitEvent()))
    const key = mockedPaymentApi.createCheckout.mock.calls[0][1]

    expect(JSON.stringify(sessionStorage)).toContain(key)
    expect(JSON.stringify(sessionStorage)).not.toMatch(/London|123 Main St|test-challenge|Test|example.com|SW1A/)
    first.unmount()
    useAuthStore.setState({ accountVersion: 0 })
    const second = renderManualCheckout()

    expect(mockedPaymentApi.createCheckout).toHaveBeenCalledTimes(1)
    act(() => second.result.current.handleTurnstileVerify('renewed'))
    await act(async () => second.result.current.handleSubmit(mockSubmitEvent()))
    expect(mockedPaymentApi.createCheckout.mock.calls[1][1]).toBe(key)
    expect(JSON.stringify(sessionStorage)).not.toContain(key)
  })

  it('does not send a request when the session changes before the intent is ready', async () => {
    const { result } = renderManualCheckout()

    await act(async () => {
      const preparing = result.current.handleSubmit(mockSubmitEvent())

      useAuthStore.getState().setAnonymous()
      await preparing
    })
    expect(mockedPaymentApi.createCheckout).not.toHaveBeenCalled()
    expect(sessionStorage).toHaveLength(0)
  })

  it('keeps the original key if verification fails on a retry after an uncertain write', async () => {
    mockCheckoutTurnstileEnabled = true
    mockedPaymentApi.createCheckout.mockRejectedValueOnce(new Error('Lost response'))
      .mockRejectedValueOnce(new AxiosError('Verification failed', undefined, undefined, undefined, {
        status: 400, data: { type: 'https://iced-latte.local/problems/turnstile-failed' },
      } as never))
      .mockResolvedValueOnce({ orderId: 'o1', stripeSessionId: 'cs_test', checkoutUrl: 'https://checkout.stripe.com/test' })
    const { result } = renderManualCheckout()

    for (const token of ['first', 'expired', 'fresh']) {
      act(() => result.current.handleTurnstileVerify(token))
      await act(async () => result.current.handleSubmit(mockSubmitEvent()))
    }
    const calls = mockedPaymentApi.createCheckout.mock.calls

    expect(calls).toHaveLength(3)
    expect(new Set(calls.map(([, key]) => key)).size).toBe(1)
  })

  it('retains the in-memory retry key when session storage is unavailable', async () => {
    const blocked = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Storage disabled', 'SecurityError')
    })

    try {
      mockedPaymentApi.createCheckout.mockRejectedValue(new Error('Lost response'))
      const { result } = renderManualCheckout()

      await act(async () => result.current.handleSubmit(mockSubmitEvent()))
      await act(async () => result.current.handleSubmit(mockSubmitEvent()))
      const calls = mockedPaymentApi.createCheckout.mock.calls

      expect(calls).toHaveLength(2)
      expect(calls[1][1]).toBe(calls[0][1])
    } finally {
      blocked.mockRestore()
    }
  })

  it.each(['network', 'server', 'conflict'])('reuses the checkout key after an uncertain %s failure', async (failure) => {
    const error = failure === 'network' ? new Error('Response lost') : new AxiosError(
      'Checkout failed', undefined, undefined, undefined,
      { status: failure === 'conflict' ? 409 : 500 } as never,
    )

    mockedPaymentApi.createCheckout.mockRejectedValueOnce(error).mockResolvedValueOnce({
      orderId: 'o1', stripeSessionId: 'cs_test', checkoutUrl: 'https://checkout.stripe.com/test',
    })
    const { result } = renderManualCheckout()

    await act(async () => { await result.current.handleSubmit(mockSubmitEvent()) })
    await act(async () => { await result.current.handleSubmit(mockSubmitEvent()) })

    expect(mockedPaymentApi.createCheckout).toHaveBeenCalledTimes(2)
    expect(mockedPaymentApi.createCheckout.mock.calls[1][1]).toBe(
      mockedPaymentApi.createCheckout.mock.calls[0][1],
    )
  })

  it('keeps the same checkout key when only the verification token changes', async () => {
    mockCheckoutTurnstileEnabled = true
    mockedPaymentApi.createCheckout.mockRejectedValue(new Error('Response lost'))
    const { result } = renderManualCheckout()

    act(() => result.current.handleTurnstileVerify('first-token'))
    await act(async () => { await result.current.handleSubmit(mockSubmitEvent()) })
    act(() => result.current.handleTurnstileVerify('renewed-token'))
    await act(async () => { await result.current.handleSubmit(mockSubmitEvent()) })

    expect(mockedPaymentApi.createCheckout.mock.calls[1][1]).toBe(
      mockedPaymentApi.createCheckout.mock.calls[0][1],
    )
    expect(mockedPaymentApi.createCheckout.mock.calls[1][0].turnstileToken).toBe('renewed-token')
  })

  it.each(['recipient', 'cart', 'account', 'validation'])('uses a new key after changing %s', async (change) => {
    mockedPaymentApi.createCheckout.mockRejectedValue(change === 'validation'
      ? new AxiosError('Expired session', undefined, undefined, undefined, { status: 400 } as never)
      : new Error('Response lost'))
    const { result } = renderManualCheckout()

    await act(async () => { await result.current.handleSubmit(mockSubmitEvent()) })

    act(() => {
      if (change === 'recipient') {
        result.current.updateField('recipientName')({ target: { value: 'New name' } } as never)
      } else if (change === 'cart') {
        useCartStore.setState({ tempItems: useCartStore.getState().tempItems.map(
          item => ({ ...item, productQuantity: 2 }),
        ) })
      } else if (change === 'account') {
        useAuthStore.getState().setAuthenticated({
          ...useAuthStore.getState().userData!, id: 'u2', email: 'other@example.com',
        })
      }
    })
    if (change === 'account') {
      expect(result.current.addressMode).toBe('loading')
      act(() => result.current.setAddressMode('new'))
    }
    await act(async () => { await result.current.handleSubmit(mockSubmitEvent()) })

    expect(mockedPaymentApi.createCheckout).toHaveBeenCalledTimes(2)
    expect(mockedPaymentApi.createCheckout.mock.calls[1][1]).not.toBe(
      mockedPaymentApi.createCheckout.mock.calls[0][1],
    )
  })
})

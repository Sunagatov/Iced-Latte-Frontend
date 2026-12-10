'use client'

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type SyntheticEvent,
} from 'react'
import { useAuthStore } from '@/features/auth/public'
import { captureAccountScope, useAccountScopeKey } from '@/features/auth/accountScope'
import axios from 'axios'
import { useAddressStore } from '@/features/addresses/store'
import { useCartStore } from '@/features/cart/public'
import {
  buildGoogleAnalyticsItems,
  trackGoogleAnalyticsEvent,
} from '@/shared/analytics/googleAnalytics'
import {
  createCheckout,
  checkoutTurnstileEnabled,
  getCheckoutErrorMessage,
  getCheckoutUnavailableMessage,
  hostedCheckoutEnabled,
} from '@/features/payment/public'
import type { DeliveryAddress } from '@/features/addresses/public'
import type {
  CheckoutAddressMode,
  CheckoutAddressSelection,
  CheckoutFormValues,
} from '@/features/checkout/checkoutTypes'
import { redirectToHostedCheckout } from '@/features/checkout/redirect'
import type { TurnstileInstance } from '@marsidev/react-turnstile'

function getInitialFormValues(): CheckoutFormValues {
  const userData = useAuthStore.getState().userData

  return {
    recipientName: userData?.firstName ?? '',
    recipientSurname: userData?.lastName ?? '',
    recipientPhone: userData?.phoneNumber ?? '',
    country: userData?.address?.country ?? '',
    city: userData?.address?.city ?? '',
    line: userData?.address?.line ?? '',
    postcode: userData?.address?.postcode ?? '',
  }
}

function resolveShippingAddress(
  form: CheckoutFormValues,
  selectedAddress: DeliveryAddress | null,
): CheckoutAddressSelection['shippingAddress'] {
  if (selectedAddress) {
    return {
      country: selectedAddress.country,
      city: selectedAddress.city,
      line: selectedAddress.line,
      postcode: selectedAddress.postcode,
    }
  }

  return {
    country: form.country,
    city: form.city,
    line: form.line,
    postcode: form.postcode,
  }
}

function trimFormValues(form: CheckoutFormValues): CheckoutFormValues {
  return {
    recipientName: form.recipientName.trim(),
    recipientSurname: form.recipientSurname.trim(),
    recipientPhone: form.recipientPhone.trim(),
    country: form.country.trim(),
    city: form.city.trim(),
    line: form.line.trim(),
    postcode: form.postcode.trim(),
  }
}

function hasRequiredCheckoutFields(
  form: CheckoutFormValues,
  selectedAddress: DeliveryAddress | null,
): boolean {
  const hasRecipient = Boolean(form.recipientName && form.recipientSurname)

  if (selectedAddress) {
    return hasRecipient
  }

  return Boolean(
    hasRecipient && form.country && form.city && form.line && form.postcode,
  )
}

function getCheckoutPreflightError(hasItems: boolean, turnstileToken: string): string | null {
  if (!hostedCheckoutEnabled) return getCheckoutUnavailableMessage()
  if (!hasItems) return 'Your cart is empty. Add items before placing an order.'
  if (checkoutTurnstileEnabled && !turnstileToken)
    return 'Please complete verification before placing your order.'

  return null
}

export function useCheckoutForm() {
  const { status, userData } = useAuthStore()
  const accountKey = useAccountScopeKey()
  const hasSavedAddresses = useAddressStore(
    (state) => state.addresses.length > 0,
  )
  const { tempItems } = useCartStore()
  const [selectedAddress, setSelectedAddress] =
    useState<DeliveryAddress | null>(null)
  const [addressMode, setAddressMode] = useState<CheckoutAddressMode>('loading')
  const [form, setForm] = useState<CheckoutFormValues>(getInitialFormValues)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const turnstileRef = useRef<TurnstileInstance>(null)
  const checkoutInFlightRef = useRef<object | null>(null)
  const checkoutAttemptRef = useRef<{ fingerprint: string; key: string } | null>(null)
  const formAccount = useRef(accountKey)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
      checkoutInFlightRef.current = null
    }
  }, [])

  useEffect(() => {
    if (formAccount.current !== accountKey) {
      formAccount.current = accountKey
      checkoutInFlightRef.current = null
      checkoutAttemptRef.current = null
      setLoading(false)
      setForm(getInitialFormValues())
      setSelectedAddress(null)
      setAddressMode('loading')
      setError('')
      setTurnstileToken('')
      turnstileRef.current?.reset()

      return
    }
    if (!userData) {
      return
    }

    setForm((previous) => ({
      recipientName: previous.recipientName || userData.firstName || '',
      recipientSurname: previous.recipientSurname || userData.lastName || '',
      recipientPhone: previous.recipientPhone || userData.phoneNumber || '',
      country: previous.country || userData.address?.country || '',
      city: previous.city || userData.address?.city || '',
      line: previous.line || userData.address?.line || '',
      postcode: previous.postcode || userData.address?.postcode || '',
    }))
  }, [accountKey, userData])

  const updateField =
    (field: keyof CheckoutFormValues) =>
      (event: ChangeEvent<HTMLInputElement>) => {
        setForm((previous) => ({ ...previous, [field]: event.target.value }))
      }

  const handleSubmit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault()

    const account = captureAccountScope()

    if (useAuthStore.getState().status !== 'authenticated' || formAccount.current !== account.key) {
      setError('Please wait for your signed-in session before placing an order.')

      return
    }

    if (checkoutInFlightRef.current) {
      return
    }

    setError('')

    const preflightError = getCheckoutPreflightError(tempItems.length > 0, turnstileToken)

    if (preflightError) {
      setError(preflightError)

      return
    }

    const request = {}
    const current = () => mounted.current && account.isCurrent() && checkoutInFlightRef.current === request

    checkoutInFlightRef.current = request
    setLoading(true)

    try {
      const trimmedForm = trimFormValues(form)

      if (!hasRequiredCheckoutFields(trimmedForm, selectedAddress)) {
        setError('Please complete all required checkout fields.')

        return
      }

      const payload = {
        recipientName: trimmedForm.recipientName,
        recipientSurname: trimmedForm.recipientSurname,
        recipientPhone: trimmedForm.recipientPhone || undefined,
        ...(selectedAddress
          ? { deliveryAddressId: selectedAddress.id }
          : { address: resolveShippingAddress(trimmedForm, null) }),
      }
      // A lost response may follow a committed order. Retry that intent with
      // the same key, including after renewing an expired Turnstile token.
      const fingerprint = JSON.stringify({
        account: account.key,
        payload,
        items: tempItems.map((item) => ({
          id: item.productInfo.id,
          quantity: item.productQuantity,
          price: item.productInfo.price,
        })).sort((a, b) => a.id.localeCompare(b.id)),
      })

      if (checkoutAttemptRef.current?.fingerprint !== fingerprint) {
        checkoutAttemptRef.current = { fingerprint, key: crypto.randomUUID() }
      }

      trackGoogleAnalyticsEvent('begin_checkout', {
        currency: 'USD',
        value: tempItems.reduce(
          (sum, item) => sum + item.productInfo.price * item.productQuantity,
          0,
        ),
        items: buildGoogleAnalyticsItems(tempItems),
      })

      const checkout = await createCheckout(
        {
          ...payload,
          ...(checkoutTurnstileEnabled ? { turnstileToken } : {}),
        },
        checkoutAttemptRef.current.key,
      )

      // Redirect to Stripe Hosted Checkout; the backend webhook clears the cart
      // after payment confirmation.
      if (current()) redirectToHostedCheckout(checkout.checkoutUrl)
    } catch (error) {
      if (!current()) return
      // Validation errors (including an expired checkout session) explicitly
      // reject the attempt. Network errors and server failures remain uncertain.
      if (axios.isAxiosError(error) && [400, 422].includes(error.response?.status ?? 0)) {
        checkoutAttemptRef.current = null
      }
      setError(getCheckoutErrorMessage(error))
      setTurnstileToken('')
      turnstileRef.current?.reset()
    } finally {
      if (current()) {
        checkoutInFlightRef.current = null
        setLoading(false)
      }
    }
  }

  const handleTurnstileVerify = (token: string) => {
    setTurnstileToken(token)

    if (token) {
      setError('')
    }
  }

  return {
    addressMode,
    canEditManualAddress:
      addressMode === 'new' || (status !== 'loading' && !hasSavedAddresses),
    error: formAccount.current === accountKey ? error : '',
    checkoutTurnstileEnabled,
    form: formAccount.current === accountKey ? form : getInitialFormValues(),
    handleSubmit,
    hostedCheckoutEnabled,
    loading: formAccount.current === accountKey && loading,
    selectedAddress: formAccount.current === accountKey ? selectedAddress : null,
    setAddressMode,
    setSelectedAddress,
    handleTurnstileVerify,
    turnstileRef,
    updateField,
  }
}

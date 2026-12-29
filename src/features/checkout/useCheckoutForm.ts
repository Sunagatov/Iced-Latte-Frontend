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
import { useAddressStore } from '@/features/addresses/store'
import { useCartStore, type ICartItem } from '@/features/cart/public'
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
  CheckoutFormValues,
} from '@/features/checkout/checkoutTypes'
import { checkoutDigest, clearCheckoutAttempt, isCheckoutRejected, reserveCheckoutKey } from './checkoutAttempt'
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

function checkoutPayload(form: CheckoutFormValues, selectedAddress: DeliveryAddress | null) {
  const { country, city, line, postcode } = form

  return {
    recipientName: form.recipientName,
    recipientSurname: form.recipientSurname,
    recipientPhone: form.recipientPhone || undefined,
    ...(selectedAddress
      ? { deliveryAddressId: selectedAddress.id }
      : { address: { country, city, line, postcode } }),
  }
}

// The challenge token can change without changing the customer's order.
async function identifyCheckout(
  account: string | undefined,
  payload: ReturnType<typeof checkoutPayload>,
  items: ICartItem[],
) {
  const fingerprint = JSON.stringify({
    account,
    payload,
    items: items.map((item) => ({
      id: item.productInfo.id,
      quantity: item.productQuantity,
      price: item.productInfo.price,
    })).sort((a, b) => a.id.localeCompare(b.id)),
  })

  return { fingerprint, digest: account ? await checkoutDigest(fingerprint) : null }
}

function getCheckoutPreflightError(
  hasItems: boolean,
  turnstileToken: string,
  addressReady: boolean,
): string | null {
  if (!hostedCheckoutEnabled) return getCheckoutUnavailableMessage()
  if (!hasItems) return 'Your cart is empty. Add items before placing an order.'
  if (checkoutTurnstileEnabled && !turnstileToken)
    return 'Please complete verification before placing your order.'
  if (!addressReady) return 'Please confirm your delivery address before placing an order.'

  return null
}

export function useCheckoutForm() {
  const userData = useAuthStore((state) => state.userData)
  const accountKey = useAccountScopeKey()
  const { tempItems } = useCartStore()
  const [selectedAddress, setSelectedAddress] =
    useState<DeliveryAddress | null>(null)
  const [addressMode, setAddressMode] = useState<CheckoutAddressMode>('loading')
  const savedAddressReady = useAddressStore((state) =>
    !state.loading && !state.error && state.addresses.some((address) => address.id === selectedAddress?.id),
  )
  const addressReady = addressMode === 'new'
    ? !selectedAddress
    : addressMode === 'saved' && savedAddressReady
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

  function handleCheckoutFailure(reason: unknown) {
    const pending = checkoutAttemptRef.current

    if (pending && isCheckoutRejected(reason)) {
      clearCheckoutAttempt(pending.key)
      checkoutAttemptRef.current = null
    }
    setError(getCheckoutErrorMessage(reason))
    setTurnstileToken('')
    turnstileRef.current?.reset()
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

    const preflightError = getCheckoutPreflightError(tempItems.length > 0, turnstileToken, addressReady)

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

      const payload = checkoutPayload(trimmedForm, selectedAddress)

      const intent = await identifyCheckout(userData?.id, payload, tempItems)

      if (!current()) return
      if (checkoutAttemptRef.current?.fingerprint !== intent.fingerprint) {
        checkoutAttemptRef.current = {
          fingerprint: intent.fingerprint,
          key: reserveCheckoutKey(intent.digest),
        }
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
      if (current()) {
        redirectToHostedCheckout(checkout.checkoutUrl)
        clearCheckoutAttempt(checkoutAttemptRef.current.key)
      }
    } catch (error) {
      if (current()) handleCheckoutFailure(error)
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
    addressReady,
    canEditManualAddress: addressMode === 'new',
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

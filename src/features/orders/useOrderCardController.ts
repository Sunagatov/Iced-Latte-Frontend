'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'react-toastify'
import { useRouter } from 'next/navigation'
import { useCartStore } from '@/features/cart/public'
import {
  cancelOrder,
  fetchOrder,
  refundOrder,
  reorderOrder,
} from '@/features/orders/ordersApi'
import type {
  OrderDetailDto,
  OrderSummaryDto,
} from '@/features/orders/orderTypes'
import { ROUTES } from '@/shared/config/routes'
import { captureAccountScope, useAccountScopeKey } from '@/features/auth/accountScope'

export type OrderActionModal = 'cancel' | 'refund' | null

interface UseOrderCardControllerParams {
  order: OrderSummaryDto
  onStatusChange?: () => void
}

export function useOrderCardController({
  order,
  onStatusChange,
}: UseOrderCardControllerParams) {
  const router = useRouter()
  const accountKey = useAccountScopeKey()
  const [expanded, setExpanded] = useState(false)
  const [detail, setDetail] = useState<OrderDetailDto | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [actionLoading, setActionLoading] = useState(false)
  const [actionError, setActionError] = useState('')
  const actionPending = useRef(false)
  const [modal, setModal] = useState<OrderActionModal>(null)
  const [refundReason, setRefundReason] = useState('')
  const hydrateCart = useCartStore((state) => state.hydrate)
  const detailRequestRef = useRef<AbortController | null>(null)
  const previousStatusRef = useRef(order.status)
  const mounted = useRef(true)
  const previousAccountRef = useRef(accountKey)
  const captureAction = useCallback(() => {
    const account = captureAccountScope()

    return () => mounted.current && account.isCurrent()
  }, [])

  useEffect(() => {
    if (previousAccountRef.current === accountKey) return
    previousAccountRef.current = accountKey
    detailRequestRef.current?.abort()
    detailRequestRef.current = null
    setDetail(null)
    setExpanded(false)
    setLoadingDetail(false)
    setActionLoading(false)
    setActionError('')
    actionPending.current = false
    setModal(null)
    setRefundReason('')
  }, [accountKey])

  useEffect(() => {
    if (previousStatusRef.current !== order.status) {
      previousStatusRef.current = order.status
      detailRequestRef.current?.abort()
      detailRequestRef.current = null
      setDetail(null)
      setLoadingDetail(false)
      setExpanded(false)
      setModal(null)
      setRefundReason('')
    }
  }, [order.status])

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
      detailRequestRef.current?.abort()
    }
  }, [])

  const retryDetail = useCallback(async () => {
    const current = captureAction()

    detailRequestRef.current?.abort()
    const controller = new AbortController()

    detailRequestRef.current = controller
    setLoadingDetail(true)
    setActionError('')
    try {
      const data = await fetchOrder(order.id, controller.signal)

      if (
        current() && !controller.signal.aborted &&
        detailRequestRef.current === controller
      ) {
        setDetail(data)
      }
    } catch {
      if (!current() || controller.signal.aborted) {
        return
      }

      setActionError('Could not load order details.')
    } finally {
      if (
        current() && !controller.signal.aborted &&
        detailRequestRef.current === controller
      ) {
        setLoadingDetail(false)
        detailRequestRef.current = null
      }
    }
  }, [captureAction, order.id])

  const handleToggle = useCallback(async () => {
    if (expanded) {
      detailRequestRef.current?.abort()
      detailRequestRef.current = null
      setExpanded(false)

      return
    }

    setExpanded(true)
    if (!detail) await retryDetail()
  }, [expanded, detail, retryDetail])

  async function finishReorder(current: () => boolean) {
    const { addedItems, unavailableItems } = await reorderOrder(order.id)

    if (!current()) return
    if (!addedItems) {
      setActionError('No items were added. Check product availability before trying again.')

      return
    }

    // The write succeeded. A failed read must never prompt a second addition.
    let refreshFailed = false

    try {
      await hydrateCart()
      refreshFailed = useCartStore.getState().status === 'error'
    } catch {
      refreshFailed = true
    }
    if (!current()) return

    const unavailable = unavailableItems.length ? ` ${unavailableItems.length} unavailable.` : ''
    const summary = `${addedItems} ${addedItems === 1 ? 'item' : 'items'} added.${unavailable}`

    if (refreshFailed) toast.warning(`${summary} Refresh the cart to see your items.`)
    else if (unavailable) toast.info(summary)
    router.push(ROUTES.cart)
  }

  async function runAction(action: 'cancel' | 'refund' | 'reorder') {
    // Guard same-tick submissions before React disables the buttons.
    if (actionPending.current) return
    const current = captureAction()

    actionPending.current = true
    setModal(null)
    setActionLoading(true)
    setActionError('')
    try {
      if (action === 'reorder') {
        await finishReorder(current)

        return
      }

      const reason = refundReason.trim()
      const refundRequest = reason ? { reason } : undefined
      const updated = action === 'cancel'
        ? await cancelOrder(order.id)
        : await refundOrder(order.id, refundRequest)

      if (!current()) return
      setRefundReason('')
      setDetail(updated)
      onStatusChange?.()
    } catch {
      if (!current()) return
      const messages = {
        cancel: 'Could not cancel order.',
        refund: 'Could not request refund.',
        reorder: 'Could not confirm the added items. Check your cart before trying again.',
      }

      setActionError(messages[action])
    } finally {
      if (current()) {
        actionPending.current = false
        setActionLoading(false)
      }
    }
  }

  const closeRefundModal = () => {
    setModal(null)
    setRefundReason('')
  }

  return {
    actionError,
    actionLoading,
    closeRefundModal,
    detail,
    displayStatus: detail?.status ?? order.status,
    expanded,
    handleCancel: () => runAction('cancel'),
    handleRefund: () => runAction('refund'),
    handleReorder: () => runAction('reorder'),
    handleToggle,
    loadingDetail,
    modal,
    refundReason,
    retryDetail,
    setModal,
    setRefundReason,
  }
}

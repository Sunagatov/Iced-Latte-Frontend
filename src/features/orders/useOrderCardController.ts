'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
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
  const [actionMessage, setActionMessage] = useState('')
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
    setActionMessage('')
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

  const handleCancel = async () => {
    const current = captureAction()

    setModal(null)
    setActionLoading(true)
    setActionError('')
    setActionMessage('')
    try {
      const updated = await cancelOrder(order.id)

      if (!current()) return
      setDetail(updated)
      onStatusChange?.()
    } catch {
      if (current()) setActionError('Could not cancel order.')
    } finally {
      if (current()) setActionLoading(false)
    }
  }

  const handleRefund = async () => {
    const current = captureAction()
    const reason = refundReason.trim() || undefined

    setModal(null)
    setRefundReason('')
    setActionLoading(true)
    setActionError('')
    setActionMessage('')
    try {
      const updated = await refundOrder(
        order.id,
        reason ? { reason } : undefined,
      )

      if (!current()) return
      setDetail(updated)
      onStatusChange?.()
    } catch {
      if (current()) setActionError('Could not request refund.')
    } finally {
      if (current()) setActionLoading(false)
    }
  }

  const handleReorder = async () => {
    const current = captureAction()

    setActionLoading(true)
    setActionError('')
    setActionMessage('')
    let msg = ''

    try {
      const result = await reorderOrder(order.id)

      if (!current()) return
      msg =
        result.unavailableItems.length > 0
          ? `${result.addedItems} items added. ${result.unavailableItems.length} unavailable.`
          : `${result.addedItems} items added to cart.`
    } catch {
      if (current()) {
        setActionError('Could not re-order.')
        setActionLoading(false)
      }

      return
    }

    try {
      await hydrateCart()
    } catch {
      if (current()) setActionError('Items were added, but the cart could not refresh.')
    } finally {
      if (current()) setActionLoading(false)
    }

    if (!current()) return
    setActionMessage(msg)
    router.push(ROUTES.cart)
  }

  const closeRefundModal = () => {
    setModal(null)
    setRefundReason('')
  }

  return {
    actionError,
    actionLoading,
    actionMessage,
    closeRefundModal,
    detail,
    displayStatus: detail?.status ?? order.status,
    expanded,
    handleCancel,
    handleRefund,
    handleReorder,
    handleToggle,
    loadingDetail,
    modal,
    refundReason,
    retryDetail,
    setModal,
    setRefundReason,
  }
}

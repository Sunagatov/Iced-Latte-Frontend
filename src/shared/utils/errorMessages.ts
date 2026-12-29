import axios from 'axios'
import { ErrorResponse } from '@/shared/types/ErrorResponse'

const ERROR_MESSAGES: Record<string, string> = {
  // Auth & Security
  'invalid-credentials': 'The email or password you entered is incorrect.',
  'invalid-email-token': 'This email code is invalid, expired or already used. Request a new email.',
  'auth-required': 'Please sign in to continue.',
  'session-expired': 'Your session expired. Please sign in again.',
  'account-locked': 'Your account has been locked. Please contact support.',
  'access-denied': 'You do not have permission to perform this action.',
  'registration-failed': 'This email is already registered. Please sign in.',
  'user-not-found': 'User not found.',
  'session-not-found': 'Your session could not be found. Please sign in again.',
  'session-access-denied': 'You do not have access to this session.',
  'turnstile-failed': 'Verification failed. Please retry the challenge and submit again.',
  'avatar-upload-failed': 'Your profile photo could not be processed. Please try a different image or try again.',
  'avatar-upload-expired': 'Your profile photo upload expired before finishing. Please try again.',
  'avatar-upload-timeout': 'Your profile photo is taking longer than expected. Please try again.',
  'file-upload-failed': 'Your profile photo could not be uploaded right now. Please try again.',

  // Orders
  'order-not-found': 'We couldn\'t find this order.',
  'order-access-denied': 'You do not have permission to access this order.',
  'order-state-invalid': 'This order can no longer be modified.',
  'order-cancellation-expired': 'The cancellation window for this order has passed.',

  // Cart
  'cart-not-found': 'Your shopping cart could not be found.',
  'cart-item-not-found': 'This item is no longer in your cart.',

  // Products & Reviews
  'product-not-found': 'This product is no longer available.',
  'review-conflict': 'You already reviewed this product. Delete your existing review before submitting a new one.',
  'review-moderation-failed': 'Your review could not be published — it may contain inappropriate content.',

  // Validation & Generic
  'validation-failed': 'Please check the form for errors.',
  'file-too-large': 'The file you selected is too large.',
  'rate-limited': 'Too many requests. Please wait a moment and try again.',

  // Payment
  'payment-session-failed': 'We couldn\'t process your payment. Please try again.',

  // Support chat
  'support-chat-disabled': 'Support chat is temporarily unavailable. Please try again later.',
  'support-chat-email-verification-required': 'Please verify your email address before using support chat.',
  'support-chat-conversation-not-found': 'Support chat is temporarily unavailable. Please try again later.',
  'support-chat-invalid-message': 'Please check your message and try again.',
  'support-chat-duplicate-message': 'You already sent that message.',
  'support-chat-rate-limited': 'You are sending messages too quickly. Please wait a moment and try again.',
  'support-chat-turnstile-failed': 'Verification failed. Please retry the challenge and send again.',
  'support-chat-temporarily-unavailable': 'Support is temporarily unavailable. Try again later.',
}

const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again.'

export function problemSlug(error: unknown): string | undefined {
  if (!axios.isAxiosError<ErrorResponse>(error)) return undefined
  const type = error.response?.data?.type

  if (typeof type !== 'string' || !type) return undefined
  try {
    const pathname = new URL(type).pathname

    return pathname.split('/').filter(Boolean).at(-1) ?? type
  } catch {
    return type.split('/').filter(Boolean).at(-1) ?? type
  }
}

export function getUserMessage(error: unknown): string {
  if (error instanceof Error && ['SyncRejectedError', 'SyncUnknownError'].includes(error.name)) {
    return error.message
  }
  if (!axios.isAxiosError(error) || !error.response) {
    return 'Network error. Please check your connection.'
  }
  const typeSlug = problemSlug(error)

  if (typeSlug && ERROR_MESSAGES[typeSlug]) {
    return ERROR_MESSAGES[typeSlug]
  }

  return GENERIC_ERROR_MESSAGE
}

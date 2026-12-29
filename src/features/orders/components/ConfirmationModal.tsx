'use client'

import { useEffect, useEffectEvent, useId, useRef } from 'react'
import type * as React from 'react'

interface ConfirmationModalProps {
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  variant?: 'danger' | 'warning' | 'default'
  onConfirm: () => void
  onCancel: () => void
  /** Optional: render extra content (e.g. a text input) between message and buttons */
  children?: React.ReactNode
}

// Native dialogs isolate the page, but Chromium can still tab into browser chrome.
function wrapTab(dialog: HTMLDialogElement, event: KeyboardEvent) {
  if (event.key !== 'Tab') return
  const controls = dialog.querySelectorAll<HTMLElement>(
    'button:enabled, textarea:enabled, input:enabled, select:enabled, a[href], [tabindex="0"]',
  )
  const first = controls[0]
  const last = controls[controls.length - 1]

  if (event.target === (event.shiftKey ? first : last)) {
    event.preventDefault()
    const next = event.shiftKey ? last : first

    next.focus()
  }
}

export default function ConfirmationModal({
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'default',
  onConfirm,
  onCancel,
  children,
}: Readonly<ConfirmationModalProps>) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const cancelButtonRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const messageId = useId()

  const dismissBackdrop = useEffectEvent((event: MouseEvent) => {
    if (event.target === event.currentTarget) onCancel()
  })

  useEffect(() => {
    const dialog = dialogRef.current

    if (!dialog) return
    const previousFocus = document.activeElement
    const previousOverflow = document.body.style.overflow

    const handleKey = (event: KeyboardEvent) => wrapTab(dialog, event)

    dialog.addEventListener('keydown', handleKey)
    // Older browsers support showModal but lack native light dismissal.
    if (!('closedBy' in dialog)) dialog.addEventListener('click', dismissBackdrop)
    dialog.showModal()
    document.body.style.overflow = 'hidden'
    cancelButtonRef.current?.focus()

    return () => {
      dialog.removeEventListener('keydown', handleKey)
      dialog.removeEventListener('click', dismissBackdrop)
      dialog.close()
      document.body.style.overflow = previousOverflow
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus()
      }
    }
  }, [])

  const confirmColors = {
    danger: 'bg-red-600 hover:bg-red-700 text-white',
    warning: 'bg-orange-500 hover:bg-orange-600 text-white',
    default: 'bg-brand hover:bg-brand-solid-hover text-white',
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={messageId}
      className="bg-primary m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl p-0 shadow-xl backdrop:bg-black/40"
      closedby="any"
      onCancel={(event) => {
        event.preventDefault()
        onCancel()
      }}
    >
      <div className="p-6">
        <h2 id={titleId} className="text-primary text-lg font-semibold">
          {title}
        </h2>
        <p id={messageId} className="text-secondary mt-2 text-sm">{message}</p>
        {children}
        <div className="mt-5 flex justify-end gap-3">
          <button
            ref={cancelButtonRef}
            type="button"
            onClick={onCancel}
            className="text-secondary hover:bg-secondary rounded-lg px-4 py-2 text-sm font-medium transition"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${confirmColors[variant]}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  )
}

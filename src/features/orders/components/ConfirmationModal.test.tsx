import { fireEvent, render, screen } from '@testing-library/react'
import ConfirmationModal from './ConfirmationModal'

afterEach(() => jest.restoreAllMocks())

test('opens modally, focuses the safe action and restores focus and scrolling', () => {
  const show = jest.spyOn(HTMLDialogElement.prototype, 'showModal')
  const close = jest.spyOn(HTMLDialogElement.prototype, 'close')
  const trigger = document.createElement('button')
  const originalOverflow = document.body.style.overflow

  document.body.append(trigger)
  trigger.focus()
  document.body.style.overflow = 'auto'
  const onCancel = jest.fn()
  const onConfirm = jest.fn()
  const { unmount } = render(
    <ConfirmationModal title="Cancel order" message="Confirm?" onConfirm={onConfirm} onCancel={onCancel} />,
  )
  const dialog = screen.getByRole('dialog', { name: 'Cancel order' })

  expect(show).toHaveBeenCalledTimes(1)
  expect(dialog).toHaveAccessibleDescription('Confirm?')
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
  expect(document.body.style.overflow).toBe('hidden')
  fireEvent.click(screen.getByText('Confirm?'))
  expect(onCancel).not.toHaveBeenCalled()
  fireEvent.click(dialog)
  expect(onCancel).toHaveBeenCalledTimes(1)
  expect(onConfirm).not.toHaveBeenCalled()
  unmount()
  expect(close).toHaveBeenCalledTimes(1)
  expect(trigger).toHaveFocus()
  expect(document.body.style.overflow).toBe('auto')
  trigger.remove()
  document.body.style.overflow = originalOverflow
})

test('native cancellation uses the latest handler without stealing input focus on updates', () => {
  const first = jest.fn()
  const latest = jest.fn()
  const modal = (onCancel: () => void) => (
    <ConfirmationModal title="Refund" message="Reason" onConfirm={jest.fn()} onCancel={onCancel}>
      <textarea aria-label="Reason" />
    </ConfirmationModal>
  )
  const { rerender } = render(modal(first))
  const input = screen.getByRole('textbox', { name: 'Reason' })

  input.focus()
  rerender(modal(latest))
  expect(input).toHaveFocus()
  fireEvent.keyDown(input, { key: 'Tab', shiftKey: true })
  const confirm = screen.getByRole('button', { name: 'Confirm' })

  expect(confirm).toHaveFocus()
  fireEvent.keyDown(confirm, { key: 'Tab' })
  expect(input).toHaveFocus()
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
  expect(latest).toHaveBeenCalledTimes(1)
  expect(first).not.toHaveBeenCalled()
})

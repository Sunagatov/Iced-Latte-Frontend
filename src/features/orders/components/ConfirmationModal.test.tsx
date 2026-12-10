import { fireEvent, render, screen } from '@testing-library/react'
import ConfirmationModal from './ConfirmationModal'

test('focuses the safe action, traps Tab, restores focus and scrolling after dismissal', () => {
  const trigger = document.createElement('button')
  const originalOverflow = document.body.style.overflow

  document.body.append(trigger)
  trigger.focus()
  document.body.style.overflow = 'auto'
  const onCancel = jest.fn()
  const { unmount } = render(<ConfirmationModal title="Cancel order" message="Confirm?" onConfirm={jest.fn()} onCancel={onCancel} />)
  const cancel = screen.getByRole('button', { name: 'Cancel' })
  const confirm = screen.getByRole('button', { name: 'Confirm' })

  expect(cancel).toHaveFocus()
  expect(document.body.style.overflow).toBe('hidden')
  fireEvent.keyDown(cancel, { key: 'Tab', shiftKey: true })
  expect(confirm).toHaveFocus()
  fireEvent.keyDown(confirm, { key: 'Tab' })
  expect(cancel).toHaveFocus()
  fireEvent.keyDown(cancel, { key: 'Escape' })
  expect(onCancel).toHaveBeenCalledTimes(1)
  unmount()
  expect(trigger).toHaveFocus()
  expect(document.body.style.overflow).toBe('auto')
  trigger.remove()
  document.body.style.overflow = originalOverflow
})

test('updating the cancel callback preserves typed-input focus and uses the latest handler', () => {
  const first = jest.fn()
  const latest = jest.fn()
  const { rerender } = render(<ConfirmationModal title="Refund" message="Reason" onConfirm={jest.fn()} onCancel={first}><textarea aria-label="Reason" /></ConfirmationModal>)

  screen.getByRole('textbox', { name: 'Reason' }).focus()
  rerender(<ConfirmationModal title="Refund" message="Reason" onConfirm={jest.fn()} onCancel={latest}><textarea aria-label="Reason" /></ConfirmationModal>)
  expect(screen.getByRole('textbox', { name: 'Reason' })).toHaveFocus()
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(latest).toHaveBeenCalledTimes(1)
  expect(first).not.toHaveBeenCalled()
})

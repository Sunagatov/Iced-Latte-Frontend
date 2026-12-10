import { fireEvent, render, screen } from '@testing-library/react'
import MobileFilterSidebar from './MobileFilterSidebar'

describe('MobileFilterSidebar', () => {
  const showModal = jest.fn(function(this: HTMLDialogElement) {
    this.open = true
  })
  const close = jest.fn(function(this: HTMLDialogElement) {
    this.open = false
  })

  beforeEach(() => {
    jest.clearAllMocks()
    Object.defineProperties(HTMLDialogElement.prototype, {
      showModal: { configurable: true, value: showModal },
      close: { configurable: true, value: close },
    })
  })

  function renderSidebar() {
    const onClose = jest.fn()
    const view = render(
      <MobileFilterSidebar id="filters" onClose={onClose}>
        <input aria-label="Filter input" />
      </MobileFilterSidebar>,
    )

    return { ...view, onClose }
  }

  it('closes exactly once for Escape from a child, without triggering native cancel', () => {
    const { onClose } = renderSidebar()
    const input = screen.getByRole('textbox', { name: 'Filter input' })

    fireEvent.click(input)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onClose).not.toHaveBeenCalled()
    expect(fireEvent.keyDown(input, { key: 'Escape' })).toBe(false)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledTimes(1)
  })

  it.each(['backdrop', 'cancel', 'close button'])('dismisses via %s', (method) => {
    const { onClose } = renderSidebar()
    const dialog = screen.getByRole('dialog', { name: 'Filters' })

    if (method === 'backdrop') fireEvent.click(dialog)
    else if (method === 'cancel') fireEvent(dialog, new Event('cancel', { bubbles: false, cancelable: true }))
    else fireEvent.click(screen.getByRole('button', { name: 'Close filters' }))

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(dialog).not.toHaveAttribute('open')
  })

  it('opens modally and restores the previous body scrolling on unmount', () => {
    const previousOverflow = document.body.style.overflowY

    document.body.style.overflowY = 'auto'
    const { unmount } = renderSidebar()

    expect(showModal).toHaveBeenCalledTimes(1)
    expect(document.body.style.overflowY).toBe('hidden')
    unmount()
    expect(document.body.style.overflowY).toBe('auto')
    document.body.style.overflowY = previousOverflow
  })
})

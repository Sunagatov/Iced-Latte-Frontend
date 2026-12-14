import { act, fireEvent, render, screen } from '@testing-library/react'
import ProductReadError from './ProductReadError'

const mockRefresh = jest.fn()

jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}))
afterEach(() => {
  jest.useRealTimers()
  jest.clearAllMocks()
})

it('waits out each rate limit and reloads only after the customer requests it', () => {
  jest.useFakeTimers()
  const { rerender } = render(
    <ProductReadError retryAt={Date.now() + 120000} />,
  )
  const retry = screen.getByRole('button', { name: 'Try again' })

  act(() => {
    jest.advanceTimersByTime(119999)
  })
  expect(retry).toBeDisabled()
  act(() => {
    jest.advanceTimersByTime(1)
  })
  expect(retry).toBeEnabled()
  expect(mockRefresh).not.toHaveBeenCalled()
  fireEvent.click(retry)
  expect(mockRefresh).toHaveBeenCalledTimes(1)
  rerender(<ProductReadError retryAt={Date.now() + 5000} />)
  expect(retry).toBeDisabled()
})

it('uses a single catalogue retry without refreshing the page', () => {
  const retry = jest.fn()

  render(<ProductReadError more onRetry={retry} />)
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(retry).toHaveBeenCalledTimes(1)
  expect(mockRefresh).not.toHaveBeenCalled()
})

it('uses the route boundary retry to refresh and clear a server error together', () => {
  const retryProduct = jest.fn()

  render(<ProductReadError retryProduct={retryProduct} />)
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(retryProduct).toHaveBeenCalledTimes(1)
  expect(mockRefresh).not.toHaveBeenCalled()
})

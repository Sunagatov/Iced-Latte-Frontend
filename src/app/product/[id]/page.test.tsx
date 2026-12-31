import { render, screen } from '@testing-library/react'
import { getProduct } from '@/features/products/api'
import ProductDetailsPage, { generateMetadata } from './page'

jest.mock('@/features/products/api')
jest.mock('@/features/products/components/ProductWithReviews', () => () => null)
jest.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))

const props = { params: Promise.resolve({ id: 'product-id' }) }

function backendFailure(status: number, retryAfter?: string) {
  return {
    isAxiosError: true,
    config: { url: 'private-url' },
    response: {
      status,
      data: { detail: 'private-detail' },
      headers: { 'retry-after': retryAfter },
    },
  }
}

it('renders a rate limit once without reflecting the backend response', async () => {
  jest.mocked(getProduct).mockRejectedValue(backendFailure(429, '27'))

  render(await ProductDetailsPage(props))

  expect(screen.getByRole('heading')).toHaveTextContent('Too many requests')
  expect(screen.getByText(/27 seconds/)).toBeVisible()
  expect(screen.getByRole('link')).toHaveAttribute('href', '/')
  expect(screen.queryByText(/private-/)).not.toBeInTheDocument()
  expect(getProduct).toHaveBeenCalledTimes(1)
  expect(await generateMetadata(props)).toMatchObject({ robots: { index: false } })
})

it('uses generic guidance for an invalid retry hint', async () => {
  jest.mocked(getProduct).mockRejectedValue(backendFailure(429, 'bad-hint'))

  render(await ProductDetailsPage(props))

  expect(screen.getByText(/try again later/i)).toBeVisible()
  expect(screen.queryByText(/bad-hint/)).not.toBeInTheDocument()
})

it.each([400, 404])('preserves not-found behaviour for HTTP %s', async (status) => {
  jest.mocked(getProduct).mockRejectedValue(backendFailure(status))

  await expect(ProductDetailsPage(props)).rejects.toThrow('NEXT_NOT_FOUND')
})

it('reports unexpected product failures without attaching the Axios request', async () => {
  jest.mocked(getProduct).mockRejectedValue(backendFailure(503))

  await expect(generateMetadata(props)).rejects.toThrow('Product request failed (503)')
  await expect(ProductDetailsPage(props)).rejects.toEqual(new Error('Product request failed (503)'))
})

import type { Metadata } from 'next'
import { isAxiosError } from 'axios'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import ProductWithReviews from '@/features/products/components/ProductWithReviews'
import { getProduct } from '@/features/products/api'
import ProductReadError from '@/features/products/components/ProductReadError'
import { getRetryAfterDelayMs } from '@/shared/api/retryAfter'

type ProductDetailsPageProps = {
  params: Promise<{
    id: string
  }>
}

const getProductById = cache(async (id: string) => {
  try {
    return { product: await getProduct(id) }
  } catch (err) {
    if (isAxiosError(err) && [400, 404].includes(err.response?.status ?? 0)) {
      notFound()
    }

    if (isAxiosError(err) && err.response?.status === 429) {
      return {
        retryAt:
          Date.now() +
          getRetryAfterDelayMs(err.response.headers?.['retry-after']),
      }
    }
    throw err
  }
})

export async function generateMetadata({
  params,
}: Readonly<ProductDetailsPageProps>): Promise<Metadata> {
  const { id } = await params
  const result = await getProductById(id)

  if (!result.product) return { title: 'Product temporarily unavailable' }

  return {
    title: result.product.name,
    description: result.product.description,
  }
}

export default async function ProductDetailsPage({
  params,
}: Readonly<ProductDetailsPageProps>) {
  const { id } = await params
  const result = await getProductById(id)

  return (
    <div className="flex min-h-[calc(100svh-3.5rem)] flex-col">
      {result.product ? (
        <ProductWithReviews product={result.product} />
      ) : (
        <ProductReadError retryAt={result.retryAt} />
      )}
    </div>
  )
}

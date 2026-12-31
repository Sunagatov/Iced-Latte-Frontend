import type { Metadata } from 'next'
import { isAxiosError } from 'axios'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import ProductWithReviews from '@/features/products/components/ProductWithReviews'
import { getProduct } from '@/features/products/api'
import { ROUTES } from '@/shared/config/routes'

type ProductDetailsPageProps = {
  params: Promise<{
    id: string
  }>
}

// Metadata and the page share one request, including rate-limited results.
const getProductById = cache(async (id: string) => {
  try {
    return { product: await getProduct(id) }
  } catch (error) {
    if (!isAxiosError(error)) throw error

    const status = error.response?.status

    if (status === 400 || status === 404) notFound()
    if (status === 429) {
      const hint = error.response?.headers?.['retry-after']
      const seconds = typeof hint === 'string' && /^\d+$/.test(hint) ? Number(hint) : 0

      return { retryAfter: Number.isSafeInteger(seconds) ? seconds : 0 }
    }

    // Next logs thrown server errors, including Axios request and response objects.
    throw new Error(`Product request failed (${status ?? 'network'})`)
  }
})

export async function generateMetadata({
  params,
}: Readonly<ProductDetailsPageProps>): Promise<Metadata> {
  const { id } = await params
  const { product } = await getProductById(id)

  if (!product) return { title: 'Too many requests', robots: { index: false } }

  return {
    title: product.name,
    description: product.description,
  }
}

export default async function ProductDetailsPage({
  params,
}: Readonly<ProductDetailsPageProps>) {
  const { id } = await params
  const { product, retryAfter } = await getProductById(id)

  if (!product) {
    return (
      <section className="mx-auto max-w-md px-6 py-16 text-center">
        <h1 className="text-2xl font-semibold">Too many requests</h1>
        <p className="my-4">
          {retryAfter
            ? `Try again in ${retryAfter} ${retryAfter === 1 ? 'second' : 'seconds'}.`
            : 'Please try again later.'}
        </p>
        <Link className="underline" href={ROUTES.home} prefetch={false}>
          Back to catalogue
        </Link>
      </section>
    )
  }

  return <ProductWithReviews product={product} />
}

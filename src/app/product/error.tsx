'use client'

import ProductReadError from '@/features/products/components/ProductReadError'

export default function RenderError({
  retry,
}: Readonly<{ retry: () => void }>) {
  return (
    <div className="flex min-h-[calc(100svh-3.5rem)] flex-col">
      <ProductReadError retryProduct={retry} />
    </div>
  )
}

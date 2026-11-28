import { getProducts } from '@/shared/api/generated/product'
import { getAllProducts } from './api'

jest.mock('@/shared/api/generated/product')

it('uses a new storefront cache key for brand-aware keyword searches', async () => {
  await getAllProducts('products?page=0&keyword=Starbucks')
  expect(getProducts).toHaveBeenLastCalledWith(
    expect.objectContaining({ keyword: 'Starbucks' }),
    { params: expect.objectContaining({ keyword: 'Starbucks', _catalog_search: '2' }) },
  )
})

it('keeps the existing cache key for unfiltered catalog requests', async () => {
  await getAllProducts('products?page=0')
  expect(getProducts).toHaveBeenLastCalledWith(expect.objectContaining({ page: 0 }))
})

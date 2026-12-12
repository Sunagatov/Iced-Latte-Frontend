import { createItemsIdsFromCart, normalizeCartItems } from './cartUtils'

describe('cart quantities', () => {
  it('merges duplicate products once and preserves the first valid order', () => {
    const items = [
      { productId: 'tea', productQuantity: -1 },
      { productId: 'coffee', productQuantity: 2.8 },
      { productId: 'tea', productQuantity: 98 },
      { productId: 'tea', productQuantity: 3 },
      { productId: 'cake', productQuantity: 0.5 },
    ]
    const expected = [
      { productId: 'coffee', productQuantity: 2 },
      { productId: 'tea', productQuantity: 99 },
    ]

    expect(normalizeCartItems(items)).toEqual(expected)
    expect(createItemsIdsFromCart(items.map(({ productId, productQuantity }) => ({
      id: productId,
      productInfo: { id: productId, name: productId, price: 1 },
      productQuantity,
    })))).toEqual(expected)
  })
})

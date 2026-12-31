import { test, expect } from './fixtures'
import { seedCart, clearCart } from './helpers/api'
import { PRODUCT_ID } from './helpers/constants'

const HOSTED_CHECKOUT_ENABLED = process.env.NEXT_PUBLIC_STRIPE_ENABLED === 'true'

test.describe('Checkout', () => {
  test.afterEach(async ({ page }) => { await clearCart(page) })

  test('checkout page renders heading', async ({ checkoutPage }) => {
    await checkoutPage.goto()
    await expect(checkoutPage.heading).toBeVisible()
  })

  test('form renders required fields', async ({ page, checkoutPage }) => {
    await seedCart(page, [{ productId: PRODUCT_ID, productQuantity: 1 }])
    await checkoutPage.goto()
    await expect(checkoutPage.placeOrderButton).toBeVisible()
    await expect(checkoutPage.recipientName).toBeVisible()
    await expect(checkoutPage.recipientSurname).toBeVisible()
    await expect(checkoutPage.addressLine).toBeVisible()
    await expect(checkoutPage.city).toBeVisible()
    await expect(checkoutPage.postcode).toBeVisible()
    await expect(checkoutPage.country).toBeVisible()
  })

  test('order summary shows price and quantity', async ({ page, checkoutPage }) => {
    await seedCart(page, [{ productId: PRODUCT_ID, productQuantity: 1 }])
    await checkoutPage.goto()
    await expect(checkoutPage.placeOrderButton).toBeVisible()
    await expect(page.getByText(/\$\d+\.\d{2}/).first()).toBeVisible({ timeout: 8_000 })
    await expect(page.getByText(/×\d+/).first()).toBeVisible({ timeout: 8_000 })
  })

  test('Place order button reflects checkout availability', async ({ page, checkoutPage }) => {
    await seedCart(page, [{ productId: PRODUCT_ID, productQuantity: 1 }])
    await checkoutPage.goto()
    await expect(checkoutPage.placeOrderButton).toBeVisible()

    if (HOSTED_CHECKOUT_ENABLED) {
      await expect(checkoutPage.placeOrderButton).toBeEnabled()
    } else {
      await expect(checkoutPage.placeOrderButton).toBeDisabled()
      await expect(page.getByText('Hosted checkout is disabled for this environment.')).toBeVisible()
    }
  })

  test('placing order sends Idempotency-Key header', async ({ page, checkoutPage }) => {
    test.skip(!HOSTED_CHECKOUT_ENABLED, 'Hosted checkout is disabled in this environment')
    await seedCart(page, [{ productId: PRODUCT_ID, productQuantity: 1 }])
    await checkoutPage.goto()
    await checkoutPage.expectReady()
    await checkoutPage.fillForm()

    const [request] = await Promise.all([
      page.waitForRequest(
        req => req.url().includes('/payment/checkout') && req.method() === 'POST',
        { timeout: 15_000 },
      ),
      checkoutPage.placeOrderButton.click(),
    ])

    expect(request.headers()['idempotency-key']).toBeTruthy()
    expect(request.headers()['idempotency-key'].length).toBeGreaterThan(0)
  })

  test('successful checkout returns checkoutUrl', async ({ page, checkoutPage }) => {
    test.skip(!HOSTED_CHECKOUT_ENABLED, 'Hosted checkout is disabled in this environment')
    await seedCart(page, [{ productId: PRODUCT_ID, productQuantity: 1 }])
    await checkoutPage.goto()
    await checkoutPage.expectReady()
    await checkoutPage.fillForm()

    const [response] = await Promise.all([
      page.waitForResponse(
        res => res.url().includes('/payment/checkout') && res.request().method() === 'POST' && res.status() < 300,
        { timeout: 20_000 },
      ),
      checkoutPage.placeOrderButton.click(),
    ])

    const body = await response.json() as { checkoutUrl?: string }

    expect(body.checkoutUrl).toBeTruthy()
  })

  test('leaving checkout offers order status without claiming a payment outcome', async ({ page }) => {
    await page.goto('/checkout/cancel')
    await expect(page.getByRole('heading', { name: 'Checkout closed' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'View your orders' })).toHaveAttribute('href', '/orders')
    await expect(page.getByText(/no payment was made/i)).toHaveCount(0)
    await expect(page.getByText('no real money')).toBeVisible()
  })

  test('a success URL without an order ID opens order history', async ({ page }) => {
    await page.goto('/checkout/success')
    await expect(page).toHaveURL(/\/orders$/)
    await expect(page.getByText('Payment confirmed!')).toHaveCount(0)
  })
})

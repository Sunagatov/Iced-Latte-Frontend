/* Invoked by SyncBrowserIntegrationTest. All account data/API responses come
 * from the actual Spring application and its disposable PostgreSQL database. */
import { chromium, expect } from '@playwright/test'
import fs from 'node:fs'
import crypto from 'node:crypto'
const pageTimeout = 12000
const A = '418499f3-d951-40bf-9414-5cb90ab21ecb'
const input = () =>
  new Promise((resolve) => {
    let data = ''
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', (chunk) => {
      data += chunk
    })
    process.stdin.on('end', () => resolve(JSON.parse(data)))
  })

// Navigation can finish before the authenticated collection snapshot arrives.
function isSnapshot(response, resource) {
  return response.request().method() === 'GET' &&
    new URL(response.url()).pathname === `/api/proxy/sync/${resource}`
}

async function navigateWithSnapshot(page, resource, navigate) {
  const [snapshot] = await Promise.all([
    page.waitForResponse((response) => isSnapshot(response, resource)),
    navigate(),
  ])
  expect(snapshot.status()).toBe(200)
  return snapshot
}

async function checkGuestCatalog(browser, baseURL) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  const errors = []
  let attempts = 0
  let speculativeDetails = 0
  let guestRefreshes = 0
  page.setDefaultTimeout(pageTimeout)
  page.on('pageerror', (error) => errors.push(error.message))

  try {
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (url.hostname !== '127.0.0.1') return route.abort()
      if (url.pathname.startsWith('/product/')) speculativeDetails++
      if (url.pathname === '/api/proxy/auth/refresh') guestRefreshes++
      if (url.pathname === '/api/proxy/products'
        && url.searchParams.get('keyword') === 'Nitro'
        && url.searchParams.get('page') === '0'
        && url.searchParams.get('sort_attribute') === 'averageRating'
        && ++attempts === 1) {
        return route.fulfill({ status: 503, json: { message: 'Temporary catalog failure' } })
      }

      return route.continue()
    })

    await page.goto(baseURL, { waitUntil: 'domcontentloaded' })
    const cards = page.getByTestId('product-card')
    await expect(cards.first()).toBeVisible()
    const filter = page.getByRole('button', { name: 'Filter', exact: true })
    const drawer = page.getByRole('dialog', { name: 'Filters' })
    const close = drawer.getByRole('button', { name: 'Close filters' })
    const maxPrice = drawer.getByRole('textbox', { name: 'Maximum price' })
    const priceChip = page.getByRole('button', { name: 'Remove price filter' })

    await filter.click()
    await expect(close).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(drawer.getByRole('textbox', { name: 'Minimum price' })).toBeFocused()
    await maxPrice.fill('15')
    await page.keyboard.press('Escape')
    await expect(drawer).toBeHidden()
    await expect(filter).toBeFocused()
    await expect(priceChip).toBeVisible()
    await filter.click()
    await expect(maxPrice).toHaveValue('15')
    await page.setViewportSize({ width: 1200, height: 844 })
    await expect(drawer).toBeHidden()
    await expect.poll(() => page.evaluate(() => document.body.style.overflowY)).not.toBe('hidden')
    await expect(page.getByRole('textbox', { name: 'Maximum price' })).toHaveValue('15')
    await priceChip.click()

    const search = page.getByRole('textbox', { name: 'Search products' }).first()
    await search.fill('Nitro')
    await search.press('Enter')
    await page.getByRole('button', { name: 'Retry', exact: true }).click()
    await expect(cards.first()).toContainText('Nitro')
    expect(attempts).toBe(2)
    expect(speculativeDetails).toBe(0)
    expect(guestRefreshes).toBe(0)
    expect(errors).toEqual([])
  } finally {
    await context.close()
  }
}

async function main() {
  const config = await input()
  const url = new URL(config.url)
  if (url.hostname !== '127.0.0.1' || url.protocol !== 'http:')
    throw new Error('Local test URL required')
  const browser = await chromium.launch({
    channel: process.env.SYNC_BROWSER_CHANNEL || 'chrome',
    headless: true,
  })
  const results = []
  let index = 0
  try {
    for (const width of [1440, 390])
      for (const scenario of [
        'copied-tab',
        'favourites',
        'profile',
        'guest-merge',
      ]) {
        const context = await browser.newContext({
          viewport: { width, height: width === 390 ? 844 : 1000 },
        })
        const account = config.accounts[index++]
        await context.addCookies([
          {
            name: 'token',
            value: account.token,
            url: config.url,
            httpOnly: true,
          },
          {
            name: 'refreshToken',
            value: account.refreshToken,
            url: config.url,
            httpOnly: true,
          },
        ])
        const errors = []
        context.on('page', (page) => {
          page.setDefaultTimeout(pageTimeout)
          page.on('pageerror', (error) => errors.push(error.message))
        })
        const userResponse = await context.request.get(
          config.url + '/api/proxy/users',
        )
        expect(userResponse.status()).toBe(200)
        const user = await userResponse.json()
        const read = async (resource) => {
          const response = await context.request.get(
            `${config.url}/api/proxy/sync/${resource}`,
          )
          expect(response.status()).toBe(200)
          return response.json()
        }
        const command = async (resource, type, payload) => {
          const base = await read(resource)
          const response = await context.request.post(
            `${config.url}/api/proxy/sync/${resource}/operations`,
            {
              headers: { Origin: config.url },
              data: {
                operationId: crypto.randomUUID(),
                expectedUserId: user.id,
                expectedRevision: base.revision,
                type,
                payload,
              },
            },
          )
          expect(response.status()).toBe(200)
          const result = await response.json()
          expect(result.outcome).toBe('APPLIED')
          return result
        }
        await command('cart', 'add', {
          items: [
            {
              productId: A,
              productQuantity: scenario === 'guest-merge' ? 98 : 1,
            },
          ],
        })
        if (scenario === 'favourites')
          await command('favourites', 'save', { productId: A, saved: true })
        let loseNext = null
        const operations = []
        await context.route('**/*', async (route) => {
          const request = route.request()
          const address = new URL(request.url())
          if (address.hostname !== '127.0.0.1') return route.abort()
          if (address.pathname === '/_next/image')
            return route.fulfill({
              contentType: 'image/svg+xml',
              body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"/>',
            })
          const match = address.pathname.match(
            /^\/api\/proxy\/sync\/(cart|favourites|profile)\/operations$/,
          )
          if (match && request.method() === 'POST') {
            operations.push({ resource: match[1], ...request.postDataJSON() })
            if (loseNext === match[1]) {
              loseNext = null
              // Fetch the REAL response first: the database transaction commits.
              const response = await route.fetch()
              expect(response.status()).toBe(200)
              expect((await response.json()).outcome).toBe('APPLIED')
              return route.abort('failed')
            }
          }
          return route.continue()
        })
        if (scenario === 'guest-merge')
          await context.addInitScript(
            ({ A }) => {
              if (location.protocol !== 'http:') return
              if (localStorage.getItem('sync-guest-seeded')) return
              localStorage.setItem('sync-guest-seeded', 'yes')
              localStorage.setItem(
                'cart-storage',
                JSON.stringify({
                  version: 0,
                  state: {
                    isSync: false,
                    count: 5,
                    totalPrice: 50,
                    itemsIds: [{ productId: A, productQuantity: 5 }],
                    tempItems: [
                      {
                        id: A,
                        productInfo: { id: A, name: 'Guest coffee', price: 10 },
                        productQuantity: 5,
                      },
                    ],
                  },
                }),
              )
            },
            { A },
          )
        const page = await context.newPage()
        const route =
          scenario === 'profile' ? 'profile' : scenario === 'favourites' ? 'favourites' : 'cart'
        try {
          const openPage = () =>
            page.goto(`${config.url}/${route}`, { waitUntil: 'domcontentloaded' })
          if (route === 'profile') {
            await openPage()
          } else {
            const snapshot = await navigateWithSnapshot(page, route, openPage)
            if (route === 'favourites') {
              const saved = await snapshot.json()
              expect(saved.userId).toBe(user.id)
              expect(saved.data.products.map((product) => product.id)).toEqual([A])
            }
          }

          if (scenario === 'copied-tab') {
            await expect(page.getByTestId('cart-item-qty')).toHaveText('1')
            await page.getByTestId('cart-plus-btn').click()
            await expect(page.getByTestId('cart-item-qty')).toHaveText('2')
            const [copy, copiedCart] = await Promise.all([
              page.waitForEvent('popup'),
              context.waitForEvent('response', {
                predicate: (response) =>
                  isSnapshot(response, 'cart') && response.frame().page() !== page,
                timeout: pageTimeout,
              }),
              page.evaluate(() => window.open('/cart', 'sync-real-copy')),
            ])
            expect(copiedCart.frame().page()).toBe(copy)
            expect(copiedCart.status()).toBe(200)
            await expect(copy.getByTestId('cart-item-qty')).toHaveText('2')
            loseNext = 'cart'
            await page.getByTestId('cart-plus-btn').click()
            await expect(
              page.getByRole('button', { name: 'Try again', exact: true }),
            ).toBeVisible()
            await copy.getByTestId('cart-plus-btn').click()
            await expect(copy.getByTestId('cart-item-qty')).toHaveText('4')
            expect((await read('cart')).data.productsQuantity).toBe(4)
            const adjustments = operations.filter(
              (op) => op.resource === 'cart' && op.type === 'adjust',
            )
            expect(new Set(adjustments.map((op) => op.operationId)).size).toBe(
              3,
            )
            await copy
              .getByRole('button', { name: 'Clear all', exact: true })
              .click()
            await expect(
              copy.getByText('Your cart is empty', { exact: true }),
            ).toBeVisible()
            expect((await read('cart')).data.productsQuantity).toBe(0)
            await navigateWithSnapshot(page, 'cart', () =>
              page.reload({ waitUntil: 'domcontentloaded' }),
            )
            await expect(
              page.getByText('Your cart is empty', { exact: true }),
            ).toBeVisible()
            // The proxy must retain spaces and Unicode in the submitted search.
            // Dropping this keyword would incorrectly return the full catalog.
            await page.goto(config.url, { waitUntil: 'domcontentloaded' })
            // The dev server compiles the catalogue before the first client fetch.
            await expect(page.getByTestId('product-card').first()).toBeVisible({ timeout: 12000 })
            const absentSearch = `No match café ${crypto.randomUUID()}`
            const search = page.getByRole('textbox', { name: 'Search products' })
            await search.fill(absentSearch)
            await search.press('Enter')
            await expect(page.getByTestId('empty-state')).toContainText(absentSearch)
            await expect(page.getByTestId('product-card')).toHaveCount(0)
          } else if (scenario === 'favourites') {
            await expect(page.getByTestId('fav-element')).toHaveCount(1)
            loseNext = 'favourites'
            await page
              .getByRole('button', {
                name: 'Remove from favourites',
                exact: true,
              })
              .click()
            await expect(
              page.getByRole('button', { name: 'Retry', exact: true }),
            ).toBeVisible()
            await command('favourites', 'save', { productId: A, saved: true })
            await page
              .getByRole('button', { name: 'Retry', exact: true })
              .click()
            await expect(page.getByTestId('fav-element')).toHaveCount(1)
            await expect(
              page.getByRole('button', {
                name: 'Remove from favourites',
                exact: true,
              }),
            ).toBeEnabled()
            expect(
              (await read('favourites')).data.products.map((p) => p.id),
            ).toEqual([A])
          } else if (scenario === 'profile') {
            await page.getByRole('button', { name: /Edit Profile/ }).click()
            await expect(
              page.getByLabel('First name', { exact: true }),
            ).toHaveValue('Integration')
            await command('profile', 'update', {
              firstName: 'Remote',
              lastName: 'Updated',
            })
            await page.getByLabel('First name', { exact: true }).fill('Зуфар')
            await page.locator('#save-btn').click()
            await expect(page.locator('form [role=alert]')).toContainText(
              'profile changed on another device',
            )
            await expect(page.locator('form [role=alert]')).toBeFocused()
            await expect(page.locator('form [role=alert]')).toBeInViewport()
            await expect(page.locator('#save-btn')).toBeDisabled()
            await page.locator('form [role=alert]').screenshot({
              path: `${config.output}/profile-conflict-${width}.png`,
            })
            await page
              .getByRole('button', {
                name: 'Keep my edits and review',
                exact: true,
              })
              .click()
            await expect(
              page.getByLabel('First name', { exact: true }),
            ).toHaveValue('Зуфар')
            await expect(
              page.getByLabel('Last name', { exact: true }),
            ).toHaveValue('Updated')
            await page.locator('#save-btn').click()
            await expect(page.locator('#edit-btn')).toBeVisible()
            const profile = (await read('profile')).data
            expect(profile.firstName).toBe('Зуфар')
            expect(profile.lastName).toBe('Updated')
            await page.locator('#edit-btn').scrollIntoViewIfNeeded()
            await page.locator('#edit-btn').click()
            await expect(page.getByRole('button', { name: 'Manage delivery addresses' })).toBeVisible()
            await expect(page.getByLabel('Country', { exact: true })).toHaveCount(0)
            await page.getByRole('button', { name: 'Manage delivery addresses' }).click()
            await page.getByRole('button', { name: 'Add address', exact: true }).click()
            const dialog = page.getByRole('dialog')
            await expect(dialog).toBeVisible()
            await expect(dialog.getByRole('button', { name: /Close/i })).toBeFocused()
            if (width === 390) {
              await page.setViewportSize({ width: 844, height: 390 })
              const box = await dialog.boundingBox()
              expect(box.y).toBeGreaterThanOrEqual(0)
              expect(box.y + box.height).toBeLessThanOrEqual(390)
              await dialog.getByRole('button', { name: 'Add address', exact: true }).scrollIntoViewIfNeeded()
              await expect(dialog.getByRole('button', { name: 'Add address', exact: true })).toBeInViewport()
              await page.setViewportSize({ width: 320, height: 700 })
            }
            await page.keyboard.press('Escape')
            await expect(dialog).toHaveCount(0)
            expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
            const observer = await context.newPage()
            await observer.goto(config.url + '/profile')
            await expect(observer.getByRole('heading', { name: 'Зуфар Updated', exact: true })).toBeVisible()
            // Avatar mutations must invalidate the same profile revision that
            // protects profile edits, and refresh an already mounted image.
            const avatar = page.getByRole('img', {
              name: 'Profile photo',
              exact: true,
            })
            const upload = page.getByLabel('Upload profile photo', {
              exact: true,
            })
            const firstFile = fs.readFileSync(
              new URL('./fixtures/avatar-teal.png', import.meta.url),
            )
            const secondFile = fs.readFileSync(
              new URL('./fixtures/avatar-blue.png', import.meta.url),
            )
            const beforeAvatar = (await read('profile')).revision
            await upload.setInputFiles({
              name: 'avatar.png',
              mimeType: 'image/png',
              buffer: firstFile,
            })
            await expect(
              page.getByRole('button', { name: 'Remove photo', exact: true }),
            ).toBeEnabled()
            await expect(avatar).toHaveJSProperty('naturalWidth', 128)
            expect((await read('profile')).revision).toBe(beforeAvatar + 1)
            await observer.bringToFront()
            await observer
              .getByRole('button', { name: 'Overview', exact: true })
              .click()
            const observerAvatar = observer.getByRole('img', {
              name: 'Profile photo',
              exact: true,
            })
            await expect(observerAvatar).toHaveJSProperty('naturalWidth', 128)
            const previousSrc = await observerAvatar.getAttribute('src')
            await page.bringToFront()
            await upload.setInputFiles({
              name: 'replacement.png',
              mimeType: 'image/png',
              buffer: secondFile,
            })
            await expect(
              page.getByRole('button', { name: 'Remove photo', exact: true }),
            ).toBeEnabled()
            expect((await read('profile')).revision).toBe(beforeAvatar + 2)
            await observer.bringToFront()
            await observer
              .getByRole('button', { name: 'Overview', exact: true })
              .click()
            await expect(observerAvatar).not.toHaveAttribute('src', previousSrc)
            await expect(observerAvatar).toHaveJSProperty('naturalWidth', 128)
            const imageBytes = await observerAvatar.evaluate(async (image) =>
              Array.from(
                new Uint8Array(await (await fetch(image.src)).arrayBuffer()),
              ),
            )
            expect(imageBytes).toEqual(Array.from(secondFile))
            // Controls fit the hero even on the existing 320px profile check.
            const controlsBox = await page
              .getByRole('button', { name: 'Remove photo', exact: true })
              .boundingBox()
            const photoBox = await avatar.boundingBox()
            const heroBox = await page
              .locator('.bg-gradient-to-r')
              .boundingBox()
            expect(controlsBox.y).toBeGreaterThanOrEqual(
              photoBox.y + photoBox.height,
            )
            expect(controlsBox.y + controlsBox.height).toBeLessThanOrEqual(
              heroBox.y + heroBox.height,
            )
            await page.screenshot({
              path: `${config.output}/avatar-controls-${width}.png`,
            })
            await page
              .getByRole('button', { name: 'Remove photo', exact: true })
              .click()
            await expect(avatar).toHaveCount(0)
            expect((await read('profile')).revision).toBe(beforeAvatar + 3)
            await observer.bringToFront()
            await observer
              .getByRole('button', { name: 'Overview', exact: true })
              .click()
            await expect(observerAvatar).toHaveCount(0)
            // A failed detail read must be visible and retry the real local
            // order, without inventing a production order or making a payment.
            const createdOrder = await context.request.post(config.url + '/api/proxy/orders', {
              headers: { Origin: config.url, 'Idempotency-Key': crypto.randomUUID() },
              data: {
                recipientName: 'Local', recipientSurname: 'Browser',
                address: { country: 'UK', city: 'London', line: '1 Test Street', postcode: 'SW1A 1AA' },
              },
            })
            expect(createdOrder.status()).toBe(201)
            const localOrder = await createdOrder.json()
            const orderPage = await context.newPage()
            let detailReads = 0
            await orderPage.route(`**/api/proxy/orders/${localOrder.id}`, (route) => {
              if (++detailReads === 1)
                return route.fulfill({ status: 503, json: { message: 'Injected local detail-read failure' } })
              return route.continue()
            })
            await orderPage.goto(config.url + '/orders')
            const orderToggle = orderPage.getByRole('button', { name: new RegExp(`Order #${localOrder.id.slice(0, 8)}`, 'i') })
            await orderToggle.click()
            const detailError = orderPage.getByRole('alert').filter({ hasText: 'Could not load order details.' })
            await expect(detailError).toBeVisible()
            await orderPage.getByRole('button', { name: 'Retry order details' }).click()
            await expect(orderPage.getByRole('button', { name: 'Buy again' })).toBeVisible()
            await expect(orderToggle).toHaveAttribute('aria-expanded', 'true')
            await expect(detailError).toHaveCount(0)
            expect(detailReads).toBe(2)
            const cancelAction = orderPage.getByRole('button', { name: 'Cancel', exact: true })
            await cancelAction.click()
            const confirmation = orderPage.getByRole('dialog', { name: 'Cancel order', exact: true })
            const safeCancel = confirmation.getByRole('button', { name: 'Cancel', exact: true })
            const confirmCancel = confirmation.getByRole('button', { name: 'Cancel order', exact: true })
            await expect(confirmation).toHaveJSProperty('open', true)
            expect(await confirmation.evaluate(dialog => dialog.matches(':modal'))).toBe(true)
            await orderToggle.evaluate(button => button.focus())
            await expect(safeCancel).toBeFocused()
            await orderPage.keyboard.press('Shift+Tab')
            await expect(confirmCancel).toBeFocused()
            await orderPage.keyboard.press('Tab')
            await expect(safeCancel).toBeFocused()
            await orderPage.keyboard.press('Escape')
            await expect(confirmation).toHaveCount(0)
            await expect(cancelAction).toBeFocused()
            await expect.poll(() => orderPage.evaluate(() => document.body.style.overflow)).not.toBe('hidden')
            await cancelAction.click()
            await expect(safeCancel).toBeFocused()
            await orderPage.mouse.click(2, 2)
            await expect(confirmation).toHaveCount(0)
            await expect(cancelAction).toBeFocused()
            // This stack deliberately disables Stripe. Its real confirmation
            // route must show an unverified fallback, never invent payment.
            await orderPage.goto(`${config.url}/checkout/success?order_id=${localOrder.id}`)
            await expect(orderPage.getByRole('heading', { name: 'Something went wrong' })).toBeVisible()
            await expect(orderPage.getByRole('link', { name: 'View your orders' })).toHaveAttribute('href', '/orders')
            await expect(orderPage.getByRole('heading', { name: 'Payment confirmed!' })).toHaveCount(0)
            await expect(orderPage.getByText(/no real money/i)).toHaveCount(0)
            await orderPage.goto(config.url + '/checkout/cancel')
            await expect(orderPage.getByRole('heading', { name: 'Checkout closed' })).toBeVisible()
            await expect(orderPage.getByRole('link', { name: 'View your orders' })).toHaveAttribute('href', '/orders')
            await expect(orderPage.getByText(/no payment was made/i)).toHaveCount(0)
            await orderPage.close()
            await page.locator('#logout-btn').click()
            await expect(observer.getByRole('heading', { name: 'Зуфар Updated', exact: true })).toHaveCount(0)
            // A cold sign-in route still renders on the local Next dev server.
            // Keep the privacy assertion first; allow the same navigation
            // budget as the page actions instead of Playwright's default 5s.
            await expect(observer).toHaveURL(/signin/, { timeout: 12000 })
            await observer.close()
            if (width === 390) await page.setViewportSize({ width: 390, height: 844 })

          } else {
            // Hydration reconciles the saved draft with the server before review appears.
            const review = page.getByRole('region', {
              name: 'Guest items needing review',
            })
            await expect(review).toBeVisible({ timeout: 12000 })
            await expect(page.getByTestId('cart-item-qty')).toHaveText('98')
            await navigateWithSnapshot(page, 'cart', () =>
              page.reload({ waitUntil: 'domcontentloaded' }),
            )
            await expect(review).toBeVisible({ timeout: 12000 })
            await page.getByTestId('cart-minus-btn').click()
            await expect(page.getByTestId('cart-item-qty')).toHaveText('97')
            await review.getByRole('spinbutton').fill('2')
            await review
              .getByRole('button', { name: 'Retry corrected draft' })
              .click()
            await expect(review).toHaveCount(0)
            await expect(page.getByTestId('cart-item-qty')).toHaveText('99')
            expect((await read('cart')).data.productsQuantity).toBe(99)
          }
          expect(errors).toEqual([])
          await page.screenshot({
            path: `${config.output}/${scenario}-${width}.png`,
          })
          results.push({
            scenario,
            width,
            passed: true,
            title: await page.title(),
            runtimeErrors: errors,
            operations: operations.map(
              ({ operationId, resource, type, expectedRevision }) => ({
                operationId,
                resource,
                type,
                expectedRevision,
              }),
            ),
          })
        } catch (error) {
          fs.writeFileSync(
            `${config.output}/failure-${scenario}-${width}.json`,
            JSON.stringify(
              {
                url: page.url(),
                text: await page.locator('body').innerText(),
                runtimeErrors: errors,
              },
              null,
              2,
            ),
          )
          await page.screenshot({
            path: `${config.output}/failure-${scenario}-${width}.png`,
            fullPage: true,
          })
          throw error
        }
        await context.close()
      }
    await checkGuestCatalog(browser, config.url)
    results.push({ scenario: 'guest-catalog-recovery', width: 390, passed: true })
  } finally {
    await browser.close()
    fs.writeFileSync(
      `${config.output}/results.json`,
      JSON.stringify(
        {
          backend: 'actual Spring application',
          database: 'disposable Testcontainers PostgreSQL',
          browser: 'Playwright Chrome',
          results,
        },
        null,
        2,
      ),
    )
  }
  console.log(`Passed ${results.length} real backend/browser scenarios.`)
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})

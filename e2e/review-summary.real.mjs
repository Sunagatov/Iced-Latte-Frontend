// Invoked by ReviewSummaryIntegrationTest against disposable local services.
import { chromium, expect } from '@playwright/test'
import fs from 'node:fs'

let raw = ''
for await (const chunk of process.stdin) raw += chunk
const config = JSON.parse(raw)
const url = new URL(config.url)
if (url.hostname !== '127.0.0.1' || url.protocol !== 'http:')
  throw new Error('Local test URL required')

const browser = await chromium.launch({
  channel: process.env.SYNC_BROWSER_CHANNEL || 'chrome',
  headless: true,
})
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.name))
  await page.route('**/*', (route) =>
    new URL(route.request().url()).hostname === '127.0.0.1'
      ? route.continue()
      : route.abort(),
  )
  await page.goto(config.url, { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Customers say', { exact: true })).toBeVisible()
  // Long summaries are deliberately collapsed by the existing card.
  const more = page.getByRole('button', { name: 'more', exact: true })
  if (await more.isVisible()) await more.click()
  await expect(page.getByText(config.summary, { exact: true })).toBeVisible()
  expect(errors).toEqual([])
  fs.mkdirSync(config.output, { recursive: true })
  await page.screenshot({ path: `${config.output}/generated-summary.png`, fullPage: true })
  console.log('Generated summary visible on the real product page.')
} finally {
  await browser.close()
}

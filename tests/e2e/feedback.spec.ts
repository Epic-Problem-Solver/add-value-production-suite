import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { copy } from '../../src/ui/copy'

test('Feedback button appears next to Save/Download project file and submits via Cloudflare Worker relay', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')

  // Verify Feedback button is immediately next to Save/Download project file in the top bar
  const topbarButtons = page.locator('.topbar > button')
  await expect(topbarButtons.filter({ hasText: copy.feedbackLabel })).toBeVisible()
  const labels = (await topbarButtons.allTextContents()).map((text) => text.trim())
  const feedbackIndex = labels.indexOf(copy.feedbackLabel)
  const saveIndex = labels.findIndex((text) => text === copy.saveProjectFile || text === copy.downloadProjectFile)
  expect(feedbackIndex).toBeGreaterThanOrEqual(0)
  expect(saveIndex).toBe(feedbackIndex + 1)

  // Configure a mocked Cloudflare Worker relay endpoint
  const workerUrl = 'https://feedback-relay.example.workers.dev/'
  await page.evaluate((url) => {
    document.documentElement.dataset.feedbackUrl = url
  }, workerUrl)

  let postedBody: Record<string, unknown> | null = null
  await page.route(workerUrl, async (route) => {
    postedBody = route.request().postDataJSON() as Record<string, unknown>
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        issueNumber: 99,
        issueUrl: 'https://github.com/Epic-Problem-Solver/add-value-production-suite/issues/99',
      }),
    })
  })

  // Open the Feedback dialog
  const trigger = page.locator('.topbar').getByRole('button', { name: copy.feedbackLabel })
  await trigger.click()

  const dialog = page.getByRole('dialog', { name: copy.feedbackHeading })
  await expect(dialog).toBeVisible()

  // Accessibility check on the open dialog
  const axeResults = await new AxeBuilder({ page }).analyze()
  const serious = axeResults.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  expect(serious).toEqual([])

  // Select Feature request and fill out the form
  await dialog.getByRole('radio', { name: copy.feedbackTypeFeature }).click()
  await dialog.getByLabel(copy.feedbackSummaryLabel).fill('Add call sheet quick print button')
  await dialog.getByLabel(copy.feedbackDetailsLabel).fill('Would love a single-click print button on call sheets.')
  await dialog.getByLabel(copy.feedbackContactLabel).fill('Sam <sam@example.com>')

  // Check preview contains formatted Markdown and GitHub/mailto fallback links exist
  await dialog.getByText(copy.feedbackPreviewToggle).click()
  await expect(dialog.locator('.feedback-preview-code')).toContainText('### [Feature] Add call sheet quick print button')
  await expect(dialog.locator('.feedback-preview-code')).toContainText('`enhancement`, `feedback`')
  await expect(dialog.getByRole('link', { name: copy.feedbackSubmitEmail })).toHaveAttribute(
    'href',
    /^mailto:feedback@addvaluestudios\.com\?subject=/,
  )
  await expect(dialog.getByRole('link', { name: copy.feedbackOpenGithub })).toHaveAttribute(
    'href',
    /^https:\/\/github\.com\/Epic-Problem-Solver\/add-value-production-suite\/issues\/new\?/,
  )

  // Submit via Worker relay
  await dialog.getByRole('button', { name: copy.feedbackSubmitRelay }).click()
  await expect(dialog.getByText(copy.feedbackSuccessHeading)).toBeVisible()
  await expect(dialog.getByText('Tracked as GitHub issue #99.')).toBeVisible()
  expect(postedBody).toMatchObject({
    type: 'feature',
    summary: 'Add call sheet quick print button',
    details: 'Would love a single-click print button on call sheets.',
    contact: 'Sam <sam@example.com>',
  })

  // Close and verify focus returns to the top bar Feedback button
  await dialog.getByRole('button', { name: copy.close }).last().click()
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()
})

test('Feedback dialog preserves input and shows fallback notice if relay fails, and works in light theme', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/settings')

  const workerUrl = 'https://feedback-relay-down.example.workers.dev/'
  await page.evaluate((url) => {
    document.documentElement.dataset.feedbackUrl = url
  }, workerUrl)

  await page.route(workerUrl, async (route) => {
    await route.fulfill({
      status: 502,
      contentType: 'application/json',
      body: JSON.stringify({ ok: false, error: 'Relay temporarily unavailable.' }),
    })
  })

  await page.locator('.topbar').getByRole('button', { name: copy.feedbackLabel }).click()
  const dialog = page.getByRole('dialog', { name: copy.feedbackHeading })
  await expect(dialog).toBeVisible()

  // Area should auto-select Settings
  await expect(dialog.getByLabel(copy.feedbackAreaLabel)).toHaveValue('Settings (#/settings)')

  await dialog.getByLabel(copy.feedbackSummaryLabel).fill('Theme toggle glitch')
  await dialog.getByLabel(copy.feedbackDetailsLabel).fill('Details stay intact when relay returns 502.')
  await dialog.getByRole('button', { name: copy.feedbackSubmitRelay }).click()

  await expect(dialog.getByRole('alert')).toContainText('Relay temporarily unavailable.')
  await expect(dialog.getByLabel(copy.feedbackSummaryLabel)).toHaveValue('Theme toggle glitch')

  // Axe clean in light theme too
  const axeResults = await new AxeBuilder({ page }).analyze()
  const serious = axeResults.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  expect(serious).toEqual([])

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

async function assertCleanA11y(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  expect(bad, label).toEqual([])
}

test('Home Studio sidebar, Sample Studio onboarding, Gear Locker, Crew/Clients, Legal Docs & Identity', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 820 })
  await page.goto('/')

  // Home lands on Projects with Studio sidebar visible
  const studioNav = page.getByRole('navigation', { name: 'Studio tools' })
  await expect(studioNav).toBeVisible()
  await expect(studioNav.getByRole('button', { name: /Projects/ })).toHaveAttribute('aria-current', 'page')

  // Zero-wall onboarding doorway loads Sample Studio and jumps to Gear Locker
  await page.getByRole('button', { name: 'Explore Sample Studio' }).click()
  await expect(page.getByRole('heading', { name: 'Gear Locker' })).toBeVisible()
  await expect(page.getByText(/Insured: \$/)).toBeVisible()
  await assertCleanA11y(page, 'studio gear locker dark')

  // 1-line quick-capture bar adds gear & auto-creates kit
  const gearInput = page.getByLabel('Quick add gear item')
  await gearInput.fill('Aputure 1200d #AP1200 $3390 $195/d @Heavy G&E')
  await page.getByRole('button', { name: 'Add Gear' }).click()
  await expect(page.locator('input[aria-label="Gear name"][value="Aputure 1200d"]')).toBeVisible()
  await expect(page.locator('input[aria-label="Kit name"][value="Heavy G&E"]')).toBeVisible()

  // Quiet Undo toast appears and reverses cleanly
  const undoToast = page.locator('.studio-undo-toast')
  await expect(undoToast).toBeVisible()
  await undoToast.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('input[aria-label="Gear name"][value="Aputure 1200d"]')).toHaveCount(0)

  // Crew & Clients directory + Draft Deal Memo handoff
  await studioNav.getByRole('button', { name: /Crew & Clients/ }).click()
  await expect(page.getByRole('heading', { name: /Crew, Clients & Locations/ })).toBeVisible()
  await expect(page.locator('input[aria-label="Crew name"][value="Maya Lin"]')).toBeVisible()
  await assertCleanA11y(page, 'studio crew directory')

  await page.getByRole('button', { name: 'Draft Deal Memo' }).first().click()
  await expect(page.getByRole('heading', { name: /Legal & Contractual Documents/ })).toBeVisible()
  await expect(page.getByRole('article', { name: 'Live agreement editor' })).toBeVisible()
  await assertCleanA11y(page, 'studio legal canvas dark')

  // Light theme check on live paper sheet + Studio Identity
  await page.emulateMedia({ colorScheme: 'light' })
  await studioNav.getByRole('button', { name: /Studio Identity/ }).click()
  await expect(page.getByRole('heading', { name: 'Studio Identity' })).toBeVisible()
  await assertCleanA11y(page, 'studio identity light')

  // Mobile 360px fit check with zero horizontal overflow
  await page.setViewportSize({ width: 360, height: 800 })
  const fitsMobile = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
  )
  expect(fitsMobile).toBe(true)
})

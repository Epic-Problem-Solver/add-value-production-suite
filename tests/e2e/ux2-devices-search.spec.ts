import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad, label).toEqual([])
}

test('Stage UX2: full-project search with section locations, desktop phase rail, and decluttered script inspector', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')

  await page.getByRole('button', { name: copy.newProject }).click()
  await page.getByRole('link', { name: copy.newProject }).click()
  await expect(page.locator('html')).toHaveAttribute('data-posture', 'desktop')

  // Start writing script
  await page.getByRole('button', { name: copy.startWriting }).click()
  await page.getByRole('button', { name: copy.layoutFountain, exact: true }).click()
  const editor = page.getByRole('textbox', { name: copy.fountainScript })
  await editor.fill('INT. OLD MILL BARN - NIGHT\n\nMARA\nWatch the lantern.\n')
  await editor.blur()

  // Switch to Visualize -> Location scout and add a location scout entry
  await page.locator('.nav-rail-btn', { hasText: 'Visualize' }).click()
  await page.getByRole('link', { name: 'Location scout' }).click()
  await expect(page.getByRole('heading', { name: 'Location scout', level: 1 })).toBeVisible()
  await page.getByRole('textbox', { name: copy.captureScoutNewLocation }).fill('Old Mill Barn')
  await page.getByRole('textbox', { name: copy.captureScoutParking }).fill('Gravel lot fits 2 grip trucks')
  await page.getByRole('textbox', { name: copy.captureScoutNotes }).fill('20A panel east wall')
  await page.getByRole('button', { name: copy.captureScoutSave }).click()
  await expect(page.getByText(copy.captureScoutSaved)).toBeVisible()

  // Switch to Visualize -> Pre-vis and add a pre-vis clip entry
  await page.getByRole('link', { name: 'Pre-vis' }).click()
  await expect(page.getByRole('heading', { name: 'Pre-vis', level: 1 })).toBeVisible()
  await page.getByRole('textbox', { name: copy.capturePrevisTitle }).fill('Barn lantern push test')
  await page.getByRole('button', { name: copy.capturePrevisSave }).click()
  await expect(page.getByText(copy.capturePrevisSaved)).toBeVisible()

  // Full-project search bar (Ctrl+K) finds results across sections with section location labels
  await page.keyboard.press('Control+k')
  const search = page.getByRole('combobox', { name: copy.projectSearchLabel })
  await expect(search).toBeFocused()
  await search.fill('Barn')

  const listbox = page.getByRole('listbox', { name: copy.projectSearchLabel })
  await expect(listbox).toBeVisible()
  await expect(listbox).toContainText('Write · Script')
  await expect(listbox).toContainText('Visualize · Pre-vis')
  await expect(listbox).toContainText('Plan · Locations')

  // Clicking the Locations hit jumps directly to Plan -> Locations
  await listbox.getByRole('option', { name: /Plan · Locations/ }).click()
  await expect(page.getByRole('heading', { name: 'Locations', level: 1 })).toBeVisible()
  await expect(page.locator('input[value="Old Mill Barn"]')).toBeVisible()
  await axe(page, 'UX2 desktop locations after global search')
})

test('Stage UX2: tablet posture keeps rail slim and supports on-set Sides reader', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1024 })
  await page.goto('/')
  await page.getByRole('button', { name: copy.newProject }).click()
  await page.getByRole('link', { name: copy.newProject }).click()
  await expect(page.locator('html')).toHaveAttribute('data-posture', 'tablet')

  await page.getByRole('button', { name: copy.startWriting }).click()
  await page.getByRole('button', { name: copy.layoutFountain, exact: true }).click()
  const editor = page.getByRole('textbox', { name: copy.fountainScript })
  await editor.fill('INT. BARN - NIGHT\n\nMARA\nWe haul the crates at dawn.\n')
  await editor.blur()

  // Open Shoot phase on tablet rail -> Sides
  await page.locator('.nav-rail-btn', { hasText: 'Shoot' }).click()
  await page.getByRole('link', { name: 'Sides' }).click()
  await expect(page.getByRole('heading', { name: 'Sides', level: 1 })).toBeVisible()

  await page.getByRole('checkbox', { name: /INT\. BARN - NIGHT/ }).check()
  const reader = page.getByRole('region', { name: copy.sidesModeReader })
  await expect(reader).toBeVisible()
  const dialogueLine = reader.getByRole('button', { name: 'We haul the crates at dawn.' })
  await dialogueLine.click()
  await expect(dialogueLine).toHaveAttribute('aria-pressed', 'true')
  await axe(page, 'UX2 tablet sides reader')
})

test('Stage UX2: phone posture uses off-screen drawers, bottom bar, and field capture with zero overflow', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: copy.newProject }).click()
  await page.getByRole('link', { name: copy.newProject }).click()
  await expect(page.locator('html')).toHaveAttribute('data-posture', 'phone')

  // Bottom bar opens Ideas directly
  await page.locator('.phone-bottom-bar').getByRole('link', { name: 'Ideas' }).click()
  await expect(page.getByRole('heading', { name: 'Ideas', level: 1 })).toBeVisible()

  await page.getByRole('textbox', { name: copy.captureIdeaTitle }).fill('Rain on tin roof')
  await page.getByRole('textbox', { name: copy.captureIdeaText }).fill('Record ambient rain before Mara enters.')
  await page.getByRole('button', { name: copy.captureSaveIdea }).click()
  await expect(page.locator('.capture-list')).toContainText('Rain on tin roof')

  // Off-screen left Sections drawer opens and navigates
  await page.locator('.phone-bottom-bar').getByRole('button', { name: copy.navSectionsLabel }).click()
  const leftDrawer = page.locator('.phone-drawer-left.open')
  await expect(leftDrawer).toBeVisible()
  await leftDrawer.getByRole('link', { name: 'Locations' }).click()
  await expect(page.getByRole('heading', { name: 'Locations', level: 1 })).toBeVisible()

  // Off-screen right Details/Tools drawer opens with Sync buttons
  await page.locator('.phone-bottom-bar').getByRole('button', { name: copy.detailsDrawerToggle }).click()
  const rightDrawer = page.locator('.phone-drawer-right.open')
  await expect(rightDrawer).toBeVisible()
  await expect(rightDrawer.getByRole('button', { name: copy.syncSendFile })).toBeVisible()
  await rightDrawer.getByRole('button', { name: copy.close }).click()

  const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)
  expect(noOverflow).toBe(true)
  await axe(page, 'UX2 phone posture')
})

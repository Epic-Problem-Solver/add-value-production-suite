import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy, fill } from '../../src/ui/copy'
import { openSection } from './helpers/nav'

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad, label).toEqual([])
}

test('tailored project presets limit initial tools and make exposing other tools effortless', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')

  // Create a Short Film Starter project from Home
  await page.getByRole('button', { name: copy.newProject }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByLabel(copy.projectTitle).fill('Weekend Short')
  await dialog.getByRole('radio', { name: /Short Film Starter/ }).click()
  await axe(page, 'new project dialog with presets')
  await dialog.getByRole('button', { name: copy.createProject }).click()

  // Opens on Script; Breakdown & Shoot phases are hidden because no tools in them are active
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await expect(page.locator('.nav-rail-btn', { hasText: 'Write' })).toBeVisible()
  await expect(page.locator('.nav-rail-btn', { hasText: 'Visualize' })).toBeVisible()
  await expect(page.locator('.nav-rail-btn', { hasText: 'Plan' })).toBeVisible()
  await expect(page.locator('.nav-rail-btn', { hasText: 'Project' })).toBeVisible()
  await expect(page.locator('.nav-rail-btn', { hasText: 'Breakdown' })).toHaveCount(0)
  await expect(page.locator('.nav-rail-btn', { hasText: 'Shoot' })).toHaveCount(0)

  // Sidebar footer exposes hidden tools with one click
  const moreBtn = page.getByRole('button', { name: fill(copy.workspaceMoreToolsCount, { n: '19' }) })
  await expect(moreBtn).toBeVisible()
  await moreBtn.click()

  const toolkitDialog = page.getByRole('dialog', { name: copy.workspaceToolkitHeading })
  await expect(toolkitDialog).toBeVisible()
  await axe(page, 'project toolkit dialog')

  // Filter for Budget and click Enable & open
  await toolkitDialog.getByPlaceholder(copy.workspaceFilterToolsPlaceholder).fill('Budget')
  await toolkitDialog.getByRole('button', { name: copy.workspaceEnableAndOpen }).click()

  await expect(page.getByRole('heading', { name: 'Budget', level: 1 })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Budget', exact: true })).toBeVisible()

  // Search-to-enable via Ctrl+K exposes a hidden tool (Call sheets) directly
  await page.keyboard.press('Control+k')
  const search = page.getByRole('combobox', { name: copy.projectSearchLabel })
  await search.fill('Call sheets')
  const listbox = page.getByRole('listbox', { name: copy.projectSearchLabel })
  await expect(listbox).toContainText('Hidden · Shoot')
  await listbox.getByRole('option', { name: /Call sheets/ }).click()

  await expect(page.getByRole('heading', { name: 'Call sheets', level: 1 })).toBeVisible()
  await expect(page.locator('.nav-rail-btn', { hasText: 'Shoot' })).toBeVisible()

  // Switch preset to TV Series in Settings and verify persistence + Home preset badge
  await openSection(page, 'Settings')
  await page.getByRole('button', { name: /TV Series/ }).click()
  await expect(page.locator('.toolkit-format-pill')).toHaveText(copy.workspaceFormatEpisodic)
  await expect(page.locator('.nav-rail-btn', { hasText: 'Breakdown' })).toBeVisible()

  await page.reload()
  await expect(page.locator('.toolkit-format-pill')).toHaveText(copy.workspaceFormatEpisodic)

  await page.getByRole('link', { name: copy.appName }).click()
  await expect(page.locator('.project-preset-badge')).toHaveText('TV Series')
})

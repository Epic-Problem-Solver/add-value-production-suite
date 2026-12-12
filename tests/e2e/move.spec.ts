import { openSection } from './helpers/nav'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy, fill } from '../../src/ui/copy'

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad).toEqual([])
}

const script = ['INT. BARN - DAY', '', 'She waits.', '', 'EXT. ROAD - NIGHT', '', 'A car passes.', ''].join('\n')

test('keyboard and drag schedule a scene, and a day break stays out of the boneyard', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'barn.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(script),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await openSection(page, 'Stripboard')
  await expect(page.getByRole('heading', { name: 'Boneyard (2)' })).toBeVisible()

  const sceneOne = page.getByRole('button', { name: 'Move strip, scene 1', exact: true })
  await sceneOne.focus()
  await page.keyboard.press('d')
  const day = page.getByRole('button', { name: 'Move strip, Day 1', exact: true })
  await expect(day).toBeVisible()

  await sceneOne.focus()
  await page.keyboard.press('Space')
  await expect(sceneOne).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('li', { has: day })).toHaveAttribute('data-over', 'true')
  await page.keyboard.press('Space')
  await expect(page.getByText(fill(copy.sceneMoved, { scene: '1', day: '1', position: '1' }))).toBeVisible()

  const sceneTwoRow = page.locator('[data-paper="ext-night"]')
  await day.focus()
  await page.keyboard.press('Space')
  await expect(day).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('[data-paper="int-day"]')).toHaveAttribute('data-over', 'true')
  await page.keyboard.press('ArrowDown')
  await expect(sceneTwoRow).toHaveAttribute('data-over', 'true')
  await page.keyboard.press('Space')
  await expect(page.getByText(copy.dayBreakBoneyard)).toBeVisible()
  await expect(day).toBeVisible()

  const sceneTwo = page.getByRole('button', { name: 'Move strip, scene 2', exact: true })
  await sceneTwo.dragTo(page.locator('[data-paper="int-day"]'), { steps: 12 })
  await expect(page.getByText(fill(copy.sceneMoved, { scene: '2', day: '1', position: '1' }))).toBeVisible()

  await page.getByRole('textbox', { name: copy.bannerText }).fill('Lunch')
  await page.getByRole('combobox', { name: copy.bannerType }).selectOption({ label: copy.bannerMeal })
  await page.getByRole('button', { name: copy.addBanner }).click()
  await expect(page.locator('li', { hasText: 'Lunch' })).toBeVisible()

  await page.locator('[data-paper="int-day"]').getByRole('button', { name: copy.deleteStrip }).click()
  await expect(page.getByText(copy.stripToBoneyardUndo)).toBeVisible()
  await page.getByRole('button', { name: copy.undo }).click()
  await expect(page.locator('[data-paper="int-day"]')).toBeVisible()
  await axe(page)
})

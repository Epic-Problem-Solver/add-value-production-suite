import { openSection } from './helpers/nav'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'

const tinyPng = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00,
  0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00,
  0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00, 0x00, 0x03, 0x01, 0x01, 0x00, 0x18,
  0xdd, 0x8d, 0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
])

const script = [
  'INT. BARN - DAY',
  '',
  'MAE opens the weathered door.',
  '',
  'EXT. FIELD - NIGHT',
  '',
  'A lantern swings in the wind.',
].join('\n')

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad, label).toEqual([])
}

test('shot lists work without a screenplay, reorder, duplicate, colour-code, move between lists, and bulk upload', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await page.getByRole('button', { name: copy.newProject }).click()
  await page.getByRole('link', { name: copy.newProject }).click()

  await openSection(page, 'Shot lists')
  await expect(page.getByRole('heading', { name: 'Shot lists', level: 1 })).toBeVisible()
  await expect(page.getByText(copy.shotListsEmpty)).toBeVisible()

  await page.getByRole('textbox', { name: copy.shotListName }).fill('Main Unit')
  await page.getByRole('button', { name: copy.addShotList }).click()
  await page.getByRole('textbox', { name: copy.shotListName }).fill('B-Unit')
  await page.getByRole('button', { name: copy.addShotList }).click()
  await page.getByRole('combobox', { name: copy.selectShotList, exact: true }).selectOption({ label: 'Main Unit' })

  await page.getByRole('textbox', { name: copy.shotNumber }).fill('1')
  await page.getByRole('textbox', { name: copy.shotDescription }).fill('Opening crane shot')
  await page.getByLabel(copy.shotColor).selectOption('chip-vehicles')
  await page.getByRole('button', { name: copy.addShot, exact: true }).click()
  await expect(page.getByText('Opening crane shot')).toBeVisible()

  await page.getByRole('button', { name: `${copy.duplicateShot} 1` }).click()
  await expect(page.locator('.shot-card')).toHaveCount(2)

  await page.getByRole('button', { name: `${copy.moveUp} 1A` }).click()
  await expect(page.locator('.shot-card .shot-badge').first()).toHaveText('1A')

  // Move shot 1A to B-Unit, then Undo brings it back.
  await page.getByLabel(`${copy.moveToList} 1A`).selectOption({ label: 'B-Unit' })
  await expect(page.locator('.shot-card')).toHaveCount(1)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+z')
  await expect(page.locator('.shot-card')).toHaveCount(2)

  // Bulk upload two shot images at once.
  await page.getByLabel(copy.bulkUploadShots).setInputFiles([
    { name: 'wide-barn.png', mimeType: 'image/png', buffer: tinyPng },
    { name: 'closeup-door.png', mimeType: 'image/png', buffer: tinyPng },
  ])
  await expect(page.locator('.shot-card')).toHaveCount(4)
  await expect(page.locator('.shot-card img')).toHaveCount(2)
  await axe(page, 'shot lists view')
})

test('storyboards bulk upload, tag script lines, transfer frames to shot lists, and export PDF/CSV', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.addInitScript(() => {
    const target = window as Window & {
      showSaveFilePicker?: (opts?: { suggestedName?: string }) => Promise<FileSystemFileHandle>
    }
    target.showSaveFilePicker = async (opts) => {
      const root = await navigator.storage.getDirectory()
      return root.getFileHandle(opts?.suggestedName ?? 'export.bin', { create: true })
    }
  })

  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'barn.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(script),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()

  // Storyboards: create board, bulk upload frames, tag from script, filter by scene, export PDF & CSV.
  await openSection(page, 'Storyboards')
  await page.getByRole('textbox', { name: copy.storyboardName }).fill('Act 1 Boards')
  await page.getByRole('button', { name: copy.addStoryboard }).click()

  await page.getByLabel(copy.bulkUploadFrames).setInputFiles([
    { name: 'frame-a.png', mimeType: 'image/png', buffer: tinyPng },
    { name: 'frame-b.png', mimeType: 'image/png', buffer: tinyPng },
  ])
  await expect(page.locator('.frame-card')).toHaveCount(2)
  await expect(page.locator('.frame-card img')).toHaveCount(2)

  await page.locator('summary', { hasText: copy.tagFrameHeading }).click()
  await page.getByRole('button', { name: copy.addFrameFromLine }).first().click()
  await expect(page.locator('.frame-card')).toHaveCount(3)

  await page.getByLabel(copy.filterByScene).selectOption({ index: 1 })
  await expect(page.locator('.frame-card')).toHaveCount(1)
  await page.getByLabel(copy.filterByScene).selectOption('')
  await expect(page.locator('.frame-card')).toHaveCount(3)

  await page.getByRole('button', { name: copy.exportStoryboardPdf }).click()
  await expect(page.locator('main').getByRole('status')).toHaveText(copy.storyboardSaved)
  await page.getByRole('button', { name: copy.exportStoryboardCsv }).click()
  await expect(page.locator('main').getByRole('status')).toHaveText(copy.storyboardSaved)
  await axe(page, 'storyboards view')

  // Shot lists: create list, tag shot from script line, transfer storyboard frame with image, export PDF & CSV.
  await openSection(page, 'Shot lists')
  await page.getByRole('textbox', { name: copy.shotListName }).fill('Day 1 Shots')
  await page.getByRole('button', { name: copy.addShotList }).click()

  await page.locator('summary', { hasText: copy.shotTaggerHeading }).click()
  await page.getByRole('button', { name: copy.addShotFromLine }).first().click()
  await expect(page.locator('.shot-card')).toHaveCount(1)

  await page.locator('summary', { hasText: copy.transferFromStoryboard }).click()
  await page.getByRole('button', { name: copy.transferFrame }).first().click()
  await expect(page.locator('.shot-card')).toHaveCount(2)
  await expect(page.locator('.shot-card img')).toHaveCount(1)

  await page.getByRole('button', { name: copy.exportShotListPdf }).click()
  await expect(page.locator('main').getByRole('status')).toHaveText(copy.shotListSaved)
  await page.getByRole('button', { name: copy.exportShotListCsv }).click()
  await expect(page.locator('main').getByRole('status')).toHaveText(copy.shotListSaved)
})

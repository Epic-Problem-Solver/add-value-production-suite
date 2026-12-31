import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'
import { openSection } from './helpers/nav'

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

async function fits(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)
}

async function mockSavePicker(page: Page) {
  await page.addInitScript(() => {
    const target = window as Window & {
      showSaveFilePicker?: (opts?: { suggestedName?: string }) => Promise<FileSystemFileHandle>
    }
    target.showSaveFilePicker = async (opts) => {
      const root = await navigator.storage.getDirectory()
      return root.getFileHandle(opts?.suggestedName ?? 'export.bin', { create: true })
    }
  })
}

async function setupProjectWithScript(page: Page) {
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'barn.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(script),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await expect(page.getByRole('heading', { name: 'Breakdown', level: 1 })).toBeVisible()
}

test('Shot Designer: room template, motion paths, camera auto-track, 180-degree line, layers, and Shot List sync', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mockSavePicker(page)
  await setupProjectWithScript(page)

  await openSection(page, 'Shot designer')
  await expect(page.getByRole('heading', { name: 'Shot designer', level: 1 })).toBeVisible()

  await page.getByRole('textbox', { name: copy.floorPlanName }).fill('Barn Confrontation')
  await page.getByRole('button', { name: copy.addFloorPlan }).click()

  // Insert quick room (5 walls + 1 door = 6 items)
  await page.getByRole('button', { name: copy.shotDesignerInsertRoom }).click()
  await expect(page.locator('.floorplan-item')).toHaveCount(6)

  // Add Actor 1 + motion mark
  await page.getByRole('button', { name: copy.floorPlanKindActor, exact: true }).click()
  await page.getByRole('button', { name: copy.floorPlanAddCenter }).click()
  await page.getByRole('button', { name: copy.shotDesignerAddMark, exact: true }).click()
  await expect(page.locator('.sd-waypoint')).toHaveCount(1)

  // Add Actor 2 and enable 180-degree line of action
  await page.getByRole('button', { name: copy.floorPlanKindActor, exact: true }).click()
  await page.getByRole('button', { name: copy.floorPlanAddCenter }).click()
  await page.getByRole('button', { name: copy.shotDesignerAxis180, exact: true }).click()
  await expect(page.locator('.sd-axis-180')).toBeVisible()

  // Add Camera with Dolly rig and auto-track Actor 1
  await page.getByRole('button', { name: copy.floorPlanKindCamera, exact: true }).click()
  await page.getByRole('button', { name: copy.floorPlanAddCenter }).click()
  await page.getByLabel(copy.shotDesignerCameraRig).selectOption('dolly')
  await page.getByLabel(copy.shotDesignerTrackActor).selectOption({ index: 1 })

  // Scrub playhead and play/reset
  const playhead = page.getByLabel(copy.shotDesignerTime)
  await playhead.fill('500')
  await expect(page.locator('.sd-transport')).toContainText('4.0s / 8.0s')
  await page.getByRole('button', { name: copy.shotDesignerReset }).click()
  await expect(page.locator('.sd-transport')).toContainText('0.0s / 8.0s')

  // Switch to Lighting plot preset (hides camera) then restore All layers
  await page.getByRole('button', { name: copy.shotDesignerPresetLighting }).click()
  await expect(page.locator('.floorplan-item[data-kind="camera"]')).toHaveCount(0)
  await page.getByRole('button', { name: copy.shotDesignerPresetAll }).click()
  await expect(page.locator('.floorplan-item[data-kind="camera"]')).toHaveCount(1)

  // Sync camera to Shot List and verify in Shot lists module
  await page.getByRole('tab', { name: /^Shots/ }).click()
  await page.getByRole('button', { name: copy.shotDesignerSyncToList }).click()
  await expect(page.locator('main').getByRole('status')).toHaveText(copy.shotDesignerSyncedStatus)

  await axe(page, 'shot designer desktop')

  await openSection(page, 'Shot lists')
  await expect(page.getByRole('heading', { name: 'Shot lists', level: 1 })).toBeVisible()
  await expect(page.locator('main')).toContainText('Barn Confrontation — Shots')
  await expect(page.locator('main')).toContainText('Cam A')
  await expect(page.locator('main')).toContainText('Dolly')

  await openSection(page, 'Shot designer')
  await expect(page.getByRole('heading', { name: 'Shot designer', level: 1 })).toBeVisible()

  // Test Setups tab: Scene Freeze snapshot + Coverage Template insertion
  await page.getByRole('tab', { name: 'Setups' }).click()
  await page.getByPlaceholder(copy.shotDesignerFreezePlaceholder).fill('Option A — Original')
  await page.getByRole('button', { name: copy.shotDesignerFreezeSave }).click()
  await expect(page.locator('.sd-freeze-list')).toContainText('Option A — Original')

  const beforeTemplate = await page.locator('.floorplan-item').count()
  await page.getByRole('button', { name: /2-Person OTS/ }).click()
  await expect(page.locator('.floorplan-item')).toHaveCount(beforeTemplate + 4)

  // Floating quick-action bar appears for selected items; Restore snapshot brings back original count
  await expect(page.locator('.sd-float-actions')).toBeVisible()
  await page.getByRole('button', { name: 'Restore' }).click()
  await expect(page.locator('.floorplan-item')).toHaveCount(beforeTemplate)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.floorplan-item[data-kind="camera"]').first().click()
  await expect(page.locator('.sd-float-actions')).toBeVisible()
  const portraitSvg = await page.locator('.floorplan-svg').boundingBox()
  const portraitActions = await page.locator('.sd-float-actions').boundingBox()
  const portraitZoom = await page.locator('.sd-zoom-pill').boundingBox()
  expect(portraitSvg && portraitActions && portraitActions.y).toBeGreaterThanOrEqual(
    (portraitSvg?.y ?? 0) + (portraitSvg?.height ?? 0) - 1,
  )
  expect(portraitSvg && portraitZoom && portraitZoom.y).toBeGreaterThanOrEqual(
    (portraitSvg?.y ?? 0) + (portraitSvg?.height ?? 0) - 1,
  )
  expect(portraitActions && portraitActions.height).toBeLessThanOrEqual(84)
  expect(await fits(page)).toBe(true)
  await axe(page, 'shot designer mobile portrait')

  await page.setViewportSize({ width: 844, height: 390 })
  await expect(page.locator('html')).toHaveAttribute('data-posture', 'phone')
  await expect(page.locator('html')).toHaveAttribute('data-orientation', 'landscape')
  const landscapeSvg = await page.locator('.floorplan-svg').boundingBox()
  const landscapeActions = await page.locator('.sd-float-actions').boundingBox()
  expect(landscapeSvg && landscapeActions && landscapeActions.y).toBeGreaterThanOrEqual(
    (landscapeSvg?.y ?? 0) + (landscapeSvg?.height ?? 0) - 1,
  )
  expect(await fits(page)).toBe(true)
  await axe(page, 'shot designer mobile landscape')

  await page.setViewportSize({ width: 360, height: 800 })
  expect(await fits(page)).toBe(true)
  await axe(page, 'shot designer 360px')
})

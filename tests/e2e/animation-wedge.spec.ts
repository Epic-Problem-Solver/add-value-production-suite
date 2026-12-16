import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'
import { openSection } from './helpers/nav'

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad, label).toEqual([])
}

test('animation starting wedge: preset, sketch layers, 12fps animatic camera move, pipeline matrix, and OTIO import', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')

  // 1. Create an Animation (2D / 3D) project
  await page.getByRole('button', { name: copy.newProject }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel(copy.projectTitle).fill('Sky Lantern')
  await dialog.getByRole('radio', { name: /Animation \(2D \/ 3D\)/ }).click()
  await dialog.getByRole('button', { name: copy.createProject }).click()

  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()

  // 2. Verify animation categories in Elements & add an element
  await openSection(page, 'Elements')
  await page.getByText('Categories (9)').click()
  await expect(page.getByRole('textbox', { name: 'Category name, Voice cast' })).toHaveValue('Voice cast')
  await expect(page.getByRole('textbox', { name: 'Category name, Characters & rigs' })).toHaveValue(
    'Characters & rigs',
  )
  await page.getByRole('button', { name: copy.elementsNewElementToggle }).click()
  await page.getByLabel(copy.elementName).fill('Kai (Hero Rig)')
  await page.getByRole('checkbox', { name: /Characters & rigs/ }).check()
  await page.getByRole('button', { name: copy.addElement }).click()
  await expect(page.getByText('Kai (Hero Rig)')).toBeVisible()

  // 3. Create Storyboard with 2 frames, test SketchCanvas layers + stepping, then 12fps Animatic + Camera Move
  await openSection(page, 'Storyboards')
  await page.getByLabel(copy.storyboardName).fill('Seq 01')
  await page.getByRole('button', { name: copy.addStoryboard }).click()

  await page.getByLabel(copy.frameTitle).fill('Lantern Wakes')
  await page.getByRole('button', { name: copy.addFrame }).click()
  await page.getByLabel(copy.frameTitle).fill('Hero Leaps')
  await page.getByRole('button', { name: copy.addFrame }).click()

  // Open SketchCanvas on frame 1, verify 3 layers & stepping to frame 2
  await page.getByRole('button', { name: `${copy.sketchFrame} 1` }).click()
  const sketchDialog = page.getByRole('dialog')
  await expect(sketchDialog).toBeVisible()
  await expect(sketchDialog.getByRole('button', { name: copy.sketchLayerBg })).toBeVisible()
  await expect(sketchDialog.getByRole('button', { name: copy.sketchLayerChar })).toBeVisible()
  await expect(sketchDialog.getByRole('button', { name: copy.sketchLayerNotes })).toBeVisible()
  await sketchDialog.getByRole('button', { name: copy.sketchLayerBg }).click()
  await sketchDialog.getByRole('button', { name: copy.sketchStepNext }).click()
  await expect(sketchDialog.getByRole('heading', { name: /frame 2/i })).toBeVisible()
  await sketchDialog.getByRole('button', { name: copy.sketchSave }).click()
  await expect(sketchDialog).toBeHidden()

  // Switch to Animatic, set 12fps, set frame count & Truck in camera move
  await page.getByRole('tab', { name: copy.storyboardModeAnimatic }).click()
  await page.getByLabel(copy.animaticFpsLabel).selectOption('12')
  await page.getByLabel(`${copy.animaticCameraMove} 1`).selectOption('truck-in')
  await expect(page.getByTestId('animatic-footage')).toContainText('000+00')
  await axe(page, 'animatic with 12fps and camera move')

  // 4. Open Animation Pipeline Matrix, sync from Storyboard, cycle stage statuses, inspect Quota & Burndown
  await openSection(page, 'Pipeline')
  await expect(page.getByRole('heading', { name: 'Pipeline', level: 1 })).toBeVisible()
  await page.getByRole('button', { name: copy.pipelineSyncStoryboard }).click()
  await expect(page.getByText('SQ01_SH001')).toBeVisible()
  await expect(page.getByText('SQ01_SH002')).toBeVisible()

  // Cycle a stage status pill
  const firstStageBtn = page.getByRole('button', { name: /SQ01_SH001 Storyboard/ })
  await firstStageBtn.click()
  await expect(firstStageBtn).toHaveText('WIP')
  await axe(page, 'pipeline shots matrix')

  // Import breakdown element into Asset Tracker
  await page.getByRole('tab', { name: new RegExp(copy.pipelineTabAssets) }).click()
  await page.getByRole('button', { name: copy.pipelineImportBreakdownAssets }).click()
  await expect(page.getByText('Kai (Hero Rig)')).toBeVisible()
  await axe(page, 'pipeline asset tracker')

  // Switch to Quota & Burndown tab
  await page.getByRole('tab', { name: copy.pipelineTabQuota }).click()
  await expect(page.getByText(copy.pipelineSettingsHeading)).toBeVisible()
  await axe(page, 'pipeline quota burndown')

  // 5. Open Pre-vis and test OTIO round-trip import
  await openSection(page, 'Pre-vis')
  const otioPayload = JSON.stringify({
    OTIO_SCHEMA: 'Timeline.1',
    name: 'Blender VSE Edit',
    global_start_time: { OTIO_SCHEMA: 'RationalTime.1', value: 0, rate: 12 },
    tracks: {
      OTIO_SCHEMA: 'Stack.1',
      name: 'tracks',
      markers: [],
      children: [
        {
          OTIO_SCHEMA: 'Track.1',
          name: 'V1',
          kind: 'Video',
          children: [
            {
              OTIO_SCHEMA: 'Clip.2',
              name: 'SQ01_SH010',
              source_range: {
                OTIO_SCHEMA: 'TimeRange.1',
                start_time: { OTIO_SCHEMA: 'RationalTime.1', value: 0, rate: 12 },
                duration: { OTIO_SCHEMA: 'RationalTime.1', value: 36, rate: 12 },
              },
              media_reference: { OTIO_SCHEMA: 'MissingReference.1', name: 'SQ01_SH010' },
            },
          ],
        },
      ],
    },
  })
  await page.locator('.previs-otio-import-btn input[type="file"]').first().setInputFiles({
    name: 'blender-edit.otio',
    mimeType: 'application/json',
    buffer: Buffer.from(otioPayload, 'utf8'),
  })
  await expect(page.getByText(/Imported OpenTimelineIO sequence "Blender VSE Edit"/)).toBeVisible()
  await expect(page.getByText(/12 fps · 36f/)).toBeVisible()
})

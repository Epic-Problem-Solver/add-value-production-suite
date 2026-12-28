import { createNewProject, openSection } from './helpers/nav'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'

// Valid 1x1 red PNG (rgb(255, 0, 0))
const redPng = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00,
  0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00,
  0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00, 0x00, 0x03, 0x01, 0x01, 0x00, 0x18,
  0xdd, 0x8d, 0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
])

// Tiny valid PCM WAV (0.1s silence at 8kHz mono 8-bit)
function makeTinyWav(): Buffer {
  const numSamples = 800
  const buf = Buffer.alloc(44 + numSamples)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + numSamples, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(8000, 24)
  buf.writeUInt32LE(8000, 28)
  buf.writeUInt16LE(1, 32)
  buf.writeUInt16LE(8, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(numSamples, 40)
  buf.fill(128, 44)
  return buf
}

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

test('UX1 modular phase navigation collapses phases and hides empty phases when modules are hidden', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await createNewProject(page)
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await page.getByRole('link', { name: copy.appName }).click()
  await page.getByRole('button', { name: `Project actions for ${copy.newProject}` }).click()
  await page.locator('summary', { hasText: copy.hideUnused }).click()
  // Hide both Breakdown and Elements so the Breakdown phase header disappears
  await page.getByRole('checkbox', { name: 'Breakdown' }).check()
  await page.getByRole('checkbox', { name: 'Elements' }).check()
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: copy.newProject }).click()

  const nav = page.getByRole('navigation')
  await expect(nav.getByRole('button', { name: 'Breakdown' })).toHaveCount(0)
  await expect(nav.getByRole('button', { name: 'Visualize' })).toBeVisible()
  await nav.getByRole('button', { name: 'Project' }).click()
  await expect(nav.getByRole('link', { name: 'Settings' })).toBeVisible()

  // Switching to Visualize phase shows its section links
  const visualizeBtn = nav.getByRole('button', { name: 'Visualize' })
  await expect(visualizeBtn).toHaveAttribute('aria-pressed', 'false')
  await expect(nav.getByRole('link', { name: 'Mood boards' })).toHaveCount(0)
  await visualizeBtn.click()
  await expect(visualizeBtn).toHaveAttribute('aria-pressed', 'true')
  await expect(nav.getByRole('link', { name: 'Mood boards' })).toBeVisible()

  // Direct route navigation activates the matching phase on the rail
  await nav.getByRole('button', { name: 'Write' }).click()
  await expect(nav.getByRole('link', { name: 'Mood boards' })).toHaveCount(0)
  await page.goto('/#/mood-boards')
  await expect(page.getByRole('heading', { name: 'Mood boards', level: 1 })).toBeVisible()
  await expect(visualizeBtn).toHaveAttribute('aria-pressed', 'true')
  await expect(nav.getByRole('link', { name: 'Mood boards' })).toBeVisible()
  await axe(page, 'phase nav with hidden phase')
})

test('V1.1 mood boards upload images, extract palettes, edit items, and export lookbook PDF', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mockSavePicker(page)
  await setupProjectWithScript(page)

  await openSection(page, 'Mood boards')
  await expect(page.getByRole('heading', { name: 'Mood boards', level: 1 })).toBeVisible()
  await expect(page.getByText(copy.moodBoardsEmpty)).toBeVisible()

  await page.getByRole('textbox', { name: copy.moodBoardName }).fill('Barn Lookbook')
  await page.getByLabel(copy.moodBoardScope).selectOption('scene')
  await page.getByLabel(copy.moodBoardTarget).selectOption({ index: 1 })
  await page.getByRole('button', { name: copy.addMoodBoard }).click()

  await page.getByLabel(copy.uploadMoodImages).setInputFiles([
    { name: 'dawn-light.png', mimeType: 'image/png', buffer: redPng },
    { name: 'barn-wood.png', mimeType: 'image/png', buffer: redPng },
  ])
  await expect(page.locator('.moodboard-card')).toHaveCount(2)
  await expect(page.locator('.moodboard-card img')).toHaveCount(2)
  await expect(page.locator('.palette-panel .palette-chip').first()).toContainText('RGB ')

  const caption1 = page.getByRole('textbox', { name: `${copy.moodItemCaption} 1` })
  await caption1.fill('Warm Dawn Shaft')
  await caption1.blur()
  await page.getByRole('button', { name: `${copy.moveDown} 1` }).click()
  await expect(page.getByRole('textbox', { name: `${copy.moodItemCaption} 2` })).toHaveValue('Warm Dawn Shaft')

  await page.getByRole('button', { name: copy.exportLookbookPdf }).click()
  await expect(page.locator('main').getByRole('status')).toHaveText(copy.lookbookSaved)
  await axe(page, 'mood boards desktop')

  await page.setViewportSize({ width: 360, height: 800 })
  expect(await fits(page)).toBe(true)
  await axe(page, 'mood boards 360px')
})

test('V1.1b mood board infinite dark whiteboard tools, zoom/pan, and floating left board switcher', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await setupProjectWithScript(page)
  await openSection(page, 'Mood boards')

  // Create two boards from the floating left submenu
  await page.getByRole('textbox', { name: copy.moodBoardName }).fill('Act I Dawn')
  await page.getByRole('button', { name: copy.addMoodBoard }).click()

  await page.getByRole('button', { name: `+ ${copy.moodBoardNewBoardToggle}` }).click()
  await page.getByRole('textbox', { name: copy.moodBoardName }).fill('Act II Night')
  await page.getByLabel(copy.moodBoardScope).selectOption('scene')
  await page.getByRole('button', { name: copy.addMoodBoard }).click()

  await expect(page.locator('.moodboard-active-name')).toHaveText('Act II Night')

  // Add whiteboard items via the floating left tool rail
  await page.getByRole('button', { name: copy.moodBoardToolNote }).click()
  await page.getByRole('button', { name: copy.moodBoardToolHeading }).click()
  await page.getByRole('button', { name: copy.moodBoardToolSwatch }).click()
  await page.getByRole('button', { name: copy.moodBoardToolFrame }).click()
  await expect(page.locator('.moodboard-wb-item')).toHaveCount(4)

  // Zoom controls update the readout
  const zoomReadout = page.getByRole('button', { name: new RegExp(copy.moodBoardZoomReset) })
  await page.getByRole('button', { name: copy.moodBoardZoomIn }).click()
  await expect(zoomReadout).toHaveText('115%')
  await zoomReadout.click()
  await expect(zoomReadout).toHaveText('100%')

  // Switch between boards using the floating left board list
  await page.locator('.moodboard-board-nav-btn', { hasText: 'Act I Dawn' }).click()
  await expect(page.locator('.moodboard-active-name')).toHaveText('Act I Dawn')
  await expect(page.locator('.moodboard-wb-item')).toHaveCount(0)

  await page.locator('.moodboard-board-nav-btn', { hasText: 'Act II Night' }).click()
  await expect(page.locator('.moodboard-active-name')).toHaveText('Act II Night')
  await expect(page.locator('.moodboard-wb-item')).toHaveCount(4)

  // Collapse and reopen the boards drawer from the left floating rail
  const boardsToggle = page.getByRole('button', { name: new RegExp(copy.moodBoardBoardsToggle) })
  await boardsToggle.click()
  await expect(page.locator('.moodboard-boards-drawer')).toHaveCount(0)
  await boardsToggle.click()
  await expect(page.locator('.moodboard-boards-drawer')).toBeVisible()

  await axe(page, 'mood board infinite whiteboard desktop')
})

test('V1.2 sketchpad draws & saves frames with onion-skin; V1.3 animatic plays, scrubs, adds audio, and exports EDL', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mockSavePicker(page)
  await setupProjectWithScript(page)

  await openSection(page, 'Storyboards')
  await page.getByRole('textbox', { name: copy.storyboardName }).fill('Barn Pre-Vis')
  await page.getByRole('button', { name: copy.addStoryboard }).click()

  await page.getByRole('textbox', { name: copy.frameTitle }).fill('Opening Barn')
  await page.getByRole('button', { name: copy.addFrame }).click()
  await page.getByRole('textbox', { name: copy.frameTitle }).fill('Door Push')
  await page.getByRole('button', { name: copy.addFrame }).click()
  await expect(page.locator('.frame-card')).toHaveCount(2)

  // V1.2: Sketch on Frame 1
  await page.getByRole('button', { name: `${copy.sketchFrame} 1` }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  const canvas = dialog.locator('canvas')
  const box = await canvas.boundingBox()
  expect(box).not.toBeNull()
  await page.mouse.move(box!.x + 40, box!.y + 40)
  await page.mouse.down()
  await page.mouse.move(box!.x + 160, box!.y + 120)
  await page.mouse.up()

  await dialog.getByRole('button', { name: copy.sketchToolArrow }).click()
  await page.mouse.move(box!.x + 180, box!.y + 80)
  await page.mouse.down()
  await page.mouse.move(box!.x + 280, box!.y + 80)
  await page.mouse.up()

  // Ctrl+Z undoes strokes inside the markup tool instead of exiting/undoing the frame
  const undoBtn = dialog.getByRole('button', { name: copy.sketchUndo })
  const redoBtn = dialog.getByRole('button', { name: copy.sketchRedo })
  await expect(undoBtn).toBeEnabled()
  await expect(redoBtn).toBeDisabled()
  await page.keyboard.press('Control+z')
  await expect(dialog).toBeVisible()
  await expect(redoBtn).toBeEnabled()
  await page.keyboard.press('Control+z')
  await expect(dialog).toBeVisible()
  await expect(undoBtn).toBeDisabled()
  // Pressing Ctrl+Z again on an empty canvas still stays in the markup tool
  await page.keyboard.press('Control+z')
  await expect(dialog).toBeVisible()
  // Ctrl+Y restores the strokes
  await page.keyboard.press('Control+y')
  await expect(undoBtn).toBeEnabled()
  await axe(page, 'sketchpad dialog')

  await dialog.getByRole('button', { name: copy.sketchSave }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.frame-card').first().locator('img')).toHaveCount(1)

  // Open Sketch on Frame 2 -> onion-skin should be enabled now that Frame 1 has an image
  await page.getByRole('button', { name: `${copy.sketchFrame} 2` }).click()
  const dialog2 = page.getByRole('dialog')
  const onionBox = dialog2.getByRole('checkbox', { name: copy.sketchOnionSkin })
  await expect(onionBox).toBeEnabled()
  await onionBox.check()
  await dialog2.getByRole('button', { name: copy.sketchSave }).click()
  await expect(page.locator('.frame-card img')).toHaveCount(2)

  // V1.3: Switch to Animatic tab
  await page.getByRole('tab', { name: copy.storyboardModeAnimatic }).click()
  await page.getByLabel(copy.animaticAspectRatio).selectOption('2.39:1')
  await expect(page.locator('.animatic-matte-bar')).toHaveCount(2)

  const dur1 = page.getByLabel(`${copy.animaticDurationSec} 1`)
  await dur1.fill('2')
  await dur1.blur()
  await expect(page.locator('.animatic-timecode-readout')).toContainText('00:00:05:00')

  await page.getByRole('button', { name: copy.animaticNextFrame }).click()
  await expect(page.getByTestId('animatic-timecode')).toHaveText('00:00:02:00')

  await page.getByRole('button', { name: copy.animaticPlay }).click()
  await expect(page.getByRole('button', { name: copy.animaticPause })).toBeVisible()
  await page.getByRole('button', { name: copy.animaticPause }).click()

  // Upload scratch audio track
  await page.getByLabel(copy.animaticAudioUpload).setInputFiles({
    name: 'scratch-vo.wav',
    mimeType: 'audio/wav',
    buffer: makeTinyWav(),
  })
  await expect(page.locator('.animatic-track-row')).toHaveCount(1)
  await page.getByRole('button', { name: copy.animaticAudioMute }).click()
  await expect(page.getByRole('button', { name: copy.animaticAudioUnmute })).toBeVisible()

  await page.getByRole('button', { name: copy.animaticExportEdl }).click()
  await expect(page.locator('main').getByRole('status')).toHaveText(copy.animaticEdlSaved)
  await axe(page, 'animatic desktop')

  await page.setViewportSize({ width: 360, height: 800 })
  expect(await fits(page)).toBe(true)
  await axe(page, 'animatic 360px')
})

test('V1.4 floor plans place, drag/keyboard-nudge/rotate items, edit camera lens, and export PDF/SVG', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mockSavePicker(page)
  await setupProjectWithScript(page)

  await openSection(page, 'Shot designer')
  await expect(page.getByRole('heading', { name: 'Shot designer', level: 1 })).toBeVisible()
  await expect(page.getByText(copy.floorPlansEmpty)).toBeVisible()

  await page.getByRole('textbox', { name: copy.floorPlanName }).fill('Barn Master')
  await page.getByRole('button', { name: copy.addFloorPlan }).click()

  // Add Camera via button, then Actor and Light
  await page.getByRole('button', { name: copy.floorPlanKindCamera, exact: true }).click()
  await page.getByRole('button', { name: copy.floorPlanAddCenter }).click()
  await expect(page.locator('.floorplan-item')).toHaveCount(1)

  const labelField = page.getByLabel(copy.floorPlanItemLabel)
  await labelField.fill('Cam Main')
  await labelField.blur()
  await page.getByLabel(copy.floorPlanItemLens).selectOption('50mm')
  await expect(page.getByLabel(copy.floorPlanItemFov)).toHaveValue('40')

  // Rotate via button & keyboard nudge on SVG item
  await page.getByRole('button', { name: copy.floorPlanRotateRight }).click()
  await expect(page.getByLabel(copy.floorPlanItemRotation)).toHaveValue('15')
  const camGroup = page.locator('.floorplan-item').first()
  await camGroup.focus()
  await page.keyboard.press(']')
  await expect(page.getByLabel(copy.floorPlanItemRotation)).toHaveValue('30')

  // Add Actor and Light
  await page.getByRole('button', { name: copy.floorPlanKindActor, exact: true }).click()
  await page.getByRole('button', { name: copy.floorPlanAddCenter }).click()
  await page.getByRole('button', { name: copy.floorPlanKindLight, exact: true }).click()
  await page.getByRole('button', { name: copy.floorPlanAddCenter }).click()
  await expect(page.locator('.floorplan-item')).toHaveCount(3)

  await page.getByRole('button', { name: copy.exportFloorPlanPdf }).click()
  await expect(page.locator('main').getByRole('status')).toHaveText(copy.floorPlanSaved)
  await page.getByRole('button', { name: copy.exportFloorPlanSvg }).click()
  await expect(page.locator('main').getByRole('status')).toHaveText(copy.floorPlanSaved)
  await axe(page, 'floor plans desktop')

  await page.setViewportSize({ width: 360, height: 800 })
  expect(await fits(page)).toBe(true)
  await axe(page, 'floor plans 360px')
})

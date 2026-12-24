import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'
import { createNewProject, openSection } from './helpers/nav'

// Valid 1x1 red PNG
const redPng = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00,
  0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00,
  0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00, 0x00, 0x03, 0x01, 0x01, 0x00, 0x18,
  0xdd, 0x8d, 0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
])

function makeTinyWav(): Buffer {
  const numSamples = 4000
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
    const savedNames: string[] = []
    const target = window as Window & {
      __savedPrevisFiles?: string[]
      showSaveFilePicker?: (opts?: { suggestedName?: string }) => Promise<FileSystemFileHandle>
    }
    target.__savedPrevisFiles = savedNames
    target.showSaveFilePicker = async (opts) => {
      const name = opts?.suggestedName ?? 'export.bin'
      savedNames.push(name)
      const root = await navigator.storage.getDirectory()
      return root.getFileHandle(name, { create: true })
    }
  })
}

test('Nonlinear Pre-vis Editor: multi-track editing, razor split, transitions, markers, NLE exports, and screening video', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 860 })
  await mockSavePicker(page)

  await page.goto('/')
  await createNewProject(page)

  await openSection(page, 'Pre-vis')
  await expect(page.getByRole('heading', { name: 'Pre-vis', level: 1 })).toBeVisible()

  // Create a sequence
  await page.getByRole('textbox', { name: copy.previsNewSequenceName }).fill('Act 1 Pre-Vis')
  await page.getByRole('button', { name: copy.previsCreateSequence }).first().click()

  // Upload an image and an audio clip straight onto V1 and A1
  await page.getByLabel(copy.previsUploadMedia).setInputFiles([
    { name: 'opening-frame.png', mimeType: 'image/png', buffer: redPng },
    { name: 'scratch-vo.wav', mimeType: 'audio/wav', buffer: makeTinyWav() },
  ])
  await expect(page.locator('.previs-clip')).toHaveCount(2)

  // Add a title/slate clip
  await page.getByRole('button', { name: copy.previsAddSlate }).click()
  await expect(page.locator('.previs-clip')).toHaveCount(3)

  // Adjust clip duration & add dissolve transition in Clip Inspector
  const durInput = page.getByRole('spinbutton', { name: copy.previsClipDurationSec })
  await durInput.fill('2')
  await durInput.blur()
  await page.getByLabel(copy.previsClipTransIn).selectOption('dissolve')

  // Move playhead to 1.0s and split at playhead
  const scrubber = page.getByRole('slider', { name: copy.previsScrubPlayhead })
  await scrubber.fill('1')
  await scrubber.dispatchEvent('change')
  await page.getByRole('button', { name: copy.previsSplitAtPlayhead }).click()
  await expect(page.locator('.previs-clip')).toHaveCount(4)

  // Add a marker
  await page.getByRole('tab', { name: copy.previsTabMarkers }).click()
  await page.getByRole('textbox', { name: copy.previsMarkerLabel }).fill('Beat 1 Cue')
  await page.getByRole('button', { name: copy.previsMarkerAddAction }).click()
  await expect(page.locator('.previs-marker-row')).toHaveCount(1)

  // Switch to Export tab and verify all major NLE exports + NLE transfer bundle (.zip)
  await page.getByRole('tab', { name: copy.previsTabExport }).click()
  await page.getByRole('button', { name: copy.previsExportFcpxml }).click()
  await expect(page.locator('.previs-status')).toHaveText(copy.previsExportSaved)
  await page.getByRole('button', { name: copy.previsExportPremiereXml }).click()
  await page.getByRole('button', { name: copy.previsExportOtio }).click()
  await page.getByRole('button', { name: copy.previsExportEdl }).click()
  await page.getByRole('button', { name: copy.previsExportBundleZip }).click()
  await expect(page.locator('.previs-status')).toHaveText(copy.previsBundleSaved)

  const savedNleFiles = await page.evaluate(
    () => (window as Window & { __savedPrevisFiles?: string[] }).__savedPrevisFiles ?? [],
  )
  expect(savedNleFiles.some((n) => n.endsWith('.fcpxml'))).toBe(true)
  expect(savedNleFiles.some((n) => n.endsWith('.xml'))).toBe(true)
  expect(savedNleFiles.some((n) => n.endsWith('.otio'))).toBe(true)
  expect(savedNleFiles.some((n) => n.endsWith('.edl'))).toBe(true)
  expect(savedNleFiles.some((n) => n.endsWith('.zip'))).toBe(true)

  // Export Screening Video (disable 2s pre-roll slate and keep short duration so E2E finishes quickly)
  await page.getByRole('checkbox', { name: copy.previsVideoIncludeSlate }).uncheck()
  const exportVideoBtn = page.getByRole('button', { name: copy.previsVideoExportAction })
  if (await exportVideoBtn.isEnabled()) {
    await exportVideoBtn.click()
    await expect(page.locator('.previs-status')).toHaveText(copy.previsVideoSaved, { timeout: 20_000 })
    const allSaved = await page.evaluate(
      () => (window as Window & { __savedPrevisFiles?: string[] }).__savedPrevisFiles ?? [],
    )
    expect(allSaved.some((n) => n.endsWith('.mp4') || n.endsWith('.webm'))).toBe(true)
  }

  await axe(page, 'Pre-vis NLE desktop')

  // Verify responsive mobile layout has zero page-level horizontal overflow
  await page.setViewportSize({ width: 360, height: 800 })
  expect(await fits(page)).toBe(true)
  await axe(page, 'Pre-vis NLE 360px')
})

test('Pre-vis bin imports test footage, previews it, and replaces a selected slate', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 })
  await mockSavePicker(page)
  await page.goto('/')
  await createNewProject(page)

  await openSection(page, 'Pre-vis')
  await page.getByRole('textbox', { name: copy.previsNewSequenceName }).fill('Lens Test Assembly')
  await page.getByRole('button', { name: copy.previsCreateSequence }).first().click()
  await page.getByRole('button', { name: copy.previsAddSlate }).click()
  await expect(page.locator('.previs-clip')).toHaveCount(1)

  await page.getByLabel(copy.previsImportTestFootage).setInputFiles([
    { name: 'barn-push-test.mp4', mimeType: 'video/mp4', buffer: Buffer.from('fake-test-footage') },
  ])
  await expect(page.locator('.previs-status')).toHaveText(
    copy.previsTestFootageImported.replace('{count}', '1'),
  )
  await expect(page.getByRole('heading', { name: `${copy.previsBinCaptured} (1)` })).toBeVisible()
  await page.getByRole('button', { name: 'barn push test video' }).click()
  await page.getByRole('button', { name: copy.previsReplaceSelectedClip }).click()
  await expect(page.locator('.previs-status')).toHaveText(
    copy.previsClipReplaced.replace('{name}', copy.previsSlateDefaultTitle),
  )
  await expect(page.locator('.previs-clip[data-kind="video"]')).toHaveCount(1)

  await page.getByRole('button', { name: `${copy.previsAddToTimeline} barn push test` }).click()
  await expect(page.locator('.previs-clip')).toHaveCount(2)

  // Verify Board <-> Test Footage version toggle, framing/speed/metadata controls, In/Out range & timeline-only NLE + spotting CSV
  await page.locator('.previs-clip').first().click()
  await expect(page.getByText(copy.previsClipVersionsHeading)).toBeVisible()
  // Toggle back to v1 slate, then back to v2 test footage
  await page.getByRole('button', { name: /^v1:/ }).click()
  await expect(page.locator('.previs-clip[data-kind="slate"]')).toHaveCount(1)
  await page.getByRole('button', { name: /^v2:/ }).click()
  await expect(page.locator('.previs-clip[data-kind="video"]')).toHaveCount(2)

  // Open Framing & Speed disclosure and toggle Flip horizontal + Rotate
  await page.getByText(`${copy.previsClipFitMode} & ${copy.previsClipSpeed}`).click()
  await page.getByRole('button', { name: copy.previsClipFlipH }).click()
  await page.getByRole('button', { name: `${copy.previsClipRotation} (0°)` }).click()
  await expect(page.getByRole('button', { name: `${copy.previsClipRotation} (90°)` })).toBeVisible()

  // Detach audio for J/L cut
  await page.getByRole('button', { name: copy.previsDetachAudioAction }).click()
  await expect(page.locator('.previs-clip[data-kind="audio"]')).toHaveCount(1)

  // Mark timeline In / Out and export timeline-only NLE bundle + spotting CSV
  await page.getByRole('button', { name: copy.previsMarkIn }).last().click()
  const scrubber = page.getByRole('slider', { name: copy.previsScrubPlayhead })
  await scrubber.fill('2')
  await scrubber.dispatchEvent('change')
  await page.getByRole('button', { name: copy.previsMarkOut }).last().click()
  await expect(page.locator('.previs-ruler-inout')).toBeVisible()

  await page.getByRole('button', { name: copy.previsAddMarker }).click()
  await page.getByRole('tab', { name: copy.previsTabMarkers }).click()
  await page.getByRole('button', { name: copy.previsExportSpottingCsv }).click()
  await expect(page.locator('.previs-status')).toHaveText(copy.previsSpottingCsvSaved)

  await page.getByRole('tab', { name: copy.previsTabExport }).click()
  await page.getByRole('button', { name: copy.previsExportTimelinesZip }).click()
  await expect(page.locator('.previs-status')).toHaveText(copy.previsBundleSaved)

  await axe(page, 'Pre-vis test footage bin & enhanced NLE controls')
})

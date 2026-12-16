import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'
import { createNewProject } from './helpers/nav'

function createTinyWavBuffer(): Buffer {
  // Minimal valid 1-channel 8kHz 8-bit PCM WAV (~0.1s silence)
  const sampleRate = 8000
  const numSamples = 800
  const buf = Buffer.alloc(44 + numSamples)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + numSamples, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate, 28)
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

test('Idea Capture (desktop): Obsidian header + textarea, top toolbar, separate & implanted playable voice memos', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await createNewProject(page)
  await expect(page.locator('html')).toHaveAttribute('data-posture', 'desktop')

  await page.getByRole('link', { name: 'Ideas' }).click()
  await expect(page.getByRole('heading', { name: 'Ideas', level: 1 })).toBeVisible()

  // Search bar is centered in the desktop topbar and right buttons stay anchored when saving
  const topbarBox = await page.locator('.topbar').boundingBox()
  const searchBox = await page.locator('.project-search').boundingBox()
  const saveBtnBefore = await page.locator('.topbar-right button.primary').boundingBox()
  expect(topbarBox).not.toBeNull()
  expect(searchBox).not.toBeNull()
  expect(saveBtnBefore).not.toBeNull()
  const topbarCenter = topbarBox!.x + topbarBox!.width / 2
  const searchCenter = searchBox!.x + searchBox!.width / 2
  expect(Math.abs(searchCenter - topbarCenter)).toBeLessThan(8)

  // Top toolbar sits ABOVE the Obsidian header input on desktop
  const toolbar = page.getByRole('toolbar', { name: copy.captureToolbarLabel })
  const headerInput = page.getByRole('textbox', { name: copy.captureIdeaTitle })
  const bodyInput = page.getByRole('textbox', { name: copy.captureIdeaText })
  await expect(toolbar).toBeVisible()
  await expect(headerInput).toBeVisible()
  await expect(bodyInput).toBeVisible()

  const toolbarBox = await toolbar.boundingBox()
  const headerBox = await headerInput.boundingBox()
  expect(toolbarBox).not.toBeNull()
  expect(headerBox).not.toBeNull()
  expect(toolbarBox!.y + toolbarBox!.height).toBeLessThanOrEqual(headerBox!.y + 2)

  // No separate Tags or Scene form fields on the writing canvas, and header has no input box border/fill
  await expect(page.getByRole('textbox', { name: copy.captureIdeaTags })).toHaveCount(0)
  const headerStyles = await headerInput.evaluate((el) => {
    const cs = getComputedStyle(el)
    return {
      borderTopWidth: cs.borderTopWidth,
      backgroundColor: cs.backgroundColor,
      paddingLeft: cs.paddingLeft,
      fontSize: parseFloat(cs.fontSize),
      fontWeight: parseInt(cs.fontWeight, 10),
    }
  })
  expect(headerStyles.borderTopWidth).toBe('0px')
  expect(headerStyles.backgroundColor).toBe('rgba(0, 0, 0, 0)')
  expect(headerStyles.paddingLeft).toBe('0px')
  expect(headerStyles.fontSize).toBeGreaterThanOrEqual(28)
  expect(headerStyles.fontWeight).toBeGreaterThanOrEqual(700)

  // Write an Obsidian-style note with inline #tag; pressing Enter in header focuses body
  await headerInput.fill('Headlights flicker')
  await headerInput.press('Enter')
  await expect(bodyInput).toBeFocused()
  await bodyInput.fill('Mara steps onto the gravel #lighting')
  await bodyInput.blur()

  await expect(page.locator('.idea-doc-list')).toContainText('Headlights flicker')
  await expect(page.locator('.idea-doc-list')).toContainText('#lighting')

  // Right-side topbar button did not shift horizontally after autosave status updated
  const saveBtnAfter = await page.locator('.topbar-right button.primary').boundingBox()
  expect(saveBtnAfter).not.toBeNull()
  expect(Math.abs(saveBtnAfter!.x - saveBtnBefore!.x)).toBeLessThanOrEqual(1)

  // Implant a voice memo directly into the existing text doc via audio import
  const wavBuffer = createTinyWavBuffer()
  await toolbar.getByRole('button', { name: copy.captureVoiceMenuLabel }).click()
  await page.getByRole('menuitem', { name: copy.captureImportVoiceInline }).click()
  await page.locator('input.idea-hidden-file').setInputFiles({
    name: 'porch-hum.wav',
    mimeType: 'audio/wav',
    buffer: wavBuffer,
  })

  const implantedCard = page.locator('.idea-voice-embed')
  await expect(implantedCard).toBeVisible()
  await expect(implantedCard.locator('audio[controls]')).toBeVisible()

  // Create a separate standalone voice memo doc
  await toolbar.getByRole('button', { name: copy.captureVoiceMenuLabel }).click()
  await page.getByRole('menuitem', { name: copy.captureImportVoiceDoc }).click()
  await page.locator('input.idea-hidden-file').setInputFiles({
    name: 'barn-wind.wav',
    mimeType: 'audio/wav',
    buffer: wavBuffer,
  })

  const voiceDocCard = page.locator('[data-voice-doc="true"]')
  await expect(voiceDocCard).toBeVisible()
  await expect(voiceDocCard.locator('audio[controls]')).toBeVisible()
  await expect(page.locator('.idea-doc-list')).toContainText('barn-wind')

  // Switch back to the text doc and verify its implanted voice memo is still playable
  await page.locator('.idea-doc-list').getByRole('button', { name: /Headlights flicker/ }).click()
  await expect(page.locator('.idea-voice-embed audio[controls]')).toBeVisible()

  // Also implant the existing standalone voice doc into this text doc
  await toolbar.getByRole('button', { name: copy.captureVoiceMenuLabel }).click()
  await page.getByRole('menuitem', { name: 'barn-wind' }).click()
  await expect(page.locator('.idea-voice-embed audio[controls]')).toHaveCount(2)

  await axe(page, 'Idea Capture desktop')
})

test('Idea Capture (mobile): bottom toolbar, slide-over docs list, playable voice memos, zero overflow', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await createNewProject(page)
  await expect(page.locator('html')).toHaveAttribute('data-posture', 'phone')

  await page.locator('.phone-bottom-bar').getByRole('link', { name: 'Ideas' }).click()
  await expect(page.getByRole('heading', { name: 'Ideas', level: 1 })).toBeVisible()

  const toolbar = page.getByRole('toolbar', { name: copy.captureToolbarLabel })
  const headerInput = page.getByRole('textbox', { name: copy.captureIdeaTitle })
  const bottomNav = page.locator('.phone-bottom-bar')

  // Toolbar sits BELOW the writing canvas and ABOVE the phone bottom nav
  const toolbarBox = await toolbar.boundingBox()
  const headerBox = await headerInput.boundingBox()
  const navBox = await bottomNav.boundingBox()
  expect(toolbarBox).not.toBeNull()
  expect(headerBox).not.toBeNull()
  expect(navBox).not.toBeNull()
  expect(toolbarBox!.y).toBeGreaterThan(headerBox!.y + headerBox!.height)
  expect(toolbarBox!.y + toolbarBox!.height).toBeLessThanOrEqual(navBox!.y + 2)

  // Write a note and implant a voice memo on mobile
  await headerInput.fill('Mobile beat')
  const bodyInput = page.getByRole('textbox', { name: copy.captureIdeaText })
  await bodyInput.fill('Captured on location.')
  await bodyInput.blur()

  const wavBuffer = createTinyWavBuffer()
  await toolbar.getByRole('button', { name: copy.captureVoiceMenuLabel }).click()
  await page.getByRole('menuitem', { name: copy.captureImportVoiceInline }).click()
  await page.locator('input.idea-hidden-file').setInputFiles({
    name: 'mobile-clip.wav',
    mimeType: 'audio/wav',
    buffer: wavBuffer,
  })
  await expect(page.locator('.idea-voice-embed audio[controls]')).toBeVisible()

  // Open slide-over Docs drawer from bottom toolbar
  await toolbar.getByRole('button', { name: /Docs/ }).click()
  await expect(page.locator('.idea-sidebar.open')).toBeVisible()
  await expect(page.locator('.idea-doc-list')).toContainText('Mobile beat')
  await page.locator('.idea-sidebar-close-mobile').click()

  const noOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
  )
  expect(noOverflow).toBe(true)

  await axe(page, 'Idea Capture mobile')
})

import { openSection } from './helpers/nav'
import { expect, test } from '@playwright/test'
import { copy } from '../../src/ui/copy'

const script = ['INT. BARN - DAY', '', 'She waits.', '', 'EXT. ROAD - NIGHT', '', 'A car passes.', ''].join('\n')

test('export script PDF writes a PDF and leaves the project in place', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.addInitScript(() => {
    const target = window as Window & {
      showSaveFilePicker?: () => Promise<FileSystemFileHandle>
    }
    target.showSaveFilePicker = async () => {
      const root = await navigator.storage.getDirectory()
      return root.getFileHandle('script.pdf', { create: true })
    }
  })
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'barn.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(script),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await openSection(page, 'Script')
  await page.getByRole('button', { name: copy.scriptSettings }).click()
  const button = page.getByRole('button', { name: copy.exportScriptPdf })
  await expect(button).toBeEnabled()
  await button.click()
  await expect.poll(async () => {
    return page.evaluate(async () => {
      try {
        const root = await navigator.storage.getDirectory()
        const handle = await root.getFileHandle('script.pdf')
        const bytes = new Uint8Array(await (await handle.getFile()).arrayBuffer())
        return bytes.length > 100 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46
      } catch {
        return false
      }
    })
  }).toBe(true)
  await openSection(page, 'Stripboard')
  await expect(page.locator('[data-paper="int-day"]')).toContainText('INT. BARN - DAY')
})

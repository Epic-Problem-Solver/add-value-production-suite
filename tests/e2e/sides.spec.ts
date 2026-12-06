import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad).toEqual([])
}

const script = ['INT. BARN - DAY', '', 'She waits.', '', 'EXT. ROAD - NIGHT', '', 'A car passes.', ''].join('\n')

test('sides ask for a scene, then save a PDF', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.addInitScript(() => {
    const target = window as Window & {
      showSaveFilePicker?: () => Promise<FileSystemFileHandle>
    }
    target.showSaveFilePicker = async () => {
      const root = await navigator.storage.getDirectory()
      return root.getFileHandle('sides.pdf', { create: true })
    }
  })
  await page.goto('/#/sides')
  await expect(page.getByText(copy.sidesEmpty)).toBeVisible()
  await axe(page)

  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'barn.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(script),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await page.getByRole('link', { name: 'Sides' }).click()
  const scene = page.getByRole('checkbox', { name: '1 INT. BARN - DAY' })
  await scene.check()
  const button = page.getByRole('button', { name: copy.exportSidesPdf })
  await expect(button).toBeEnabled()
  await axe(page)
  await button.click()
  await expect.poll(async () => {
    return page.evaluate(async () => {
      try {
        const root = await navigator.storage.getDirectory()
        const handle = await root.getFileHandle('sides.pdf')
        const bytes = new Uint8Array(await (await handle.getFile()).arrayBuffer())
        return bytes.length > 100 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46
      } catch {
        return false
      }
    })
  }).toBe(true)
  await axe(page)
  await page.getByRole('link', { name: 'Stripboard' }).click()
  await expect(page.locator('[data-paper="int-day"]')).toContainText('INT. BARN - DAY')
})

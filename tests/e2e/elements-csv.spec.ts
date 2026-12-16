import { createNewProject, openSection } from './helpers/nav'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad).toEqual([])
}

test('export elements CSV writes the element row', async ({ page }) => {
  await page.addInitScript(() => {
    const target = window as Window & {
      showSaveFilePicker?: () => Promise<FileSystemFileHandle>
    }
    target.showSaveFilePicker = async () => {
      const root = await navigator.storage.getDirectory()
      return root.getFileHandle('elements.csv', { create: true })
    }
  })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await createNewProject(page)
  await openSection(page, 'Breakdown')
  await page.getByRole('tab', { name: new RegExp(`^${copy.breakdownTabElements}`) }).click()
  await page.getByRole('button', { name: copy.elementsNewElementToggle }).click()
  await page.getByRole('checkbox', { name: /Props/ }).check()
  await page.getByRole('textbox', { name: copy.elementName, exact: true }).fill('Red umbrella')
  await page.getByRole('button', { name: copy.addElement }).click()
  await page.getByRole('button', { name: copy.exportElementsCsv }).click()
  let text = ''
  await expect.poll(async () => {
    text = await page.evaluate(async () => {
      try {
        const root = await navigator.storage.getDirectory()
        const handle = await root.getFileHandle('elements.csv')
        return await (await handle.getFile()).text()
      } catch {
        return ''
      }
    })
    return text.includes('Red umbrella,Props,,,manual,accepted,')
  }).toBe(true)
  expect(text.startsWith('Name,Categories,Cast ID,Notes,Source,Status,Scenes\n')).toBe(true)
  await axe(page)
})

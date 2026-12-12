import { openSection } from './helpers/nav'
import { expect, test } from '@playwright/test'
import { validate } from '../../src/model'
import { SAMPLE_PROJECT_ID } from '../../src/sample/harvest-moon'
import { copy } from '../../src/ui/copy'

const keyLike = /api[_-]?key|licen[cs]e[_-]?key|secret|password|token|polar|sk-/i

test('export everything writes schema-valid JSON', async ({ page }) => {
  await page.addInitScript(() => {
    const target = window as Window & {
      showSaveFilePicker?: () => Promise<FileSystemFileHandle>
    }
    target.showSaveFilePicker = async () => {
      const root = await navigator.storage.getDirectory()
      return root.getFileHandle('bundle.json', { create: true })
    }
  })
  await page.goto('/#/settings')
  await expect(page.getByRole('button', { name: copy.exportEverything })).toBeDisabled()

  await page.goto('/')
  await page.getByRole('button', { name: copy.openSample }).click()
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await openSection(page, 'Settings')
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
  const button = page.getByRole('button', { name: copy.exportEverything })
  await expect(button).toBeEnabled()
  await button.click()
  let text = ''
  await expect.poll(async () => {
    text = await page.evaluate(async () => {
      try {
        const root = await navigator.storage.getDirectory()
        const handle = await root.getFileHandle('bundle.json')
        return await (await handle.getFile()).text()
      } catch {
        return ''
      }
    })
    return text.includes('"title": "Harvest Moon"')
  }).toBe(true)
  const parsed: unknown = JSON.parse(text)
  expect(validate(parsed).id).toBe(SAMPLE_PROJECT_ID)
  expect(validate(parsed).title).toBe('Harvest Moon')
  expect(text).not.toMatch(keyLike)
})

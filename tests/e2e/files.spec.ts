import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
import { unpackArchive } from '../../src/files/archive'
import { copy } from '../../src/ui/copy'

test('a format 1 file opens and a newer file is refused', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText(copy.homeEmpty)).toBeVisible()
  await page.locator('input[accept*="avps"]').setInputFiles({
    name: 'format-1.avps',
    mimeType: 'application/zip',
    buffer: readFileSync('tests/fixtures/format-1.avps'),
  })
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await expect(page.locator('.project-title')).toHaveText('Format One')
  await expect(page.getByRole('status')).toHaveText(copy.saved)
  await expect(page.getByRole('status')).not.toHaveText(copy.upgradedFile)

  await page.goto('/')
  await page.locator('input[accept*="avps"]').setInputFiles({
    name: 'future.avps',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'project.json': strToU8('{"formatVersion":2}\n') })),
  })
  await expect(page.getByRole('status')).toHaveText(copy.newerFile)
  await expect(page.getByRole('link', { name: 'Format One' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'future.avps' })).toHaveCount(0)
  await expect(page.getByText('future.avps')).toBeVisible()
})

test('save writes in place and Ctrl+S uses the stored handle', async ({ page }) => {
  await page.addInitScript(() => {
    const state = { calls: 0 }
    const target = window as Window & {
      showSaveFilePicker?: () => Promise<FileSystemFileHandle>
      __avpsPicker?: { calls: number }
    }
    target.__avpsPicker = state
    target.showSaveFilePicker = async () => {
      state.calls += 1
      const root = await navigator.storage.getDirectory()
      return root.getFileHandle('saved.avps', { create: true })
    }
  })
  await page.goto('/')
  await page.getByRole('button', { name: copy.newProject }).click()
  await page.getByRole('link', { name: copy.newProject }).click()
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await page.getByRole('button', { name: copy.saveProjectFile }).click()
  await expect(page.getByRole('status')).toHaveText(copy.projectFileSaved)

  const first = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    const handle = await root.getFileHandle('saved.avps')
    const file = await handle.getFile()
    return new Uint8Array(await file.arrayBuffer())
  })
  expect(unpackArchive(first)?.projectJson).toContain('"title": "New project"')

  await page.getByRole('link', { name: copy.appName }).click()
  await page.getByRole('button', { name: `Project actions for ${copy.newProject}` }).click()
  await page.getByRole('button', { name: copy.renameProject }).click()
  const field = page.getByLabel(copy.projectTitle)
  await field.fill('Second Title')
  await field.press('Enter')
  await expect(page.getByRole('link', { name: 'Second Title' })).toBeVisible()
  await expect(page.getByRole('status')).toHaveText(copy.saved)
  await page.keyboard.press('Control+s')
  await expect(page.getByRole('status')).toHaveText(copy.projectFileSaved)

  const calls = await page.evaluate(() => (window as unknown as { __avpsPicker: { calls: number } }).__avpsPicker.calls)
  expect(calls).toBe(1)
  const second = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    const handle = await root.getFileHandle('saved.avps')
    const file = await handle.getFile()
    return new Uint8Array(await file.arrayBuffer())
  })
  expect(unpackArchive(second)?.projectJson).toContain('"title": "Second Title"')
})

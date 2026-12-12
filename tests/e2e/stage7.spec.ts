import { openSection } from './helpers/nav'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { unzipSync, strFromU8 } from 'fflate'
import { copy } from '../../src/ui/copy'

const fixtureDir = join(process.cwd(), 'tests', 'fixtures', 'studiobinder')

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad).toEqual([])
}

async function mockOpfsSavePicker(page: Page) {
  await page.addInitScript(() => {
    const target = window as Window & {
      showSaveFilePicker?: (opts?: { suggestedName?: string }) => Promise<FileSystemFileHandle>
      __lastSavedName?: string
    }
    target.showSaveFilePicker = async (opts) => {
      const name = opts?.suggestedName || 'saved-file.bin'
      target.__lastSavedName = name
      const root = await navigator.storage.getDirectory()
      return root.getFileHandle(name, { create: true })
    }
  })
}

async function readOpfsBytes(page: Page, name: string): Promise<number[]> {
  return page.evaluate(async (fileName) => {
    try {
      const root = await navigator.storage.getDirectory()
      const handle = await root.getFileHandle(fileName)
      const file = await handle.getFile()
      return [...new Uint8Array(await file.arrayBuffer())]
    } catch {
      return []
    }
  }, name)
}

test('Stage 7: Fountain/FDX export, full zip archive, contacts CSV + crew PDF, and StudioBinder CSV mapping', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await mockOpfsSavePicker(page)

  // Open sample project and create a starter screenplay in the Script editor
  await page.goto('/')
  await page.getByRole('button', { name: copy.openSample }).click()
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await page.getByRole('button', { name: copy.startWriting }).click()
  await expect(page.getByLabel(copy.fountainScript)).toBeVisible()

  // 1. Export Fountain and Final Draft (.fdx) from Script settings submenu
  await page.getByRole('button', { name: copy.scriptSettings }).click()
  await page.getByRole('button', { name: copy.exportFountain }).click()
  await expect
    .poll(async () => {
      const bytes = await readOpfsBytes(page, 'Harvest Moon.fountain')
      return new TextDecoder().decode(new Uint8Array(bytes))
    })
    .toContain('INT.')

  await page.getByRole('button', { name: copy.exportFdx }).click()
  await expect
    .poll(async () => {
      const bytes = await readOpfsBytes(page, 'Harvest Moon.fdx')
      return new TextDecoder().decode(new Uint8Array(bytes))
    })
    .toContain('<FinalDraft')

  // 2. Contacts CSV import/export + Crew List PDF with footer watermark
  await openSection(page, 'Contacts')
  await expect(page.getByRole('heading', { name: 'Contacts' })).toBeVisible()
  const tools = page.getByRole('region', { name: copy.contactsTools })
  await tools.getByLabel(copy.importContactsCsv).setInputFiles(join(fixtureDir, 'contacts.csv'))
  await expect(page.getByRole('article', { name: 'Nadia Park' })).toBeVisible()
  await expect(page.getByRole('article', { name: 'Devon Cruz' })).toBeVisible()
  await axe(page)

  await tools.getByRole('button', { name: copy.exportContactsCsv }).click()
  await expect
    .poll(async () => {
      const bytes = await readOpfsBytes(page, 'Harvest Moon contacts.csv')
      return new TextDecoder().decode(new Uint8Array(bytes))
    })
    .toContain('Nadia Park')

  await tools.getByLabel(copy.crewListWatermark).fill('CONFIDENTIAL CREW')
  await tools.getByRole('button', { name: copy.exportCrewListPdf }).click()
  await expect
    .poll(async () => {
      const bytes = await readOpfsBytes(page, 'Harvest Moon crew list.pdf')
      return new TextDecoder().decode(new Uint8Array(bytes.slice(0, 5)))
    })
    .toBe('%PDF-')

  // 3. Settings: Full Archive Zip + StudioBinder CSV Import (Elements & Shot List)
  await openSection(page, 'Settings')
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()

  await page.getByRole('button', { name: copy.exportFullArchive }).click()
  let zipBytes: number[] = []
  await expect
    .poll(async () => {
      zipBytes = await readOpfsBytes(page, 'Harvest Moon export.zip')
      return zipBytes.length
    })
    .toBeGreaterThan(200)
  const unpacked = unzipSync(new Uint8Array(zipBytes))
  expect(Object.keys(unpacked)).toEqual(
    expect.arrayContaining(['project.json', 'script.fountain', 'script.fdx', 'elements.csv', 'contacts.csv']),
  )
  expect(strFromU8(unpacked['contacts.csv']!)).toContain('Nadia Park')

  // Import StudioBinder elements CSV with auto-detection
  await page.getByLabel(copy.studioBinderChooseFile).setInputFiles(join(fixtureDir, 'elements.csv'))
  await expect(page.getByLabel(copy.studioBinderKindLabel)).toHaveValue('elements')
  await axe(page)
  await page.getByRole('button', { name: copy.studioBinderImportAction }).click()
  await expect(page.locator('.studiobinder-import').getByRole('status')).toContainText('Imported 4 elements')

  // Import StudioBinder shot list CSV
  await page.getByLabel(copy.studioBinderChooseFile).setInputFiles(join(fixtureDir, 'shot-list.csv'))
  await expect(page.getByLabel(copy.studioBinderKindLabel)).toHaveValue('shot-list')
  await page.getByRole('button', { name: copy.studioBinderImportAction }).click()
  await expect(page.locator('.studiobinder-import').getByRole('status')).toContainText('Imported 3 shot list')

  // Verify imported elements & shot list show up in their screens
  await openSection(page, 'Elements')
  await expect(page.getByText('Red umbrella')).toBeVisible()
  await openSection(page, 'Shot lists')
  await expect(page.getByText('Establish barn interior with dust beams')).toBeVisible()
})

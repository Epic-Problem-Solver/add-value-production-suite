import { openSection } from './helpers/nav'
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
import { packArchive, unpackArchive } from '../../src/files/archive'
import { apply, validate } from '../../src/model'
import { copy } from '../../src/ui/copy'

test('save to OPFS, modify .avps externally, and reload from disk cleanly', async ({ page }) => {
  await page.addInitScript(() => {
    const target = window as Window & {
      showSaveFilePicker?: () => Promise<FileSystemFileHandle>
    }
    target.showSaveFilePicker = async () => {
      const root = await navigator.storage.getDirectory()
      return root.getFileHandle('mcp-sync.avps', { create: true })
    }
  })

  await page.goto('/')
  await page.getByRole('button', { name: copy.openSample }).click()
  await expect(page.locator('.project-title')).toHaveText('Harvest Moon')

  // Go to Settings before saving to disk: Reload from disk is disabled without a file handle.
  await openSection(page, 'Settings')
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
  const reloadButton = page.getByRole('button', { name: copy.reloadFromDisk })
  await expect(reloadButton).toBeDisabled()

  // Save project file (stores handle in IndexedDB and writes mcp-sync.avps in OPFS).
  await page.getByRole('button', { name: copy.saveProjectFile }).click()
  await expect(page.getByRole('status')).toHaveText(copy.projectFileSaved)
  await expect(reloadButton).toBeEnabled()

  // Accessibility check on Settings with Reload from disk enabled.
  const axe = await new AxeBuilder({ page }).analyze()
  const bad = axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  expect(bad).toEqual([])

  // Read saved .avps bytes from OPFS, modify via domain apply() (simulating external MCP agent), and write back.
  const rawSaved = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    const handle = await root.getFileHandle('mcp-sync.avps')
    const file = await handle.getFile()
    return Array.from(new Uint8Array(await file.arrayBuffer()))
  })
  const unpacked = unpackArchive(new Uint8Array(rawSaved))
  expect(unpacked).not.toBeNull()
  const project = validate(unpacked!.project)
  const externallyUpdated = validate(
    apply(project, {
      type: 'batch',
      commands: [
        { type: 'rename-project', title: 'Harvest Moon (MCP Updated)' },
        {
          type: 'add-shot-list',
          shotList: {
            id: 'mcp-shot-list-1',
            name: 'MCP Agent Shots',
            shots: [
              {
                id: 'mcp-shot-1',
                number: '1A',
                description: 'Wide shot added by MCP agent',
                size: 'Wide',
                angle: 'Eye level',
                movement: 'Static',
                lens: '24mm',
                equipment: '',
                notes: '',
              },
            ],
          },
        },
      ],
    }),
  )
  const nextArchive = packArchive({ project: externallyUpdated })

  await page.evaluate(async (bytes) => {
    const root = await navigator.storage.getDirectory()
    const handle = await root.getFileHandle('mcp-sync.avps', { create: true })
    const writable = await handle.createWritable()
    await writable.write(new Uint8Array(bytes))
    await writable.close()
  }, Array.from(nextArchive))

  // Click Reload from disk in Settings.
  await reloadButton.click()
  await expect(page.getByRole('status')).toHaveText(copy.reloadedFromDisk)
  await expect(page.locator('.project-title')).toHaveText('Harvest Moon (MCP Updated)')

  // Verify the previous in-browser state was backed up in IndexedDB `backups`.
  const backupTitles = await page.evaluate(async () => {
    return new Promise<string[]>((resolve, reject) => {
      const req = indexedDB.open('avps')
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction('backups', 'readonly')
        const getAll = tx.objectStore('backups').getAll()
        getAll.onerror = () => reject(getAll.error)
        getAll.onsuccess = () => {
          const rows = getAll.result as { project?: { title?: string } }[]
          resolve(rows.map((r) => r.project?.title ?? '').filter(Boolean))
        }
      }
    })
  })
  expect(backupTitles).toContain('Harvest Moon')

  // Verify reloaded shot list is visible in Shot lists.
  await openSection(page, 'Shot lists')
  await expect(page.getByText('Wide shot added by MCP agent')).toBeVisible()

  // Verify a newer formatVersion on disk is refused cleanly without overwriting open project.
  await openSection(page, 'Settings')
  const newerBytes = zipSync({ 'project.json': strToU8('{"formatVersion":2}\n') })
  await page.evaluate(async (bytes) => {
    const root = await navigator.storage.getDirectory()
    const handle = await root.getFileHandle('mcp-sync.avps', { create: true })
    const writable = await handle.createWritable()
    await writable.write(new Uint8Array(bytes))
    await writable.close()
  }, Array.from(newerBytes))

  await page.getByRole('button', { name: copy.reloadFromDisk }).click()
  await expect(page.getByRole('status')).toHaveText(copy.newerFile)
  await expect(page.locator('.project-title')).toHaveText('Harvest Moon (MCP Updated)')
})

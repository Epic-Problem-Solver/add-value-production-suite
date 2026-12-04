import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy, deleteProjectConfirm, fill } from '../../src/ui/copy'

const themes = [
  { width: 1280, scheme: 'dark' as const },
  { width: 1280, scheme: 'light' as const },
  { width: 360, scheme: 'dark' as const },
  { width: 360, scheme: 'light' as const },
]

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad, label).toEqual([])
}

async function fits(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)
}

async function shoot(page: Page, name: string) {
  await page.screenshot({
    path: `docs/screenshots/${name}.png`,
    fullPage: true,
    mask: [page.locator('time')],
  })
}

test('empty home is the landing screen', async ({ page }) => {
  for (const item of themes) {
    await page.setViewportSize({ width: item.width, height: 800 })
    await page.emulateMedia({ colorScheme: item.scheme })
    await page.goto('/')
    await expect(page.getByRole('heading', { name: copy.homeHeading })).toBeVisible()
    await expect(page.getByText(copy.homeEmpty)).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-theme', item.scheme)
    expect(await fits(page)).toBe(true)
    await axe(page, `empty ${item.scheme} ${item.width}`)
    await shoot(page, `home-empty-${item.scheme}-${item.width}`)
  }
  await page.goto('/#/nope')
  await expect(page.getByRole('heading', { name: copy.homeHeading })).toBeVisible()
})

test('a failed read shows the unreadable sentence', async ({ page }) => {
  for (const item of themes) {
    await page.setViewportSize({ width: item.width, height: 800 })
    await page.emulateMedia({ colorScheme: item.scheme })
    await page.goto('/?home=error')
    await expect(page.locator('.error')).toHaveText(copy.projectsUnreadable)
    await expect(page.getByRole('status')).toHaveText(copy.projectsUnreadable)
    await expect(page.getByRole('button', { name: copy.openProjectFile })).toBeVisible()
    await expect(page.getByText(copy.homeEmpty)).toHaveCount(0)
    await expect(page.locator('html')).toHaveAttribute('data-theme', item.scheme)
    expect(await fits(page)).toBe(true)
    await axe(page, `error ${item.scheme} ${item.width}`)
    await shoot(page, `home-error-${item.scheme}-${item.width}`)
  }
})

test('home lists, renames, groups, archives, and restores a deleted project', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await page.getByRole('button', { name: copy.newProject }).click()
  await expect(page.getByRole('link', { name: copy.newProject })).toBeVisible()
  await expect(page.getByRole('status')).toHaveText(copy.saved)
  await expect(page.locator('time')).not.toHaveText('')

  await page.getByRole('button', { name: copy.renameProject }).click()
  const titleField = page.getByLabel(copy.projectTitle)
  await titleField.fill('Harvest Road')
  await titleField.press('Enter')
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('link', { name: copy.newProject })).toBeVisible()
  await page.getByRole('button', { name: copy.renameProject }).click()
  const again = page.getByLabel(copy.projectTitle)
  await again.fill('Harvest Road')
  await again.press('Enter')
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('link', { name: copy.newProject })).toBeVisible()
  await page.keyboard.press('Control+y')
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toBeVisible()

  await page.getByLabel(copy.group).fill('Features')
  await page.getByLabel(copy.group).press('Tab')
  await expect(page.getByRole('status')).toHaveText(copy.saved)

  await page.getByRole('button', { name: copy.archiveProject }).click()
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toBeVisible()

  await page.getByRole('button', { name: copy.archiveProject }).click()
  await page.getByRole('button', { name: fill(copy.showArchived, { n: '1' }) }).click()
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toBeVisible()
  await page.getByRole('button', { name: copy.restoreProject }).click()
  await expect(page.getByRole('button', { name: fill(copy.showArchived, { n: '1' }) })).toHaveCount(0)

  await page.getByRole('button', { name: copy.deleteProject }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading', { name: deleteProjectConfirm('Harvest Road') })).toBeVisible()
  await expect(dialog.getByRole('button', { name: copy.keep })).toBeFocused()
  await axe(page, 'delete dialog')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toBeVisible()

  await page.getByRole('button', { name: copy.deleteProject }).click()
  await page.getByRole('dialog').getByRole('button', { name: copy.keep }).click()
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toBeVisible()

  await page.getByRole('button', { name: copy.deleteProject }).click()
  await page.getByRole('dialog').getByRole('button', { name: copy.deleteProject }).click()
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toBeVisible()
  await expect(page.getByLabel(copy.group)).toHaveValue('Features')
  expect(await fits(page)).toBe(true)
})

test('a saved list and an archived row can be shot in both themes', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: copy.newProject }).click()
  await page.getByRole('button', { name: copy.renameProject }).click()
  const titleField = page.getByLabel(copy.projectTitle)
  await titleField.fill('Harvest Road')
  await titleField.press('Enter')
  await page.getByLabel(copy.group).fill('Features')
  await page.getByLabel(copy.group).press('Tab')
  await expect(page.getByRole('status')).toHaveText(copy.saved)
  await axe(page, 'project list')
  for (const item of themes) {
    await page.setViewportSize({ width: item.width, height: 800 })
    await page.emulateMedia({ colorScheme: item.scheme })
    await expect(page.locator('html')).toHaveAttribute('data-theme', item.scheme)
    expect(await fits(page)).toBe(true)
    await shoot(page, `home-list-${item.scheme}-${item.width}`)
  }
  await page.getByRole('button', { name: copy.archiveProject }).click()
  await page.getByRole('button', { name: fill(copy.showArchived, { n: '1' }) }).click()
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toBeVisible()
  for (const item of themes) {
    await page.setViewportSize({ width: item.width, height: 800 })
    await page.emulateMedia({ colorScheme: item.scheme })
    await expect(page.locator('html')).toHaveAttribute('data-theme', item.scheme)
    await shoot(page, `home-archived-${item.scheme}-${item.width}`)
  }
})

test('the sample project opens the script and does not duplicate', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: copy.openSample }).click()
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await expect(page.locator('.project-title')).toHaveText('Harvest Moon')
  await page.getByRole('link', { name: copy.appName }).click()
  await expect(page.getByRole('heading', { name: copy.homeHeading })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Harvest Moon' })).toHaveCount(1)
  await page.getByRole('button', { name: copy.archiveProject }).click()
  await expect(page.getByRole('link', { name: 'Harvest Moon' })).toHaveCount(0)
  await page.getByRole('button', { name: copy.openSample }).click()
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await page.goto('/#/home')
  await expect(page.getByRole('link', { name: 'Harvest Moon' })).toHaveCount(1)
  await expect(page.getByRole('button', { name: /Show archived/ })).toHaveCount(0)
})

test('hiding Reports removes it from the nav and keeps Settings', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: copy.newProject }).click()
  await page.locator('summary', { hasText: copy.hideUnused }).click()
  await page.getByRole('checkbox', { name: 'Reports' }).check()
  await expect(page.getByRole('checkbox', { name: 'Reports' })).toBeChecked()
  await page.getByRole('link', { name: copy.newProject }).click()
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Reports' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible()
  await page.setViewportSize({ width: 360, height: 800 })
  expect(await fits(page)).toBe(true)
})

test('six saves keep only five backups', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: copy.newProject }).click()
  for (let index = 1; index <= 6; index += 1) {
    await page.getByRole('button', { name: copy.renameProject }).click()
    const field = page.getByLabel(copy.projectTitle)
    await field.fill(`Cut ${index}`)
    await field.press('Enter')
    await expect(page.getByRole('link', { name: `Cut ${index}` })).toBeVisible()
  }
  const count = await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('avps')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const backups = await new Promise<number>((resolve, reject) => {
      const request = database.transaction('backups', 'readonly').objectStore('backups').count()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    database.close()
    return backups
  })
  expect(count).toBe(5)
})

test('chosen files show their names and do not become projects', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText(copy.homeEmpty)).toBeVisible()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: copy.importScript }).click()
  const dialog = await chooser
  await dialog.setFiles({
    name: 'scene.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from('Title: Scene\n'),
  })
  await expect(page.getByRole('heading', { name: copy.importReportHeading })).toBeVisible()
  await page.goto('/#/home')
  await expect(page.getByRole('link', { name: 'scene.fountain' })).toHaveCount(0)
  await expect(page.getByText(copy.homeEmpty)).toBeVisible()
  await page.locator('input[accept*="avps"]').setInputFiles({
    name: 'harvest.avps',
    mimeType: 'application/zip',
    buffer: Buffer.from('not a project'),
  })
  await expect(page.getByText('harvest.avps')).toBeVisible()
  await expect(page.getByRole('link', { name: 'harvest.avps' })).toHaveCount(0)
  await expect(page.getByText(copy.homeEmpty)).toBeVisible()
})

test('a denied storage persist warns on Settings', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: { persist: () => Promise.resolve(false) },
    })
  })
  await page.goto('/')
  await page.getByRole('button', { name: copy.newProject }).click()
  await expect(page.getByRole('status')).toHaveText(copy.saved)
  await page.getByRole('link', { name: copy.newProject }).click()
  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByText(copy.storageMayClear)).toBeVisible()
  for (const item of themes) {
    await page.setViewportSize({ width: item.width, height: 800 })
    await page.emulateMedia({ colorScheme: item.scheme })
    await expect(page.locator('html')).toHaveAttribute('data-theme', item.scheme)
    await shoot(page, `home-storage-${item.scheme}-${item.width}`)
  }
})

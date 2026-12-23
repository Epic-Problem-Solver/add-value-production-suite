import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy, deleteProjectConfirm, fill } from '../../src/ui/copy'
import { createNewProject, openSection, selectPhase } from './helpers/nav'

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

async function openMenu(page: Page, title: string) {
  await page.getByRole('button', { name: fill(copy.projectActionsFor, { title }) }).click()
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

test('creating a new project prompts for a name and opens directly', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')

  const newBtn = page.getByRole('button', { name: copy.newProject })
  await newBtn.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading', { name: copy.newProject })).toBeVisible()
  const titleInput = dialog.getByLabel(copy.projectTitle)
  await expect(titleInput).toBeFocused()
  const createBtn = dialog.getByRole('button', { name: copy.createProject })
  await expect(createBtn).toBeDisabled()
  await axe(page, 'new project dialog')

  // Whitespace-only input keeps Create disabled; Escape cancels without creating
  await titleInput.fill('   ')
  await expect(createBtn).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(newBtn).toBeFocused()
  await expect(page.getByText(copy.homeEmpty)).toBeVisible()

  // Cancel button also closes without creating
  await newBtn.click()
  await expect(dialog).toBeVisible()
  await dialog.getByLabel(copy.projectTitle).fill('Temporary')
  await dialog.getByRole('button', { name: copy.cancel }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText(copy.homeEmpty)).toBeVisible()

  // Submitting a valid name creates the project and opens it directly
  await newBtn.click()
  await dialog.getByLabel(copy.projectTitle).fill('Midnight Sun')
  await dialog.getByLabel(copy.projectTitle).press('Enter')
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await expect(page.locator('.project-title')).toHaveText('Midnight Sun')
  await expect(page.getByRole('status')).toHaveText(copy.saved)

  // Returning to Home shows the created project in the list
  await page.getByRole('link', { name: copy.appName }).click()
  await expect(page.getByRole('heading', { name: copy.homeHeading })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Midnight Sun' })).toBeVisible()
})

test('home lists, renames, groups, archives, and restores a deleted project', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await createNewProject(page)
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await page.getByRole('link', { name: copy.appName }).click()
  await expect(page.getByRole('link', { name: copy.newProject })).toBeVisible()
  await expect(page.getByRole('status')).toHaveText(copy.saved)
  await expect(page.locator('time')).not.toHaveText('')

  await openMenu(page, copy.newProject)
  await page.getByRole('button', { name: copy.renameProject }).click()
  const titleField = page.getByLabel(copy.projectTitle)
  await titleField.fill('Harvest Road')
  await titleField.press('Enter')
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('link', { name: copy.newProject })).toBeVisible()
  await openMenu(page, copy.newProject)
  await page.getByRole('button', { name: copy.renameProject }).click()
  const again = page.getByLabel(copy.projectTitle)
  await again.fill('Harvest Road')
  await again.press('Enter')
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('link', { name: copy.newProject })).toBeVisible()
  await page.keyboard.press('Control+y')
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toBeVisible()

  await openMenu(page, 'Harvest Road')
  await page.getByLabel(copy.group).fill('Features')
  await page.getByLabel(copy.group).press('Tab')
  await expect(page.getByRole('status')).toHaveText(copy.saved)

  await page.getByRole('button', { name: copy.archiveProject }).click()
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toBeVisible()

  await openMenu(page, 'Harvest Road')
  await page.getByRole('button', { name: copy.archiveProject }).click()
  await page.getByRole('button', { name: fill(copy.showArchived, { n: '1' }) }).click()
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toBeVisible()
  await openMenu(page, 'Harvest Road')
  await page.getByRole('button', { name: copy.restoreProject }).click()
  await expect(page.getByRole('button', { name: fill(copy.showArchived, { n: '1' }) })).toHaveCount(0)

  await openMenu(page, 'Harvest Road')
  await page.getByRole('button', { name: copy.deleteProject }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading', { name: deleteProjectConfirm('Harvest Road') })).toBeVisible()
  await expect(dialog.getByRole('button', { name: copy.keep })).toBeFocused()
  await axe(page, 'delete dialog')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toBeVisible()

  await openMenu(page, 'Harvest Road')
  await page.getByRole('button', { name: copy.deleteProject }).click()
  await page.getByRole('dialog').getByRole('button', { name: copy.keep }).click()
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toBeVisible()

  await openMenu(page, 'Harvest Road')
  await page.getByRole('button', { name: copy.deleteProject }).click()
  await page.getByRole('dialog').getByRole('button', { name: copy.deleteProject }).click()
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('link', { name: 'Harvest Road' })).toBeVisible()
  await expect(page.locator('.project-group-badge')).toHaveText('Features')
  await openMenu(page, 'Harvest Road')
  await expect(page.getByLabel(copy.group)).toHaveValue('Features')
  expect(await fits(page)).toBe(true)
})

test('a saved list and an archived row can be shot in both themes', async ({ page }) => {
  await page.goto('/')
  await createNewProject(page, 'Harvest Road')
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await page.getByRole('link', { name: copy.appName }).click()
  await openMenu(page, 'Harvest Road')
  await page.getByLabel(copy.group).fill('Features')
  await page.getByLabel(copy.group).press('Tab')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('status')).toHaveText(copy.saved)
  await axe(page, 'project list')
  for (const item of themes) {
    await page.setViewportSize({ width: item.width, height: 800 })
    await page.emulateMedia({ colorScheme: item.scheme })
    await expect(page.locator('html')).toHaveAttribute('data-theme', item.scheme)
    expect(await fits(page)).toBe(true)
    await shoot(page, `home-list-${item.scheme}-${item.width}`)
  }
  await openMenu(page, 'Harvest Road')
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
  await openMenu(page, 'Harvest Moon')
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
  await createNewProject(page)
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await page.getByRole('link', { name: copy.appName }).click()
  await openMenu(page, copy.newProject)
  await page.locator('summary', { hasText: copy.hideUnused }).click()
  await page.getByRole('checkbox', { name: 'Reports' }).check()
  await expect(page.getByRole('checkbox', { name: 'Reports' })).toBeChecked()
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: copy.newProject }).click()
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await selectPhase(page, 'Reports')
  await expect(page.getByRole('link', { name: 'Reports' })).toHaveCount(0)
  await selectPhase(page, 'Settings')
  await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible()
  await page.setViewportSize({ width: 360, height: 800 })
  expect(await fits(page)).toBe(true)
})

test('six saves keep only five backups', async ({ page }) => {
  await page.goto('/')
  await createNewProject(page)
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await page.getByRole('link', { name: copy.appName }).click()
  for (let index = 1; index <= 6; index += 1) {
    const currentTitle = index === 1 ? copy.newProject : `Cut ${index - 1}`
    await openMenu(page, currentTitle)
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

test('export all and import all restore every project on Home', async ({ page }) => {
  await page.addInitScript(() => {
    const target = window as Window & {
      showSaveFilePicker?: () => Promise<FileSystemFileHandle>
    }
    target.showSaveFilePicker = async () => {
      const root = await navigator.storage.getDirectory()
      return root.getFileHandle('all-projects.zip', { create: true })
    }
  })
  await page.goto('/')
  await expect(page.getByRole('button', { name: copy.exportAllProjects })).toBeDisabled()
  await expect(page.getByRole('button', { name: copy.importAllProjects })).toBeEnabled()
  await createNewProject(page, 'Alpha Film')
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await page.getByRole('link', { name: copy.appName }).click()
  await createNewProject(page, 'Beta Film')
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await page.getByRole('link', { name: copy.appName }).click()
  await expect(page.getByRole('link', { name: 'Alpha Film' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Beta Film' })).toBeVisible()

  await page.getByRole('button', { name: copy.exportAllProjects }).click()
  await expect(page.getByRole('status')).toHaveText(copy.allProjectsSaved)
  const backup = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    const handle = await root.getFileHandle('all-projects.zip')
    const file = await handle.getFile()
    return Array.from(new Uint8Array(await file.arrayBuffer()))
  })

  await openMenu(page, 'Alpha Film')
  await page.getByRole('button', { name: copy.deleteProject }).click()
  await page.getByRole('dialog').getByRole('button', { name: copy.deleteProject }).click()
  await openMenu(page, 'Beta Film')
  await page.getByRole('button', { name: copy.deleteProject }).click()
  await page.getByRole('dialog').getByRole('button', { name: copy.deleteProject }).click()
  await expect(page.getByText(copy.homeEmpty)).toBeVisible()

  await page.locator('input[accept=".zip,application/zip"]').setInputFiles({
    name: 'all-projects.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(backup),
  })
  await expect(page.getByRole('status')).toHaveText(fill(copy.projectsImported, { n: '2' }))
  await expect(page.getByRole('link', { name: 'Alpha Film' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Beta Film' })).toBeVisible()
  await expect(page.getByRole('heading', { name: copy.homeHeading })).toBeVisible()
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
  await createNewProject(page)
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await expect(page.getByRole('status')).toHaveText(copy.saved)
  await openSection(page, 'Settings')
  await expect(page.getByText(copy.storageMayClear)).toBeVisible()
  for (const item of themes) {
    await page.setViewportSize({ width: item.width, height: 800 })
    await page.emulateMedia({ colorScheme: item.scheme })
    await expect(page.locator('html')).toHaveAttribute('data-theme', item.scheme)
    await shoot(page, `home-storage-${item.scheme}-${item.width}`)
  }
})

test('project titles look like buttons, 3-dot menu works, and help tooltips toggle on hover', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await createNewProject(page)
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await page.getByRole('link', { name: copy.appName }).click()

  const titleBtn = page.getByRole('link', { name: copy.newProject })
  await expect(titleBtn).toHaveClass(/project-open-btn/)
  const decoration = await titleBtn.evaluate((el) => getComputedStyle(el).textDecorationLine)
  expect(decoration).toBe('none')

  // Help tips default on: hovering shows explanatory tooltip, Escape dismisses
  const helpToggle = page.getByRole('button', { name: copy.helpTipsLabel })
  await expect(helpToggle).toHaveAttribute('aria-pressed', 'true')
  await titleBtn.hover()
  await expect(page.getByRole('tooltip')).toContainText('Open this project')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('tooltip')).toHaveCount(0)

  // 3-dot menu opens, keeps Group input strictly inside popover, passes axe, and closes on Escape
  await openMenu(page, copy.newProject)
  await expect(page.getByRole('button', { name: copy.renameProject })).toBeVisible()
  await expect(page.getByRole('button', { name: copy.deleteProject })).toBeVisible()
  const popoverBox = await page.locator('.project-menu-popover').boundingBox()
  const groupInputBox = await page.getByLabel(copy.group).boundingBox()
  expect(popoverBox).not.toBeNull()
  expect(groupInputBox).not.toBeNull()
  expect(groupInputBox!.x + groupInputBox!.width).toBeLessThanOrEqual(popoverBox!.x + popoverBox!.width)
  await axe(page, 'project 3-dot menu open')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: copy.renameProject })).toHaveCount(0)

  // Toggle help tips off and verify hover no longer shows tooltips (persists on reload)
  await helpToggle.click()
  await expect(helpToggle).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: copy.importScript }).hover()
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: copy.helpTipsLabel })).toHaveAttribute('aria-pressed', 'false')

  // Turn back on from Settings and verify nav hover tooltips work
  await page.getByRole('link', { name: copy.newProject }).click()
  await openSection(page, 'Settings')
  const settingBox = page.getByRole('checkbox', { name: copy.helpTipsSetting })
  await expect(settingBox).not.toBeChecked()
  await settingBox.check()
  await selectPhase(page, 'Stripboard')
  await page.getByRole('link', { name: 'Stripboard' }).hover()
  await expect(page.getByRole('tooltip')).toContainText('shoot days')
})

test('new project keeps open state across reload and exposes Script, Ideas, Mood boards, and Storyboards creation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await createNewProject(page, 'First Film')

  // Script empty hub shows both Start writing and Import script immediately, even after reload
  await expect(page.getByRole('button', { name: copy.startWriting })).toBeVisible()
  await expect(page.getByRole('button', { name: copy.importScript })).toBeVisible()
  await page.reload()
  await expect(page.locator('.project-title')).toHaveText('First Film')
  await expect(page.getByRole('button', { name: copy.startWriting })).toBeVisible()

  // Ideas stays usable after reload (auto-saves borderless doc)
  await openSection(page, 'Ideas')
  await page.reload()
  await page.getByRole('textbox', { name: copy.captureIdeaTitle }).fill('Opening sunrise shot')
  await expect(page.getByRole('complementary', { name: 'Captured docs' })).toContainText('Opening sunrise shot')

  // Mood boards and Storyboards stay usable after reload and support 1-click creation
  await openSection(page, 'Mood boards')
  await page.reload()
  await page.getByRole('button', { name: copy.addMoodBoard }).click()
  await expect(page.getByRole('list', { name: copy.selectMoodBoard })).toContainText('Mood board 1')

  await openSection(page, 'Storyboards')
  await page.reload()
  await page.getByRole('button', { name: copy.addStoryboard }).click()
  await expect(page.getByRole('combobox', { name: copy.selectStoryboard })).toContainText('Storyboard 1')
  await axe(page, 'new project storyboards after reload')
})

test('clicking anywhere on a project card opens it while keeping the 3-dot menu independent', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await createNewProject(page, 'Clickable Card Film')
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()

  // Clicking the stats area in the middle of the card opens the project
  await page.getByRole('link', { name: copy.appName }).click()
  const card = page.locator('.project-row', { hasText: 'Clickable Card Film' })
  await expect(card).toBeVisible()
  const statsBox = await card.locator('.project-card-stats').boundingBox()
  expect(statsBox).not.toBeNull()
  await page.mouse.click(statsBox!.x + statsBox!.width / 2, statsBox!.y + statsBox!.height / 2)
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await expect(page.locator('.project-title')).toHaveText('Clickable Card Film')

  // Clicking the bottom-right open cue opens the project
  await page.getByRole('link', { name: copy.appName }).click()
  const cueBox = await card.locator('.project-open-cue').boundingBox()
  expect(cueBox).not.toBeNull()
  await page.mouse.click(cueBox!.x + cueBox!.width / 2, cueBox!.y + cueBox!.height / 2)
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()

  // Clicking the 3-dot menu button opens the menu without opening the project
  await page.getByRole('link', { name: copy.appName }).click()
  await openMenu(page, 'Clickable Card Film')
  await expect(page.getByRole('button', { name: copy.renameProject })).toBeVisible()
  await expect(page.getByRole('heading', { name: copy.homeProjectsHeading })).toBeVisible()
})

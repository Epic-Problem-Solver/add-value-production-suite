import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'
import { openSection } from './helpers/nav'

const sampleFountain = [
  'INT. DINER - DAY',
  '',
  'MARA sits at the counter with a silver revolver tucked inside her coat.',
  '',
  'MARA',
  'Coffee. Black.',
  '',
  'EXT. HIGHWAY - NIGHT',
  '',
  'A rusted pickup truck speeds into the rain.',
  '',
].join('\n')

async function importTestScript(page: Page) {
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'diner-scene.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(sampleFountain),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await expect(page.locator('.scene-rail-item').first()).toBeVisible()
}

test.describe('Adaptive custom right-click context menu', () => {
  test('adapts between Home background, project card, nav rail phase, and sidebar link', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/#/home')

    // Open sample project first so a project card exists on Home
    await page.getByRole('button', { name: copy.openSample }).click()
    await expect(page.locator('.project-title')).toBeVisible()

    // Go back to Home via topbar brand right-click
    await page.locator('.topbar .brand').click({ button: 'right' })
    const brandMenu = page.getByTestId('custom-context-menu')
    await expect(brandMenu).toBeVisible()
    await expect(brandMenu.locator('.ctx-menu-title')).toContainText(copy.appName)
    await brandMenu.getByRole('menuitem', { name: copy.openProjectsHome }).click()
    await expect(brandMenu).toBeHidden()
    await expect(page.locator('.project-row').first()).toBeVisible()

    // Right-click a project card -> shows project-specific actions
    await page.locator('.project-row').first().click({ button: 'right' })
    const projectMenu = page.getByTestId('custom-context-menu')
    await expect(projectMenu).toBeVisible()
    await expect(projectMenu.getByRole('menuitem', { name: 'Open project', exact: true })).toBeVisible()
    await expect(projectMenu.getByRole('menuitem', { name: copy.renameProject })).toBeVisible()
    await expect(projectMenu.getByRole('menuitem', { name: copy.deleteProject })).toBeVisible()

    // Escape closes menu
    await page.keyboard.press('Escape')
    await expect(projectMenu).toBeHidden()

    // Open the project and test nav rail phase right-click
    await page.locator('.project-open-btn').first().click()
    await expect(page.locator('.nav-rail-btn').first()).toBeVisible()

    await page.locator('.nav-rail-btn[data-phase="visualize"]').click({ button: 'right' })
    const phaseMenu = page.getByTestId('custom-context-menu')
    await expect(phaseMenu).toBeVisible()
    await expect(phaseMenu).toHaveAttribute('data-phase', 'visualize')
    await expect(phaseMenu.locator('.ctx-menu-title')).toContainText('Visualize phase')
    await phaseMenu.getByRole('menuitem', { name: 'Mood boards' }).click()
    await expect(page.locator('.moodboard-stage')).toBeVisible()

    // Right-click a sidebar section link
    await page.locator('.nav-phase-items a', { hasText: 'Shot lists' }).click({ button: 'right' })
    const linkMenu = page.getByTestId('custom-context-menu')
    await expect(linkMenu).toBeVisible()
    await expect(linkMenu.getByRole('menuitem', { name: 'Open Shot lists' })).toBeVisible()
    await expect(linkMenu.getByRole('menuitem', { name: 'Copy section link' })).toBeVisible()
    await page.keyboard.press('Escape')
  })

  test('adapts inside Mood Boards (whiteboard surface + add note at cursor + item menu)', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/#/home')
    await page.getByRole('button', { name: copy.openSample }).click()
    await openSection(page, 'Mood boards')

    const stage = page.locator('.moodboard-stage')
    await expect(stage).toBeVisible()

    // Ensure a board exists
    const boardListCount = await page.locator('.moodboard-board-nav-btn').count()
    if (boardListCount === 0) {
      await page.getByPlaceholder(copy.moodBoardPlaceholder).fill('Lookbook Test')
      await page.getByRole('button', { name: copy.addMoodBoard }).click()
    }

    // Right-click empty whiteboard canvas -> whiteboard surface & cursor add options
    await stage.click({ button: 'right', position: { x: 640, y: 340 } })
    const canvasMenu = page.getByTestId('custom-context-menu')
    await expect(canvasMenu).toBeVisible()
    await expect(page.locator('.ctx-menu-layer')).toHaveAttribute('data-surface', 'whiteboard')
    await canvasMenu.getByRole('menuitem', { name: 'Add sticky note here' }).click()

    const noteItem = page.locator('.moodboard-wb-item[data-kind="note"]').last()
    await expect(noteItem).toBeVisible()

    // Right-click on the newly created sticky note -> shows item actions + tint submenu
    await noteItem.click({ button: 'right', position: { x: 24, y: 14 } })
    const itemMenu = page.getByTestId('custom-context-menu')
    await expect(itemMenu).toBeVisible()
    await expect(itemMenu.getByRole('menuitem', { name: 'Duplicate item' })).toBeVisible()

    // Hover Card tint to open flyout submenu and pick Rose
    await itemMenu.getByRole('menuitem', { name: 'Card tint' }).hover()
    const submenu = page.getByTestId('custom-context-submenu')
    await expect(submenu).toBeVisible()
    await submenu.getByRole('menuitem', { name: copy.moodBoardColorRose }).click()
    await expect(noteItem).toHaveAttribute('data-tint', 'rose')
  })

  test('adapts in Stripboard, Breakdown, and Script Editor, and supports Shift+Right-click bypass', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await importTestScript(page)

    // Breakdown: right-click a scene rail row
    const sceneRow = page.locator('.scene-rail-item').first()
    await expect(sceneRow).toBeVisible()
    await sceneRow.click({ button: 'right' })
    const breakdownMenu = page.getByTestId('custom-context-menu')
    await expect(breakdownMenu).toBeVisible()
    await expect(breakdownMenu).toHaveAttribute('data-phase', 'breakdown')
    await expect(breakdownMenu.getByRole('menuitem', { name: copy.insertScene })).toBeVisible()
    await page.keyboard.press('Escape')

    // Stripboard: right-click a scene strip
    await openSection(page, 'Stripboard')
    const firstStrip = page.locator('li.strip').first()
    await expect(firstStrip).toBeVisible()
    await firstStrip.click({ button: 'right' })
    const stripMenu = page.getByTestId('custom-context-menu')
    await expect(stripMenu).toBeVisible()
    await expect(stripMenu).toHaveAttribute('data-phase', 'plan')
    await expect(stripMenu.getByRole('menuitem', { name: 'Insert day break after' })).toBeVisible()
    await expect(stripMenu.getByRole('menuitem', { name: 'Sort strips by' })).toBeVisible()
    await page.keyboard.press('Escape')

    // Script Editor: right-click inside editor split shows screenplay conversion submenu
    await openSection(page, 'Script')
    const editorSplit = page.locator('.editor-split')
    await expect(editorSplit).toBeVisible()
    await editorSplit.click({ button: 'right', position: { x: 200, y: 120 } })
    const scriptMenu = page.getByTestId('custom-context-menu')
    await expect(scriptMenu).toBeVisible()
    await expect(scriptMenu).toHaveAttribute('data-phase', 'write')
    await expect(scriptMenu.getByRole('menuitem', { name: 'Convert element' })).toBeVisible()
    await expect(scriptMenu.getByRole('menuitem', { name: 'Emphasis' })).toBeVisible()
    await page.keyboard.press('Escape')

    // Shift + Right-click bypasses custom menu
    await editorSplit.click({ button: 'right', modifiers: ['Shift'], position: { x: 200, y: 120 } })
    await expect(page.getByTestId('custom-context-menu')).toHaveCount(0)
  })

  test('passes keyboard navigation and axe accessibility checks in dark and light themes', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await importTestScript(page)

    for (const scheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme: scheme })
      await openSection(page, 'Stripboard')
      await page.locator('li.strip').first().click({ button: 'right' })
      const menu = page.getByTestId('custom-context-menu')
      await expect(menu).toBeVisible()

      // ArrowDown moves focus into menu items
      await page.keyboard.press('ArrowDown')
      const activeRole = await page.evaluate(() => document.activeElement?.getAttribute('role'))
      expect(activeRole).toBe('menuitem')

      const results = await new AxeBuilder({ page }).include('[data-testid="custom-context-menu"]').analyze()
      const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
      expect(serious, `axe violations in ${scheme}`).toEqual([])

      await page.keyboard.press('Escape')
      await expect(menu).toBeHidden()
    }
  })

  test('shows a prominent feedback button that prefills the active or right-clicked section', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await importTestScript(page)

    // 1. Right-click inside Stripboard -> prominent feedback button prefills Stripboard
    await openSection(page, 'Stripboard')
    await page.locator('li.strip').first().click({ button: 'right' })
    const stripMenu = page.getByTestId('custom-context-menu')
    await expect(stripMenu).toBeVisible()
    const stripFeedbackBtn = stripMenu.getByTestId('ctx-menu-feedback-btn')
    await expect(stripFeedbackBtn).toBeVisible()
    await expect(stripFeedbackBtn).toContainText(copy.feedbackHeading)
    await expect(stripFeedbackBtn).toContainText('Stripboard')
    await stripFeedbackBtn.click()

    const dialog = page.getByRole('dialog', { name: copy.feedbackHeading })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByLabel(copy.feedbackAreaLabel)).toHaveValue('Stripboard (#/stripboard)')
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()

    // 2. Right-click a different sidebar section link (Calendar) while still on Stripboard -> prefills Calendar
    await page.locator('.nav-phase-items a', { hasText: 'Calendar' }).click({ button: 'right' })
    const navMenu = page.getByTestId('custom-context-menu')
    await expect(navMenu).toBeVisible()
    const navFeedbackBtn = navMenu.getByTestId('ctx-menu-feedback-btn')
    await expect(navFeedbackBtn).toContainText('Calendar')
    await navFeedbackBtn.click()

    await expect(dialog).toBeVisible()
    await expect(dialog.getByLabel(copy.feedbackAreaLabel)).toHaveValue('Calendar (#/calendar)')
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()

    // 3. Right-click inside Mood Boards (whiteboard surface) -> prefills Mood boards
    await openSection(page, 'Mood boards')
    const stage = page.locator('.moodboard-stage')
    await expect(stage).toBeVisible()
    await stage.click({ button: 'right', position: { x: 640, y: 340 } })
    const wbMenu = page.getByTestId('custom-context-menu')
    await expect(wbMenu).toBeVisible()
    const wbFeedbackBtn = wbMenu.getByTestId('ctx-menu-feedback-btn')
    await expect(wbFeedbackBtn).toContainText('Mood boards')
    await wbFeedbackBtn.click()

    await expect(dialog).toBeVisible()
    await expect(dialog.getByLabel(copy.feedbackAreaLabel)).toHaveValue('Mood boards (#/mood-boards)')
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  })
})

import { openSection } from './helpers/nav'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy, fill } from '../../src/ui/copy'

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad, label).toEqual([])
}

test('write a script from scratch with live preview, formatting helpers, title page, and revision snapshots', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')

  // Start from a brand-new project with no imported script.
  await page.getByRole('button', { name: copy.newProject }).click()
  await page.getByRole('link', { name: copy.newProject }).click()
  await expect(page.getByRole('heading', { name: 'Script', level: 1 })).toBeVisible()

  // Start writing creates a Fountain script in the default Formatted central editor.
  await page.getByRole('button', { name: copy.startWriting }).click()
  await expect(page.locator('.formatted-page-sheet')).toBeVisible()
  await page.getByRole('button', { name: copy.layoutSplit, exact: true }).click()
  await page.getByRole('button', { name: copy.detailsDrawerToggle, exact: true }).click()
  const editor = page.getByRole('textbox', { name: copy.fountainScript })
  await expect(editor).toBeVisible()
  await expect(page.locator('.screenplay-preview .sp-heading')).toContainText('INT. LOCATION - DAY')

  // Write scenes and use the Dual dialogue helper.
  await editor.fill(
    [
      'Title: Midnight Drive',
      '',
      'INT. DINER - NIGHT',
      '',
      'MAE pours coffee.',
      '',
      'MAE',
      'We leave at dawn.',
      '',
      'EXT. HIGHWAY - DAWN',
      '',
      'Headlights pierce the fog.',
    ].join('\n'),
  )
  await editor.blur()
  await expect(page.locator('.screenplay-preview .sp-heading')).toHaveCount(2)

  await page.getByRole('combobox', { name: copy.inspectorInsertLabel }).selectOption('dual-dialogue')
  await expect(page.locator('.screenplay-preview .sp-dual')).toBeVisible()

  // Find/replace and character rename helpers inside the Notes & Find inspector tab.
  await page.getByRole('tab', { name: /Notes & Find/ }).click()
  await page.locator('.inspector-rename summary').click()
  await page.getByRole('textbox', { name: copy.characterFrom }).fill('Mae')
  await page.getByRole('textbox', { name: copy.characterTo }).fill('Clara')
  await page.getByRole('checkbox', { name: copy.renameInBody }).check()
  await page.getByRole('button', { name: copy.renameCharacterAction }).click()
  await expect(page.getByText(fill(copy.renamedCount, { count: '2' }))).toBeVisible()
  await expect(page.locator('.screenplay-preview')).toContainText('CLARA')

  await axe(page, 'script write tab')

  // Title page designer puts editable fields directly on the preview sheet with optional right-side Notes.
  await page.getByRole('tab', { name: copy.titlePageTab }).click()
  const author = page.locator('.title-page-sheet').getByRole('textbox', { name: copy.titlePageAuthor })
  await author.fill('Micah Beckley')
  await author.blur()
  const draftDate = page.locator('.title-page-sheet').getByRole('textbox', { name: copy.titlePageDraftDate })
  await draftDate.fill('Dec 8, 2026')
  await draftDate.blur()
  await expect(author).toHaveValue('Micah Beckley')
  await expect(draftDate).toHaveValue('Dec 8, 2026')
  await axe(page, 'title page tab')

  // Revision snapshots: save, edit, compare, preview, restore, and undo.
  await page.getByRole('tab', { name: /Revisions/ }).click()
  await page.getByRole('textbox', { name: copy.snapshotLabel }).fill('First Draft')
  await page.getByRole('button', { name: copy.saveSnapshot }).click()
  await expect(page.getByText(fill(copy.snapshotSaved, { label: 'First Draft' }))).toBeVisible()

  await page.getByRole('tab', { name: copy.scriptEditorTab }).click()
  const currentText = await editor.inputValue()
  await editor.fill(`${currentText}\n\nEXT. BARN - DAY\n\nA rooster crows.\n`)
  await editor.blur()
  await expect(page.locator('.screenplay-preview .sp-heading')).toHaveCount(3)

  await page.getByRole('tab', { name: /Revisions/ }).click()
  await page.getByRole('button', { name: copy.compareSnapshot }).click()
  await expect(page.locator('.diff-view')).toContainText('+ EXT. BARN - DAY')
  await axe(page, 'revisions compare tab')

  await page.getByRole('button', { name: copy.previewSnapshot }).click()
  await expect(page.locator('.screenplay-preview .sp-heading')).toHaveCount(2)

  await page.getByRole('button', { name: copy.restoreSnapshot }).click()
  await expect(page.getByText(fill(copy.snapshotRestored, { label: 'First Draft' }))).toBeVisible()
  await page.getByRole('tab', { name: copy.scriptEditorTab }).click()
  await expect(page.locator('.screenplay-preview .sp-heading')).toHaveCount(2)

  // Undo restores the post-snapshot edit.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+z')
  await expect(page.locator('.screenplay-preview .sp-heading')).toHaveCount(3)

  // Locking the script from Script settings submenu disables editing.
  await page.getByRole('button', { name: copy.scriptSettings }).click()
  await page.getByRole('button', { name: copy.lockScript }).click()
  await expect(page.getByText(copy.scriptLocked)).toBeVisible()
  await expect(editor).toHaveAttribute('readonly', '')
  await page.getByRole('button', { name: copy.unlockScript }).click()
  await page.keyboard.press('Escape')

  // Scenes written from scratch flow directly into Breakdown and Stripboard.
  await page.locator('.nav-rail-btn', { hasText: 'Breakdown' }).click()
  await openSection(page, 'Breakdown')
  await expect(page.getByRole('heading', { name: 'Breakdown', level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: 'INT. DINER - NIGHT' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'EXT. BARN - DAY' })).toBeVisible()

  await page.locator('.nav-rail-btn', { hasText: 'Plan' }).click()
  await openSection(page, 'Stripboard')
  await expect(page.getByRole('heading', { name: 'Boneyard (3)' })).toBeVisible()
})

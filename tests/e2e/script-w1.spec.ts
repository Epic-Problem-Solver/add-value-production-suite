import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'
import { createNewProject, switchScriptView } from './helpers/nav'

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad, label).toEqual([])
}

test('Stage W1: smart typing, autocomplete, Scene Navigator, Beat Cards, Inline notes, layout modes, and collapsed import', async ({
  page,
}) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')

  await createNewProject(page)

  // Before a script exists, the full import drop zone is visible.
  await expect(page.getByTestId('drop-zone')).toBeVisible()

  // Start writing -> drop zone collapses and Import/replace moves cleanly inside Script settings.
  await page.getByRole('button', { name: copy.startWriting }).click()
  await expect(page.getByTestId('drop-zone')).toHaveCount(0)
  await page.getByRole('button', { name: copy.scriptSettings }).click()
  await expect(page.getByRole('button', { name: copy.importReplaceScript })).toBeVisible()
  await page.getByRole('button', { name: copy.importReplaceScript }).click()
  await expect(page.getByTestId('drop-zone')).toBeVisible()
  await page.getByRole('button', { name: copy.hideImportZone }).click()
  await expect(page.getByTestId('drop-zone')).toHaveCount(0)

  // Switch to Split + Scene list for Fountain/Split verification.
  await switchScriptView(page, copy.layoutSplit)
  await page.getByRole('button', { name: copy.sceneNavigatorToggle, exact: true }).click()
  const editor = page.getByRole('textbox', { name: copy.fountainScript })
  await editor.fill(
    [
      'Title: Highway Song',
      '',
      'INT. DINER - NIGHT',
      '',
      'CLARA',
      'Coffee, please. [[Check neon reflection]]',
      '',
      'EXT. HIGHWAY - DAWN',
      '',
      'Headlights cut through fog.',
      '',
    ].join('\n'),
  )
  await editor.blur()

  // Live stats bar shows pages, estimated runtime, words, scenes, and characters.
  await expect(page.locator('.editor-stats')).toContainText('2 scenes')
  await expect(page.locator('.editor-stats')).toContainText('1 character')
  await expect(page.locator('.editor-stats')).toContainText('min')

  // Scene Navigator lists scenes and reorders them directly in the Fountain script.
  const nav = page.getByRole('complementary', { name: copy.sceneNavigatorHeading })
  await expect(nav).toContainText('INT. DINER - NIGHT')
  await expect(nav).toContainText('EXT. HIGHWAY - DAWN')
  await nav.getByRole('button', { name: `${copy.moveSceneEarlier}: EXT. HIGHWAY - DAWN` }).click()
  await expect(page.locator('.screenplay-preview .sp-heading').first()).toContainText('EXT. HIGHWAY - DAWN')

  // Inline [[notes]] panel inside Tools lists existing notes and inserts a new note cleanly.
  await page.getByRole('button', { name: copy.detailsDrawerToggle, exact: true }).click()
  await page.getByRole('tab', { name: /Notes & Find \(1\)/ }).click()
  const notesPanel = page.getByRole('complementary', { name: copy.inlineNotesHeading })
  await expect(notesPanel).toContainText('Check neon reflection')
  await notesPanel.getByRole('textbox', { name: copy.insertInlineNote }).fill('Verify rain sound')
  await notesPanel.getByRole('button', { name: copy.insertInlineNote }).click()
  await expect(notesPanel).toContainText('Verify rain sound')

  // Autocomplete suggests known character names and completes on click.
  await editor.focus()
  const current = await editor.inputValue()
  await editor.fill(`${current}\n\nCL`)
  await editor.press('End')
  const listbox = page.getByRole('listbox', { name: copy.autocompleteLabel })
  await expect(listbox).toBeVisible()
  await listbox.getByRole('option', { name: /CLARA/ }).dispatchEvent('mousedown')
  await expect(editor).toHaveValue(/CLARA$/)

  // Ctrl+F auto-expands Find & Replace and focuses the search input.
  await page.keyboard.press('Control+f')
  const findInput = page.getByRole('textbox', { name: copy.findInScript })
  await expect(findInput).toBeVisible()
  await expect(findInput).toBeFocused()
  await findInput.fill('CLARA')
  await expect(page.locator('.find-match-chip').first()).toBeVisible()

  await axe(page, 'W1 write tab with panels open')

  // Layout switcher via the compact View menu: Fountain, Preview, Focus (and Exit focus), Split.
  await switchScriptView(page, copy.layoutFountain)
  await expect(page.locator('.editor-preview-panel')).toHaveCount(0)
  await switchScriptView(page, copy.layoutPreview)
  await expect(page.locator('.editor-preview-panel')).toBeVisible()
  await switchScriptView(page, copy.layoutFocus)
  await expect(page.getByRole('button', { name: copy.exitFocus })).toBeVisible()
  await page.getByRole('button', { name: copy.exitFocus }).click()
  await expect(page.getByRole('button', { name: copy.exitFocus })).toHaveCount(0)
  await switchScriptView(page, copy.layoutSplit)

  // Beat Cards tab: edit synopsis, sync to Fountain, reorder, and jump back to Write.
  await page.getByRole('tab', { name: copy.beatCardsTab }).click()
  const firstCard = page.locator('.beat-card').first()
  await expect(firstCard).toContainText('EXT. HIGHWAY - DAWN')
  const synopsisBox = firstCard.getByRole('textbox', { name: copy.beatSynopsisLabel })
  await synopsisBox.fill('Clara leaves town before sunrise.')
  await synopsisBox.blur()
  await axe(page, 'W1 beat cards tab')

  await firstCard.getByRole('button', { name: copy.openSceneInEditor }).click()
  await expect(editor).toBeVisible()
  await expect(editor).toHaveValue(/= Clara leaves town before sunrise\./)

  // Multi-page script displays visible Page 2 divider in the preview.
  const multiPage = Array.from(
    { length: 28 },
    (_, idx) => `INT. ROOM ${idx + 1} - DAY\n\nClara checks the ledger on the desk.\n`,
  ).join('\n')
  await editor.fill(multiPage)
  await editor.blur()
  await expect(page.locator('.sp-page-marker', { hasText: 'Page 2' })).toBeVisible()
})

test('switching Action to Character keeps editor focused, undoes cleanly with Ctrl+Z, and restores casing on Action', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await createNewProject(page)
  await page.getByRole('button', { name: copy.startWriting }).click()
  await switchScriptView(page, copy.layoutSplit)

  const editor = page.getByRole('textbox', { name: copy.fountainScript })
  const original = 'INT. HALLWAY - NIGHT\n\nMae runs down the hall. She grabs the keys.'
  await editor.fill(original)
  await editor.focus()
  await editor.press('End')

  // Click Character toolbar button: converts line to ALL CAPS AND keeps editor focused!
  await page.getByRole('button', { name: copy.elementCharacter, exact: true }).click()
  await expect(editor).toBeFocused()
  await expect(editor).toHaveValue('INT. HALLWAY - NIGHT\n\nMAE RUNS DOWN THE HALL. SHE GRABS THE KEYS.')

  // Ctrl+Z inside the focused editor immediately undoes the accidental conversion with original casing!
  await page.keyboard.press('Control+z')
  await expect(editor).toBeFocused()
  await expect(editor).toHaveValue(original)

  // Redo with Ctrl+Y re-applies it, then clicking Action restores the exact original mixed casing!
  await page.keyboard.press('Control+y')
  await expect(editor).toHaveValue('INT. HALLWAY - NIGHT\n\nMAE RUNS DOWN THE HALL. SHE GRABS THE KEYS.')
  await page.getByRole('button', { name: copy.elementAction, exact: true }).click()
  await expect(editor).toBeFocused()
  await expect(editor).toHaveValue(original)
})

test('central formatted editor default, centered character/dialogue, inline Title Page + Notes, Script Settings submenu, and 13-color infinite revisions', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await createNewProject(page)
  await page.getByRole('button', { name: copy.startWriting }).click()

  // 1. Central formatted editor is the default — no crowded sidebars open by default!
  const sheet = page.locator('.formatted-page-sheet')
  await expect(sheet).toBeVisible()
  await expect(page.locator('.scene-navigator')).toHaveCount(0)
  await expect(page.locator('.editor-inspector')).toHaveCount(0)

  // Type a Character cue and Dialogue right inside the formatted central page -> properly centered!
  const firstInput = sheet.locator('textarea.fe-input').last()
  await firstInput.click()
  await firstInput.fill('CLARA')
  await firstInput.press('Enter')
  const dialogueRow = sheet.locator('.fe-row[data-kind="dialogue"] textarea.fe-input').first()
  await expect(dialogueRow).toBeFocused()
  await dialogueRow.fill('We leave before sunrise.')

  const charAlign = await sheet
    .locator('.fe-row[data-kind="character"] textarea.fe-input')
    .evaluate((el) => getComputedStyle(el).textAlign)
  expect(charAlign).toBe('center')
  const [sheetBox, dialogueBox] = await Promise.all([
    sheet.boundingBox(),
    dialogueRow.boundingBox(),
  ])
  expect(sheetBox && dialogueBox).toBeTruthy()
  if (sheetBox && dialogueBox) {
    const sheetCenter = sheetBox.x + sheetBox.width / 2
    const dialogueCenter = dialogueBox.x + dialogueBox.width / 2
    expect(Math.abs(sheetCenter - dialogueCenter)).toBeLessThan(24)
  }
  await axe(page, 'central formatted editor default')

  // 2. Script Settings sits in the editor nav bar right next to Revisions, with buttons tucked inside its submenu.
  await expect(page.getByRole('button', { name: copy.lockScript })).toHaveCount(0)
  const settingsBtn = page.locator('.editor-tabs-bar').getByRole('button', { name: copy.scriptSettings })
  await expect(settingsBtn).toBeVisible()
  await settingsBtn.click()
  await expect(page.getByRole('button', { name: copy.lockScript })).toBeVisible()
  await expect(page.getByRole('button', { name: copy.exportScriptPdf })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: copy.lockScript })).toHaveCount(0)

  // 3. Title page puts fields directly on the preview sheet with Notes as a right-side option.
  await page.getByRole('tab', { name: copy.titlePageTab }).click()
  await expect(page.locator('.title-page-notes-panel')).toHaveCount(0)
  const titleOnSheet = page.locator('.title-page-sheet').getByRole('textbox', { name: copy.titlePageTitle })
  await titleOnSheet.fill('MIDNIGHT EXPRESS')
  await titleOnSheet.blur()
  await page.getByRole('button', { name: copy.titlePageNotesToggle }).click()
  const notesBox = page.locator('.title-page-notes-panel').getByRole('textbox', { name: copy.titlePageNotes })
  await expect(notesBox).toBeVisible()
  await notesBox.fill('WGA Registered 2026')
  await notesBox.blur()
  await axe(page, 'inline title page with right-side notes')

  // 4. Revisions cycle through all 13 colors and increment the numeric cycle seamlessly.
  await page.getByRole('tab', { name: /Revisions/ }).click()
  const colorSelect = page.getByRole('combobox', { name: copy.revisionColorLabel, exact: true })
  const options = await colorSelect.locator('option').allTextContents()
  expect(options).toHaveLength(14) // None + 13 colors
  expect(options).toContain('Lavender')
  await colorSelect.selectOption('lavender')
  await page.getByRole('button', { name: copy.nextRevisionAction }).click()
  await expect(colorSelect).toHaveValue('white')
  await expect(page.getByLabel(copy.revisionRoundLabel, { exact: true })).toHaveValue('2')
  await expect(page.getByTestId('editor-revision-pill')).toContainText('White 2 Revision')
  await axe(page, '13-color infinite cycle revisions')
})

test('formatted editor Backspace, line merges, mid-line edits, Delete, and Ctrl+Z keep cursor exact', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await createNewProject(page)
  await page.getByRole('button', { name: copy.startWriting }).click()

  const sheet = page.locator('.formatted-page-sheet')
  await expect(sheet).toBeVisible()

  // 1. Type on a new line after Enter, then press Backspace repeatedly — cursor must NOT jump back!
  const lastLine = sheet.locator('textarea.fe-input').last()
  await lastLine.click()
  await page.keyboard.type('CLARA')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Hello worldd')
  await page.keyboard.press('Backspace')
  await expect(sheet.locator('textarea.fe-input').last()).toHaveValue('Hello world')

  // Move cursor into the middle of the line and press Backspace twice -> deletes characters to the LEFT only.
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await expect(sheet.locator('textarea.fe-input').last()).toHaveValue('Hello wld')
  await page.keyboard.type('or')
  await expect(sheet.locator('textarea.fe-input').last()).toHaveValue('Hello world')

  // 2. Press Enter to create a second line, type text, go to col 0, and press Backspace to merge lines.
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Next')
  await page.keyboard.press('Home')
  await page.keyboard.press('Backspace')

  // Merged line should be 'Hello worldNext' with cursor right between 'world' and 'Next'.
  const mergedLine = sheet.locator('textarea.fe-input').last()
  await expect(mergedLine).toHaveValue('Hello worldNext')
  // Pressing Backspace again must delete 'd' (before the join point), NOT 'N'!
  await page.keyboard.press('Backspace')
  await expect(mergedLine).toHaveValue('Hello worlNext')
  // Typing inserts right at the join point!
  await page.keyboard.type('d ')
  await expect(mergedLine).toHaveValue('Hello world Next')

  // 3. Backspace across an empty line merges cleanly and subsequent Backspace edits the previous line.
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  const countBefore = await sheet.locator('textarea.fe-input').count()
  await page.keyboard.press('Backspace')
  await expect(sheet.locator('textarea.fe-input')).toHaveCount(countBefore - 1)
  await page.keyboard.press('Backspace')
  await expect(sheet.locator('textarea.fe-input')).toHaveCount(countBefore - 2)
  await page.keyboard.press('Backspace')
  await expect(sheet.locator('textarea.fe-input').last()).toHaveValue('Hello world Nex')

  // 4. Selecting text inside a line and pressing Backspace removes only the selection and keeps cursor there.
  await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.press('Backspace')
  await expect(sheet.locator('textarea.fe-input').last()).toHaveValue('Hello world ')
  await page.keyboard.type('now.')
  await expect(sheet.locator('textarea.fe-input').last()).toHaveValue('Hello world now.')

  // 5. Delete at end of a line pulls the next line up cleanly.
  await page.keyboard.press('Enter')
  await page.keyboard.type('Stay.')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('End')
  await page.keyboard.press('Delete')
  await expect(sheet.locator('textarea.fe-input').last()).toHaveValue('Hello world now.Stay.')

  // 6. Ctrl+Z undoes the Delete merge cleanly!
  await page.keyboard.press('Control+z')
  await expect(sheet.locator('textarea.fe-input').last()).toHaveValue('Stay.')
})

test('full-height tall canvas, calm non-jumping typing, click-margin focus, and 1-click primary element bar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await createNewProject(page)
  await page.getByRole('button', { name: copy.startWriting }).click()

  // 1. Tall writing viewport: writing stage fills remaining height cleanly (well over 520px on 800p!).
  const wrapBox = await page.locator('.formatted-editor-wrap').boundingBox()
  expect(wrapBox).toBeTruthy()
  expect(wrapBox!.height).toBeGreaterThan(520)

  // 2. Typing a normal capital-letter action sentence or partial "INT." does NOT jump to center!
  const sheet = page.locator('.formatted-page-sheet')
  const lastInput = sheet.locator('textarea.fe-input').last()
  await lastInput.click()
  await page.keyboard.type('A')
  await expect(sheet.locator('.fe-row').last()).toHaveAttribute('data-kind', 'action')
  await page.keyboard.type(' rainstorm rattles the barn.')
  await expect(sheet.locator('.fe-row').last()).toHaveAttribute('data-kind', 'action')

  // Typing "INT." stays left-aligned until completed as a scene heading.
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('INT.')
  await expect(sheet.locator('.fe-row').last()).toHaveAttribute('data-kind', 'action')
  await page.keyboard.type(' CAFE - NIGHT')
  await expect(sheet.locator('.fe-row').last()).toHaveAttribute('data-kind', 'scene-heading')

  // 3. 1-click Element switching is directly in the primary writing bar (no Tools drawer needed!).
  await expect(page.locator('.editor-inspector')).toHaveCount(0)
  await page.keyboard.press('Enter')
  await page.keyboard.type('clara')
  await page.getByRole('button', { name: copy.elementCharacter, exact: true }).click()
  await expect(sheet.locator('.fe-row').last()).toHaveAttribute('data-kind', 'character')
  await expect(sheet.locator('textarea.fe-input').last()).toHaveValue('CLARA')

  // Alt+2 switches cleanly back to Action via keyboard!
  await page.keyboard.press('Alt+2')
  await expect(sheet.locator('.fe-row').last()).toHaveAttribute('data-kind', 'action')

  // 4. Fountain & Split text windows also fill the full viewport height!
  await switchScriptView(page, copy.layoutFountain)
  const fountainBox = await page.getByRole('textbox', { name: copy.fountainScript }).boundingBox()
  expect(fountainBox).toBeTruthy()
  expect(fountainBox!.height).toBeGreaterThan(500)
})

test('Character mode auto-uppercases lowercase typing and never drops to Action', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await createNewProject(page)
  await page.getByRole('button', { name: copy.startWriting }).click()

  const sheet = page.locator('.formatted-page-sheet')
  await expect(sheet).toBeVisible()

  // 1. Click Character on a blank line, then type lowercase letters — stays Character on every keystroke!
  const lastInput = sheet.locator('textarea.fe-input').last()
  await lastInput.click()
  await page.getByRole('button', { name: copy.elementCharacter, exact: true }).click()
  await expect(sheet.locator('.fe-row').last()).toHaveAttribute('data-kind', 'character')

  await page.keyboard.type('c')
  await expect(sheet.locator('.fe-row').last()).toHaveAttribute('data-kind', 'character')
  await expect(sheet.locator('textarea.fe-input').last()).toHaveValue('C')

  await page.keyboard.type('lara')
  await expect(sheet.locator('.fe-row').last()).toHaveAttribute('data-kind', 'character')
  await expect(sheet.locator('textarea.fe-input').last()).toHaveValue('CLARA')

  // 2. Typing lowercase extension/letters on an existing Character line keeps it Character!
  await page.keyboard.type(' (v.o.)')
  await expect(sheet.locator('.fe-row').last()).toHaveAttribute('data-kind', 'character')
  await expect(sheet.locator('textarea.fe-input').last()).toHaveValue('CLARA (V.O.)')

  // 3. Pressing Enter flows cleanly into mixed-case Dialogue!
  await page.keyboard.press('Enter')
  await expect(sheet.locator('.fe-row').last()).toHaveAttribute('data-kind', 'dialogue')
  await page.keyboard.type('We leave at dawn.')
  await expect(sheet.locator('textarea.fe-input').last()).toHaveValue('We leave at dawn.')

  // 4. Backspacing a Character cue down to empty and typing a new lowercase name stays Character!
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: copy.elementCharacter, exact: true }).click()
  await page.keyboard.type('sam')
  await expect(sheet.locator('textarea.fe-input').last()).toHaveValue('SAM')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await expect(sheet.locator('.fe-row').last()).toHaveAttribute('data-kind', 'character')
  await page.keyboard.type('mike')
  await expect(sheet.locator('.fe-row').last()).toHaveAttribute('data-kind', 'character')
  await expect(sheet.locator('textarea.fe-input').last()).toHaveValue('MIKE')

  // 5. Same behavior in Fountain raw editor mode!
  await switchScriptView(page, copy.layoutFountain)
  const raw = page.getByRole('textbox', { name: copy.fountainScript })
  await raw.focus()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: copy.elementCharacter, exact: true }).click()
  await page.keyboard.type('elena')
  await expect(raw).toHaveValue(/ELENA$/)
})

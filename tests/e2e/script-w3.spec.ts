import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'
import { createNewProject, switchScriptView } from './helpers/nav'

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad, label).toEqual([])
}

test('Stage W3: left-margin element menu, colored scene tags, pagination toggles, Time Machine, compare-jump & cherry-pick merge', async ({
  page,
}) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')

  // Create a new project and start writing
  await createNewProject(page, 'Stage W3 Script')
  await page.getByRole('button', { name: copy.startWriting }).click()

  const sheet = page.locator('.formatted-page-sheet')
  await expect(sheet).toBeVisible()

  // 1. Left-margin element menu on a scene heading: add a colored Scene Tag ("A-Plot")
  const firstHeading = sheet.locator('.fe-row[data-kind="scene-heading"] .fe-input').first()
  await firstHeading.click()
  await sheet.getByTestId('line-element-menu-btn').click()

  const menu = page.getByRole('dialog', { name: 'Line element menu' })
  await expect(menu).toBeVisible()
  await menu.getByLabel('New scene tag name').fill('A-Plot')
  await menu.getByRole('radio', { name: 'cobalt' }).click()
  await menu.getByRole('button', { name: 'Add tag' }).click()

  // Colored dot appears next to the scene heading without changing Fountain text
  await expect(sheet.getByRole('button', { name: 'Scene tag: A-Plot' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)

  // Open Scene Navigator and verify tag chip & filter work
  await page.getByRole('button', { name: copy.sceneNavigatorToggle, exact: true }).click()
  const nav = page.getByRole('complementary', { name: copy.sceneNavigatorHeading })
  await expect(nav.getByRole('button', { name: 'A-Plot', exact: true })).toBeVisible()
  await nav.getByRole('button', { name: 'A-Plot', exact: true }).click()
  await expect(nav.locator('.scene-nav-item')).toHaveCount(1)

  // 2. Toggle Mores & Continueds + Scene CONTINUEDs in Script settings submenu
  await page.getByRole('button', { name: copy.scriptSettings }).click()
  const moresCheck = page.getByRole('checkbox', { name: 'Mores & Continueds (dialogue)' })
  const sceneContCheck = page.getByRole('checkbox', { name: 'Scene CONTINUEDs' })
  await moresCheck.check()
  await sceneContCheck.check()
  await expect(moresCheck).toBeChecked()
  await expect(sceneContCheck).toBeChecked()
  await page.keyboard.press('Escape')

  // 3. Save a manual snapshot, edit the script, then test Side-by-side Compare + Click-to-Jump + Cherry-Pick Merge + Time Machine
  await page.getByRole('tab', { name: /Revisions/ }).click()
  await page.getByRole('textbox', { name: copy.snapshotLabel }).fill('Draft One')
  await page.getByRole('button', { name: copy.saveSnapshot }).click()
  await expect(page.getByRole('tab', { name: `${copy.snapshotsTab} (1)` })).toBeVisible()

  // Switch to Fountain layout to make a clean edit in scene 1 and add a second scene
  await page.getByRole('tab', { name: copy.scriptEditorTab }).click()
  await switchScriptView(page, copy.layoutFountain)
  const editor = page.getByRole('textbox', { name: copy.fountainScript })
  const updatedScript = [
    'Title: Stage W3 Script',
    '',
    'INT. COFFEE SHOP - DAY',
    '',
    'Revised opening action line.',
    '',
    'EXT. ROOFTOP - NIGHT',
    '',
    'Brand new rooftop scene.',
  ].join('\n')
  await editor.fill(updatedScript)
  await editor.blur()

  // Revisions tab still shows (1) manual snapshot, while Time Machine captured an auto checkpoint
  await expect(page.getByRole('tab', { name: `${copy.snapshotsTab} (1)` })).toBeVisible()
  await page.getByRole('tab', { name: `${copy.snapshotsTab} (1)` }).click()
  await expect(page.locator('.time-machine-panel')).toBeVisible()

  // Side-by-side compare + click-to-jump back to Write tab
  await page.locator('.snapshot-list').first().getByRole('button', { name: copy.compareSnapshot }).click()
  await page.getByRole('button', { name: 'Side-by-side' }).click()
  await expect(page.locator('.diff-side-by-side')).toBeVisible()
  await axe(page, 'Stage W3 revisions side-by-side compare')

  await page.locator('.diff-side-by-side .diff-jump-line').filter({ hasText: 'Brand new rooftop scene.' }).click()
  await expect(page.getByRole('tab', { name: copy.scriptEditorTab })).toHaveAttribute('aria-selected', 'true')

  // Cherry-pick merge scenes: drop the new rooftop scene using Draft One
  await page.getByRole('tab', { name: `${copy.snapshotsTab} (1)` }).click()
  await page.locator('.snapshot-list').first().getByRole('button', { name: 'Merge scenes' }).click()
  const mergePanel = page.getByRole('region', { name: 'Merge scenes' })
  await expect(mergePanel).toBeVisible()
  await mergePanel
    .getByRole('group', { name: 'Version for EXT. ROOFTOP - NIGHT' })
    .getByRole('button', { name: 'Drop scene' })
    .click()
  await mergePanel.getByRole('button', { name: 'Apply merged draft' }).click()

  // Verify the merged script kept scene 1's revision and dropped scene 2
  await page.getByRole('tab', { name: copy.scriptEditorTab }).click()
  const mergedValue = await page.getByRole('textbox', { name: copy.fountainScript }).inputValue()
  expect(mergedValue).toContain('Revised opening action line.')
  expect(mergedValue).not.toContain('Brand new rooftop scene.')
})

test('Pressing Enter on a Character cue never turns it into Action (after action, empty char, 1-letter name)', async ({
  page,
}) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')

  await createNewProject(page, 'Character Enter Test')
  await page.getByRole('button', { name: copy.startWriting }).click()

  const sheet = page.locator('.formatted-page-sheet')
  await expect(sheet).toBeVisible()

  // Type an action line, press Enter ONCE (no blank line), then switch to Character via Alt+3, type MAYA, press Enter.
  const actionInput = sheet.locator('.fe-row').last().locator('.fe-input')
  await actionInput.click()
  await page.keyboard.type('Maya opens the heavy oak door.')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Alt+3')
  await page.keyboard.type('maya')
  await page.keyboard.press('Enter')

  // MAYA must remain a Character row (not Action), and the active row below must be Dialogue.
  const mayaRow = sheet.locator('.fe-row[data-kind="character"]').filter({ has: page.locator('textarea') })
  await expect(mayaRow).toHaveCount(1)
  await expect(mayaRow.locator('.fe-input')).toHaveValue('MAYA')
  await expect(sheet.locator('.fe-block[data-active="true"] .fe-row')).toHaveAttribute('data-kind', 'dialogue')

  // Type dialogue and press Enter twice to start a new block.
  await page.keyboard.type('Anyone home?')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')

  // Switch an empty line to Character, press Enter without typing yet -> stays Character.
  await page.keyboard.press('Alt+3')
  await expect(sheet.locator('.fe-block[data-active="true"] .fe-row')).toHaveAttribute('data-kind', 'character')
  await page.keyboard.press('Enter')
  await expect(sheet.locator('.fe-block[data-active="true"] .fe-row')).toHaveAttribute('data-kind', 'character')

  // Type a 1-letter character name ("Q") and press Enter -> Q stays Character and new line is Dialogue.
  await page.keyboard.type('q')
  await page.keyboard.press('Enter')
  const qRow = sheet.locator('.fe-row[data-kind="character"]').nth(1)
  await expect(qRow.locator('.fe-input')).toHaveValue('Q')
  await expect(sheet.locator('.fe-block[data-active="true"] .fe-row')).toHaveAttribute('data-kind', 'dialogue')
  await page.keyboard.type('Right behind you.')
  await expect(sheet.locator('.fe-row[data-kind="dialogue"]').nth(1).locator('.fe-input')).toHaveValue(
    'Right behind you.',
  )
})

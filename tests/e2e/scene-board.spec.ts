import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'
import { createNewProject, switchScriptView } from './helpers/nav'

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad, label).toEqual([])
}

test('Scene Board: Act columns, templates, inline add, live pacing, story tags, filters, density, and quick preview', async ({
  page,
}) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await createNewProject(page)

  // Create a script with two scenes first
  await page.getByRole('button', { name: copy.startWriting }).click()
  await switchScriptView(page, copy.layoutSplit)
  const editor = page.getByRole('textbox', { name: copy.fountainScript })
  await editor.fill(
    [
      'Title: Signal Hill',
      '',
      'INT. TOWER - NIGHT',
      '= Mara hears the first broadcast.',
      '',
      'MARA',
      'We are live.',
      '',
      'EXT. RIDGE - DAWN',
      '= Jonas arrives with the jeep.',
      '',
      'JONAS',
      'Pack the gear.',
      '',
    ].join('\n'),
  )
  await editor.blur()

  // Switch to Cards (Scene Board) tab
  await page.getByRole('tab', { name: copy.beatCardsTab }).click()
  await expect(page.locator('.beat-card')).toHaveCount(2)

  // Apply 3-Act Feature template -> switches to Column Board with Act I/II/III + Parking Lot + live pacing bar
  await page.getByRole('button', { name: copy.sceneBoardApplyTemplate }).click()
  await expect(page.getByTestId('scene-board-columns')).toBeVisible()
  await expect(page.getByTestId('scene-board-pacing-bar')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Act I — Setup' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Act II — Confrontation' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Parking Lot' })).toBeVisible()

  // Add a new scene directly in Act II column
  const act2Col = page.getByRole('region', { name: 'Act II — Confrontation' })
  await act2Col.getByRole('button', { name: copy.sceneBoardAddScene }).click()
  await act2Col.getByLabel('Scene heading').fill('INT. BUNKER - NIGHT')
  await act2Col.getByLabel(copy.beatSynopsisLabel).fill('They intercept the rival signal.')
  await act2Col.getByRole('button', { name: 'Add scene' }).click()
  await expect(act2Col.locator('.beat-card')).toHaveCount(1)
  await expect(act2Col).toContainText('INT. BUNKER - NIGHT')

  // Create a Story Tag, assign it to a card, switch to Tag color mode, and test Dim/Highlight filter
  await page.getByRole('button', { name: /Story tags/ }).click()
  await page.getByRole('textbox', { name: copy.sceneBoardNewTagPlaceholder }).fill('Signal Mystery')
  await page.getByRole('button', { name: copy.sceneBoardAddTag }).click()
  await page.getByRole('button', { name: 'Close tags panel' }).click()

  const firstCard = page.locator('.beat-card').first()
  await firstCard.getByRole('button', { name: '+ Tag' }).click()
  await firstCard.getByRole('button', { name: 'Signal Mystery' }).click()
  await expect(firstCard).toContainText('Signal Mystery')

  await page.getByRole('button', { name: copy.sceneBoardColorTag }).click()
  await expect(firstCard.locator('.beat-card-header')).toHaveAttribute('data-story-tag', 'amber')

  // Dim / highlight mode keeps all 3 cards visible while highlighting the tagged match
  await page.getByRole('button', { name: copy.sceneBoardFilterDim }).click()
  await page.getByRole('combobox', { name: copy.sceneBoardFilterTag }).selectOption({ label: 'Signal Mystery' })
  await expect(page.locator('.beat-card[data-match="highlight"]')).toHaveCount(1)
  await expect(page.locator('.beat-card[data-match="dim"]')).toHaveCount(2)
  await page.getByRole('button', { name: copy.sceneBoardClearFilters }).click()

  // Toggle Compact density and open Quick Scene Preview slide-over without leaving the board
  await page.getByRole('button', { name: copy.sceneBoardDensityCompact }).click()
  await expect(page.locator('.beat-card[data-density="compact"]').first()).toBeVisible()
  await firstCard.getByRole('button', { name: copy.sceneBoardPreviewScene }).click()
  const drawer = page.getByTestId('scene-preview-drawer')
  await expect(drawer).toBeVisible()
  await expect(drawer).toContainText('We are live.')

  await axe(page, 'Scene Board column view with preview drawer (dark theme)')

  // Close drawer with Escape
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)

  // Verify Flat Grid toggle works and stays accessible
  await page.getByRole('button', { name: copy.sceneBoardDensityDetailed }).click()
  await page.getByRole('button', { name: copy.sceneBoardViewGrid }).click()
  await expect(page.locator('.beat-cards-grid .beat-card')).toHaveCount(3)
  await axe(page, 'Scene Board flat grid view')
})

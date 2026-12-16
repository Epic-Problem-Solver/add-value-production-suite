import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad).toEqual([])
}

const barn = ['INT. BARN - DAY', '', 'She waits.'].join('\n')

test('the scene panel keeps notes, set, location, estimates, and story day', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'barn.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(barn),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await expect(page.getByText(copy.notBrokenDown)).toBeVisible()
  await page.getByRole('button', { name: `${copy.breakdownSceneActions}, 1` }).click()
  await expect(page.getByRole('button', { name: copy.omitScene })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText(copy.locationsEmpty)).toBeVisible()

  const notes = page.getByRole('textbox', { name: copy.sceneNotes, exact: true })
  await notes.fill('Bring the ladder')
  await notes.blur()
  await expect(notes).toHaveValue('Bring the ladder')
  await page.keyboard.press('Control+z')
  await expect(notes).toHaveValue('')

  await notes.fill('Bring the ladder')
  await notes.blur()
  await page.locator('summary', { hasText: copy.breakdownMoreSceneDetails }).click()
  const synopsis = page.getByRole('textbox', { name: copy.synopsis, exact: true })
  await synopsis.fill('She waits in the barn.')
  await synopsis.blur()
  const set = page.getByRole('textbox', { name: copy.setName, exact: true })
  await set.fill('Red barn')
  await set.blur()
  const day = page.getByRole('textbox', { name: copy.storyDay, exact: true })
  await day.fill('2')
  await day.blur()
  const prep = page.getByRole('textbox', { name: copy.prepMinutes, exact: true })
  await prep.fill('15')
  await prep.blur()
  const shoot = page.getByRole('textbox', { name: copy.shootMinutes, exact: true })
  await shoot.fill('40')
  await shoot.blur()

  await expect(notes).toHaveValue('Bring the ladder')
  await expect(synopsis).toHaveValue('She waits in the barn.')
  await expect(set).toHaveValue('Red barn')
  await expect(day).toHaveValue('2')
  await expect(prep).toHaveValue('15')
  await expect(shoot).toHaveValue('40')

  await page.getByRole('textbox', { name: copy.locationName, exact: true }).fill('County barn')
  await page.getByRole('button', { name: copy.addLocation }).click()
  await expect(page.getByRole('combobox', { name: copy.shootLocation }).locator('option:checked')).toHaveText(
    'County barn',
  )
  await expect(page.getByText(copy.locationsEmpty)).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await expect(page.getByText(copy.locationsEmpty)).toBeVisible()
  await expect(page.getByRole('combobox', { name: copy.shootLocation }).locator('option:checked')).toHaveText(
    copy.noShootLocation,
  )

  await page.getByRole('button', { name: copy.breakdownAddToSceneToggle }).click()
  await page.getByRole('textbox', { name: `${copy.elementName}, this scene`, exact: true }).fill('Stunt mat')
  await page.getByRole('combobox', { name: copy.sceneCategory }).selectOption({ label: 'Stunts' })
  await page.getByRole('button', { name: copy.addToScene }).click()
  await expect(page.getByText(copy.notBrokenDown)).toHaveCount(0)
  await axe(page)
})

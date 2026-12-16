import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'
import { openSection, switchScriptView } from './helpers/nav'

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad, label).toEqual([])
}

test('TV / Episodic Series workflow: episodes, blocks, independent scripts, cast tiers, stripboard & sides', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')

  // Create a TV / Episodic Series project from Home
  await page.getByRole('button', { name: copy.newProject }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel(copy.projectTitle).fill('Harbor Precinct')
  await dialog.getByRole('radio', { name: /TV \/ Episodic Series/ }).click()
  await dialog.getByRole('button', { name: copy.createProject }).click()

  // Opens on Script with the Episode Switcher bar showing 101 · Pilot
  await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
  await expect(page.getByRole('combobox', { name: copy.episodeSwitcherLabel })).toContainText('101 · Pilot')

  // Write Ep 101 script
  await page.getByRole('button', { name: copy.startWriting }).click()
  await switchScriptView(page, copy.layoutFountain)
  const editor101 = page.getByRole('textbox', { name: copy.fountainScript })
  await editor101.fill('INT. PRECINCT - DAY\n\nMARA\nShift starts now.\n')
  await editor101.blur()

  // Open Episodes module, add Block 1 and Episode 102
  await openSection(page, 'Episodes')
  await expect(page.getByRole('heading', { name: 'Episodes', level: 1 })).toBeVisible()
  await axe(page, 'episodes screen initial')

  await page.getByPlaceholder(copy.blockNamePlaceholder).fill('Block 1')
  await page.getByRole('button', { name: copy.blockAdd }).click()
  await expect(page.locator('.blocks-list')).toContainText('Block 1')

  await page.getByRole('textbox', { name: copy.episodeCodeLabel }).fill('102')
  await page.getByRole('textbox', { name: copy.episodeTitleLabel, exact: true }).fill('Night Watch')
  await page.getByRole('button', { name: copy.episodeAdd }).click()
  await expect(page.locator('.episodes-list')).toContainText('102')

  // Open Ep 102 script directly from Episodes list
  const ep102Card = page.locator('.episode-card', { hasText: '102' })
  await ep102Card.getByRole('button', { name: copy.episodeOpenScript }).click()
  await expect(page.getByRole('combobox', { name: copy.episodeSwitcherLabel })).toContainText('102 · Night Watch')

  // Write Ep 102 script with MARA + guest DR. CHEN
  await page.getByRole('button', { name: copy.startWriting }).click()
  await switchScriptView(page, copy.layoutFountain)
  const editor102 = page.getByRole('textbox', { name: copy.fountainScript })
  await editor102.fill('EXT. DOCKS - NIGHT\n\nMARA\nHold the perimeter.\n\nDR. CHEN\nFound the ledger.\n')
  await editor102.blur()

  // Sync cast from episode scripts, assign TV cast tiers in Episodes, and renumber cast by tier
  await openSection(page, 'Episodes')
  await page.getByRole('button', { name: copy.seriesCastRenumber }).click()
  await page.getByLabel(`${copy.castTierLabel} for MARA`).selectOption('series-regular')
  await page.getByLabel(`${copy.castTierLabel} for DR. CHEN`).selectOption('guest-star')
  await page.getByRole('button', { name: copy.seriesCastRenumber }).click()

  const maraRow = page.locator('.series-cast-row', { hasText: 'MARA' })
  const chenRow = page.locator('.series-cast-row', { hasText: 'DR. CHEN' })
  await expect(maraRow.locator('.series-cast-id')).toHaveText('1')
  await expect(chenRow.locator('.series-cast-id')).toHaveText('201')
  await axe(page, 'episodes screen with cast tiers')

  // Stripboard displays episode pills for both episodes and supports episode filtering
  await openSection(page, 'Stripboard')
  await expect(page.locator('.strip-episode-pill', { hasText: '101' }).first()).toBeVisible()
  await expect(page.locator('.strip-episode-pill', { hasText: '102' }).first()).toBeVisible()
  await expect(page.getByRole('combobox', { name: copy.stripboardEpisodeFilter })).toBeVisible()

  // Sides picks Episode 102 and renders Ep 102 dialogue in Sides Reader
  await openSection(page, 'Sides')
  const epSelect = page.getByRole('combobox', { name: copy.sidesEpisodeFilter })
  await expect(epSelect).toBeVisible()
  const ep102Value = await epSelect.locator('option', { hasText: '102 · Night Watch' }).getAttribute('value')
  expect(ep102Value).toBeTruthy()
  await epSelect.selectOption(ep102Value!)
  const reader = page.getByRole('region', { name: copy.sidesModeReader })
  await expect(reader).toContainText('Ep 102')
  await expect(reader).toContainText('Found the ledger.')
})

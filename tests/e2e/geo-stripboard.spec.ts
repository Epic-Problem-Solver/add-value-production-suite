import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'
import { openSection } from './helpers/nav'

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad, label).toEqual([])
}

const script = [
  'EXT. MILL BARN - DAY',
  '',
  'MAE',
  'Meet at the barn.',
  '',
  'EXT. RIVER BEND - DAY',
  '',
  'JON',
  'Down by the water.',
].join('\n')

test('Geographical stripboard pulls locations from Location Scout and visualizes them around Home base', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'geo-test.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(script),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await expect(page.getByRole('heading', { name: 'Breakdown' })).toBeVisible()

  // Scout two locations in Location Scout
  await openSection(page, 'Location scout')
  await page.getByLabel(copy.captureScoutNewLocation).fill('Mill Barn')
  await page.getByLabel(copy.captureScoutParking).fill('Gravel lot')
  await page.getByRole('button', { name: copy.captureScoutSave }).click()

  await page.getByLabel(copy.captureScoutNewLocation).fill('River Bend')
  await page.getByLabel(copy.captureScoutNotes).fill('Morning sun on east bank')
  await page.getByRole('button', { name: copy.captureScoutSave }).click()

  // Assign Scene 1 to Mill Barn on Stripboard
  await openSection(page, 'Stripboard')
  await page.getByRole('checkbox', { name: 'EXT. MILL BARN - DAY' }).check()
  const assignBar = page.locator('.element-form', { has: page.getByRole('button', { name: copy.assignLocation }) })
  await assignBar.getByRole('combobox', { name: copy.shootLocation }).selectOption({ label: 'Mill Barn' })
  await page.getByRole('button', { name: copy.assignLocation }).click()

  // Switch to Geo map inside Stripboard
  await page.getByRole('button', { name: copy.stripViewGeo }).click()
  const canvas = page.locator('svg.geo-svg')
  await expect(canvas).toBeVisible()

  // Default blue Home base hub is present
  await expect(canvas.getByRole('button', { name: copy.geoHomeBaseDefault, exact: true })).toBeVisible()

  // Pull scouted locations from Location Scout onto the map
  await page.getByRole('button', { name: copy.geoPullFromScout }).click()
  const millNode = canvas.locator('.geo-node', { hasText: 'Mill Barn' })
  const riverNode = canvas.locator('.geo-node', { hasText: 'River Bend' })
  await expect(millNode).toContainText('Sc. 1')
  await expect(riverNode).toBeVisible()

  // Select Mill Barn bubble: auto-outlined yellow for DAY scene, then switch to Sunset (red) and add a note
  await millNode.click()
  const inspector = page.getByRole('region', { name: copy.geoInspectorHeading })
  await expect(inspector).toContainText('Gravel lot')
  await expect(inspector.getByLabel(copy.geoBorderColor)).toHaveValue('amber')
  await inspector.getByLabel(copy.geoBorderColor).selectOption('red')
  await inspector.getByLabel(copy.geoNodeNote).fill('1hr')
  await inspector.getByLabel(copy.geoNodeNote).blur()
  await expect(canvas).toContainText('1hr')

  // Select a travel link and set travel minutes to 35
  const link = canvas.locator('.geo-link-group').first()
  await link.click()
  await inspector.getByLabel(copy.geoTravelMinutes).fill('35')
  await inspector.getByLabel(copy.geoTravelMinutes).blur()
  await expect(canvas).toContainText('35 minutes')

  // Add a custom TBD bubble directly on the map
  const customPanel = page.getByRole('region', { name: copy.geoAddCustomHeading })
  await customPanel.getByLabel(copy.geoCustomName).fill('TBD = Borehole')
  await customPanel.getByRole('button', { name: copy.geoAddBubble }).click()
  await expect(canvas.locator('.geo-node', { hasText: 'TBD = Borehole' })).toBeVisible()

  await axe(page, 'geographical stripboard')

  // Jump back to Stripboard filtered to Mill Barn
  await millNode.click()
  await inspector.getByRole('button', { name: copy.geoFilterOnBoard }).click()
  const filterBar = page.getByRole('region', { name: copy.filterBarHeading })
  await expect(filterBar.getByRole('combobox', { name: copy.filterLocation })).toHaveValue(/.+/)
})

test('Geographical stripboard supports multiple regional teams (England and Colorado)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'multi-team.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(script),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await expect(page.getByRole('heading', { name: 'Breakdown' })).toBeVisible()

  // Scout one location in England and one in Colorado using Location Scout's Team / region field
  await openSection(page, 'Location scout')
  await page.getByLabel(copy.captureScoutNewLocation).fill('Oxford Barn')
  await page.getByLabel(copy.captureScoutTeam).fill('England')
  await page.getByRole('button', { name: copy.captureScoutSave }).click()

  await page.getByLabel(copy.captureScoutNewLocation).fill('Boulder Trail')
  await page.getByLabel(copy.captureScoutTeam).fill('Colorado')
  await page.getByRole('button', { name: copy.captureScoutSave }).click()

  // Open Stripboard -> Geo map and create teams directly from Location Scout
  await openSection(page, 'Stripboard')
  await page.getByRole('button', { name: copy.stripViewGeo }).click()
  await page.getByRole('button', { name: copy.geoSyncTeamsFromScout }).click()

  const teamsBar = page.getByRole('region', { name: copy.geoTeamsLabel })
  await expect(teamsBar.getByRole('button', { name: /England \(1\)/ })).toBeVisible()
  await expect(teamsBar.getByRole('button', { name: /Colorado \(1\)/ })).toBeVisible()

  // Switching to England shows Oxford Barn + England's Home base (and NOT Boulder Trail)
  await teamsBar.getByRole('button', { name: /England/ }).click()
  const canvas = page.locator('svg.geo-svg')
  await expect(canvas.locator('.geo-node', { hasText: 'Oxford Barn' })).toBeVisible()
  await expect(canvas.locator('.geo-node', { hasText: 'Boulder Trail' })).toHaveCount(0)

  // Switching to Colorado shows Boulder Trail + Colorado's Home base
  await teamsBar.getByRole('button', { name: /Colorado/ }).click()
  await expect(canvas.locator('.geo-node', { hasText: 'Boulder Trail' })).toBeVisible()
  await expect(canvas.locator('.geo-node', { hasText: 'Oxford Barn' })).toHaveCount(0)

  // Compare all teams shows both England and Colorado maps side by side
  await teamsBar.getByRole('button', { name: copy.geoViewAllTeams }).click()
  await expect(page.locator('.geo-team-card', { hasText: 'England' })).toBeVisible()
  await expect(page.locator('.geo-team-card', { hasText: 'Colorado' })).toBeVisible()
  await axe(page, 'multi-team geo stripboard compare view')

  // Add a third team manually
  await teamsBar.getByLabel(copy.geoAddTeamName).fill('Iceland Unit')
  await teamsBar.getByRole('button', { name: copy.geoAddTeamAction }).click()
  await expect(teamsBar.getByRole('button', { name: /Iceland Unit \(0\)/ })).toBeVisible()
})

import { openSection } from './helpers/nav'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad, label).toEqual([])
}

const script = [
  'EXT. BARN - NIGHT',
  '',
  'MAE',
  'Watch the lantern.',
  '',
  'INT. BARN - DAY',
  '',
  'JON',
  'Morning light.',
  '',
  'EXT. HARBOR - DAY',
  '',
  'MAE',
  'Boats are leaving.',
  '',
  'JON',
  'Wait for me.',
].join('\n')

async function loadScriptProject(page: Page) {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'harbor.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(script),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await expect(page.getByRole('heading', { name: 'Breakdown' })).toBeVisible()
}

async function assignCastOnStripboard(page: Page) {
  const bulk = page.locator('.element-form', { has: page.getByRole('button', { name: copy.assignCast }) })
  // Assign MAE (1) to Scene 1 and Scene 3
  await page.getByRole('checkbox', { name: 'EXT. BARN - NIGHT' }).check()
  await page.getByRole('checkbox', { name: 'EXT. HARBOR - DAY' }).check()
  await bulk.getByRole('combobox', { name: copy.sortCast }).selectOption({ label: 'MAE' })
  await page.getByRole('button', { name: copy.assignCast }).click()
  await page.getByRole('checkbox', { name: 'EXT. BARN - NIGHT' }).uncheck()
  // Assign JON (2) to Scene 2 and Scene 3 (Scene 3 still checked)
  await page.getByRole('checkbox', { name: 'INT. BARN - DAY' }).check()
  await bulk.getByRole('combobox', { name: copy.sortCast }).selectOption({ label: 'JON' })
  await page.getByRole('button', { name: copy.assignCast }).click()
  await page.getByRole('checkbox', { name: 'INT. BARN - DAY' }).uncheck()
  await page.getByRole('checkbox', { name: 'EXT. HARBOR - DAY' }).uncheck()
}

test('P1 split view, cast pills, density toggle, highlight/isolate filters, multi-level sort, and metrics bar', async ({
  page,
}) => {
  await loadScriptProject(page)
  await openSection(page, 'Stripboard')
  await assignCastOnStripboard(page)

  // Sticky metrics bar is visible and starts at 0 shoot days
  const metricsBar = page.getByRole('region', { name: copy.metricsBarLabel })
  await expect(metricsBar).toBeVisible()
  await expect(metricsBar.locator('[data-metric="shoot-days"]')).toHaveText('0')

  // Inline cast ID pills appear on strips (MAE = 1, JON = 2)
  const scene1Strip = page.locator('li.strip', { hasText: 'EXT. BARN - NIGHT' })
  await expect(scene1Strip.locator('.strip-cast-pill')).toContainText(['1'])
  const scene3Strip = page.locator('li.strip', { hasText: 'EXT. HARBOR - DAY' })
  await expect(scene3Strip.locator('.strip-cast-pill')).toContainText(['1', '2'])

  // Detailed vs Compact strip layout toggle
  await page.getByRole('button', { name: copy.stripDetailed }).click()
  await expect(page.locator('.strip-scale')).toHaveAttribute('data-strip-density', 'detailed')
  await expect(scene1Strip.locator('.strip-cast-pill')).toContainText(['1 MAE'])
  await page.getByRole('button', { name: copy.stripCompact }).click()
  await expect(page.locator('.strip-scale')).toHaveAttribute('data-strip-density', 'compact')

  // Filter bar: Highlight (dim non-matching) vs Isolate
  const filterBar = page.getByRole('region', { name: copy.filterBarHeading })
  await filterBar.getByRole('combobox', { name: copy.filterDayNight }).selectOption('night')
  await expect(scene1Strip).toHaveAttribute('data-filter-state', 'match')
  await expect(scene3Strip).toHaveAttribute('data-filter-state', 'dim')
  await axe(page, 'stripboard highlight dim mode')

  await filterBar.getByRole('button', { name: copy.filterIsolate }).click()
  await expect(scene1Strip).toBeVisible()
  await expect(scene3Strip).toHaveCount(0)
  await filterBar.getByRole('button', { name: copy.clearFilters }).click()
  await expect(scene3Strip).toBeVisible()

  // Multi-level sort (INT/EXT then Day/Night) undoable in one step
  await page.getByRole('combobox', { name: copy.sortStrips }).selectOption('int-ext')
  await page.getByRole('combobox', { name: copy.sortThenBy }).selectOption('day-night')
  await page.getByRole('button', { name: copy.sortStrips }).click()
  await expect(page.getByText(copy.stripsSortedUndo)).toBeVisible()
  const boneyardItems = page.getByRole('list', { name: 'Boneyard (3)' }).getByRole('listitem')
  // EXT DAY (scene 3), EXT NIGHT (scene 1), INT DAY (scene 2)
  await expect(boneyardItems.nth(0)).toContainText('EXT. HARBOR - DAY')
  await expect(boneyardItems.nth(1)).toContainText('EXT. BARN - NIGHT')
  await expect(boneyardItems.nth(2)).toContainText('INT. BARN - DAY')
  await page.getByRole('button', { name: copy.undo }).click()
  await expect(boneyardItems.nth(0)).toContainText('EXT. BARN - NIGHT')

  // Split view: Board + Boneyard side-by-side and transfer strip
  await page.getByRole('button', { name: copy.splitView }).click()
  await expect(page.locator('.stripboard-split')).toHaveAttribute('data-split-mode', 'boneyard')
  await scene1Strip.getByRole('button', { name: copy.moveToBoard }).click()
  await expect(metricsBar.locator('[data-metric="shoot-days"]')).toHaveText('1')

  // Add a 2nd Unit and transfer strip between units in Split view
  await page.getByRole('button', { name: copy.addUnit }).click()
  await expect(page.locator('.stripboard-split')).toHaveAttribute('data-split-mode', 'schedule')
  const rightPane = page.locator('.stripboard-pane').nth(1)
  await expect(rightPane).toContainText('Main Unit')
  await page.locator('.stripboard-pane').nth(0).locator('li.strip', { hasText: 'EXT. BARN - NIGHT' })
    .getByRole('button', { name: copy.transferToRight })
    .click()
  await expect(rightPane.locator('li.strip', { hasText: 'EXT. BARN - NIGHT' })).toBeVisible()
  await page.getByRole('button', { name: copy.undo }).click()
  await expect(rightPane.locator('li.strip', { hasText: 'EXT. BARN - NIGHT' })).toHaveCount(0)
  await axe(page, 'stripboard split view')
})

test('P1 conflicts, blackout dates in Elements and Locations, non-shoot calendar days, and 360px responsive layout', async ({
  page,
}) => {
  await loadScriptProject(page)

  // Add blackout date on MAE in Elements profile
  await openSection(page, 'Elements')
  await page.getByRole('button', { name: `${copy.elementProfile} 1 MAE` }).click()
  const profile = page.getByRole('region', { name: copy.elementProfile })
  await profile.locator('summary', { hasText: copy.blackoutDates }).click()
  await profile.getByLabel(copy.blackoutDateInput).fill('2026-07-01')
  await profile.getByRole('button', { name: copy.addBlackoutDate }).click()
  await expect(profile).toContainText('2026-07-01')
  await axe(page, 'elements blackout dates')

  // Add two locations in Locations view, with a blackout date on Barn for 2026-07-02
  await openSection(page, 'Locations')
  const addLocForm = page.getByRole('form', { name: copy.addLocation })
  await addLocForm.getByLabel(copy.locationName).fill('Barn')
  await addLocForm.getByRole('button', { name: copy.addLocation }).click()
  await addLocForm.getByLabel(copy.locationName).fill('Harbor')
  await addLocForm.getByRole('button', { name: copy.addLocation }).click()

  const barnCard = page.getByRole('article', { name: 'Barn' })
  await barnCard.getByLabel(copy.blackoutDateInput).fill('2026-07-02')
  await barnCard.getByRole('button', { name: copy.addBlackoutDate }).click()
  await expect(barnCard).toContainText('2026-07-02')
  await axe(page, 'locations blackout dates')

  // Go to Stripboard, set Start date 2026-07-01, assign cast & locations, and build 2 days
  await openSection(page, 'Stripboard')
  await assignCastOnStripboard(page)
  await page.getByLabel(copy.scheduleStartDate).fill('2026-07-01')

  // Assign Barn to scene 2 and Harbor to scene 3
  await page.getByRole('checkbox', { name: 'INT. BARN - DAY' }).check()
  const bulk = page.locator('.element-form', { has: page.getByRole('button', { name: copy.assignLocation }) })
  await bulk.getByRole('combobox', { name: copy.shootLocation }).selectOption({ label: 'Barn' })
  await page.getByRole('button', { name: copy.assignLocation }).click()
  await page.getByRole('checkbox', { name: 'INT. BARN - DAY' }).uncheck()

  await page.getByRole('checkbox', { name: 'EXT. HARBOR - DAY' }).check()
  await bulk.getByRole('combobox', { name: copy.shootLocation }).selectOption({ label: 'Harbor' })
  await page.getByRole('button', { name: copy.assignLocation }).click()
  await page.getByRole('checkbox', { name: 'EXT. HARBOR - DAY' }).uncheck()

  // Add Day 1 (2026-07-01) and move scene 1 (NIGHT, MAE) onto Day 1 via Split view -> Board
  await page.getByRole('button', { name: copy.addDayBreak }).click()
  await page.getByRole('button', { name: copy.splitView }).click()
  await page.locator('li.strip', { hasText: 'EXT. BARN - NIGHT' }).getByRole('button', { name: copy.moveToBoard }).click()

  // Add Day 2 (2026-07-02) and move scene 2 (DAY, Barn) and scene 3 (DAY, Harbor) onto Day 2
  await page.getByRole('button', { name: copy.addDayBreak }).click()
  await page.locator('li.strip', { hasText: 'INT. BARN - DAY' }).getByRole('button', { name: copy.moveToBoard }).click()
  await page.locator('li.strip', { hasText: 'EXT. HARBOR - DAY' }).getByRole('button', { name: copy.moveToBoard }).click()

  // Verify auto-computed dates & all 4 conflict badges
  const day1 = page.locator('li.strip', { has: page.getByRole('button', { name: 'Move strip, Day 1', exact: true }) })
  const day2 = page.locator('li.strip', { has: page.getByRole('button', { name: 'Move strip, Day 2', exact: true }) })
  await expect(day1).toContainText('2026-07-01')
  await expect(day2).toContainText('2026-07-02')
  await expect(page.locator('li.strip .strip-conflict-badge', { hasText: 'Unavailable: MAE' }).first()).toBeVisible()
  await expect(page.locator('li.strip .strip-conflict-badge', { hasText: 'Location blackout: Barn' }).first()).toBeVisible()
  await expect(page.locator('li.strip .strip-conflict-badge', { hasText: 'Turnaround <12h' }).first()).toBeVisible()
  await expect(page.locator('li.strip .strip-conflict-badge', { hasText: 'Company move' }).first()).toBeVisible()

  const metricsBar = page.getByRole('region', { name: copy.metricsBarLabel })
  await expect(metricsBar.locator('[data-metric="location-moves"]')).toHaveText('1')
  await expect(metricsBar.locator('[data-metric="active-conflicts"]')).not.toHaveText('0')

  // Add a non-shoot day on 2026-07-02 -> Day 2 shifts to 2026-07-03, resolving Turnaround & Location blackout!
  await page.locator('.strip-drawer summary').click()
  await page.getByLabel(copy.nonShootDate).fill('2026-07-02')
  await page.getByLabel(copy.nonShootKind).selectOption('off')
  await page.getByRole('button', { name: copy.addNonShootDay }).click()
  await expect(day2).toContainText('2026-07-03')
  await expect(page.locator('li.strip .strip-conflict-badge', { hasText: 'Turnaround <12h' })).toHaveCount(0)
  await expect(page.locator('li.strip .strip-conflict-badge', { hasText: 'Location blackout: Barn' })).toHaveCount(0)
  // MAE works Day 1 (07-01) and Day 2 (07-03) across Off day (07-02) -> 1 hold day
  await expect(metricsBar.locator('[data-metric="hold-days"]')).toHaveText('1')

  await axe(page, 'stripboard conflicts and calendar drawer')

  // Check 360px viewport has no document horizontal overflow outside the stripboard
  await page.setViewportSize({ width: 360, height: 800 })
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)
  expect(fits).toBe(true)
  await axe(page, 'stripboard 360px mobile')
})

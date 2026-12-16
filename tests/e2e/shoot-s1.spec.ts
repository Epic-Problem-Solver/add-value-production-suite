import { openSection } from './helpers/nav'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'

const scriptText = [
  'INT. BARN - DAY',
  '',
  'MAYA',
  'Roll camera.',
  '',
  'EXT. FIELD - DAY',
  '',
  'JON',
  'Hold for sound.',
].join('\n')

// Tiny valid 1x1 PNG buffer for reference still upload test.
const tinyPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=',
  'base64',
)

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad).toEqual([])
}

test('Stage S1: Call Sheet shot link, Set Log & DPR, Take Log, Gear Pack Sheet, and Releases', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.addInitScript(() => {
    const target = window as Window & {
      showSaveFilePicker?: (options?: { suggestedName?: string }) => Promise<FileSystemFileHandle>
    }
    target.showSaveFilePicker = async (options) => {
      const root = await navigator.storage.getDirectory()
      const name = options?.suggestedName ?? 'export.bin'
      return root.getFileHandle(name, { create: true })
    }
  })

  // 1. Import a 2-scene script.
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 's1-shoot.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(scriptText),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await expect(page.getByRole('heading', { name: 'Breakdown', level: 1 })).toBeVisible()

  // 2. Add a location ("Red Barn") and a device contact ("Ada Lane") for Releases pre-fill.
  await openSection(page, 'Locations')
  const addLocForm = page.getByRole('form', { name: copy.addLocation })
  await addLocForm.getByLabel(copy.locationName).fill('Red Barn')
  await addLocForm.getByRole('button', { name: copy.addLocation }).click()
  const barnCard = page.getByRole('article', { name: 'Red Barn' })
  await barnCard.getByLabel(copy.address, { exact: true }).fill('42 Harvest Lane')
  await barnCard.getByLabel(copy.address, { exact: true }).blur()

  await openSection(page, 'Contacts')
  const addContactForm = page.getByRole('form', { name: copy.addContact })
  await addContactForm.getByLabel(copy.contactName).fill('Ada Lane')
  await addContactForm.getByRole('button', { name: copy.addContact }).click()
  await expect(page.getByRole('article', { name: 'Ada Lane' })).toBeVisible()

  // 3. Create a Shot List with 2 shots linked to Scene 1 and Scene 2.
  await openSection(page, 'Shot lists')
  await page.getByLabel(copy.shotListName).fill('Main Unit')
  await page.getByRole('button', { name: copy.addShotList, exact: true }).click()

  const shotForm = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: copy.addShot, exact: true }) })
    .first()
  await shotForm.getByRole('combobox', { name: copy.shotScene, exact: true }).selectOption({ index: 1 })
  await shotForm.getByRole('textbox', { name: copy.shotDescription, exact: true }).fill('Wide establishing barn')
  await shotForm.getByRole('button', { name: copy.addShot, exact: true }).click()

  await shotForm.getByRole('combobox', { name: copy.shotScene, exact: true }).selectOption({ index: 2 })
  await shotForm.getByRole('textbox', { name: copy.shotDescription, exact: true }).fill('Track across field')
  await shotForm.getByRole('button', { name: copy.addShot, exact: true }).click()

  // 4. Schedule Day 1 with both scenes on Stripboard.
  await openSection(page, 'Stripboard')
  await page.getByLabel(copy.scheduleStartDate).fill('2026-12-10')
  await page.getByRole('button', { name: copy.splitView }).click()
  await page.getByRole('button', { name: copy.addDayBreak }).click()
  await page.locator('li.strip', { hasText: 'INT. BARN - DAY' }).getByRole('button', { name: copy.moveToBoard }).click()
  await page.locator('li.strip', { hasText: 'EXT. FIELD - DAY' }).getByRole('button', { name: copy.moveToBoard }).click()

  // 5. Verify Call Sheets displays "Planned shots for this day" and jumps to #/set-log.
  await openSection(page, 'Call sheets')
  await page.getByRole('combobox', { name: copy.shootDay, exact: true }).selectOption({ label: 'Day 1' })
  await page.getByRole('tab', { name: new RegExp(`^${copy.callSheetTabDayDetails}`) }).click()
  const plannedSection = page.getByRole('region', { name: copy.plannedShotsForDay })
  await expect(plannedSection).toBeVisible()
  await expect(plannedSection).toContainText('Wide establishing barn')
  await expect(plannedSection).toContainText('Track across field')
  await axe(page)

  await plannedSection.getByRole('link', { name: copy.openSetLogCheckoff }).click()
  await expect(page.getByRole('heading', { name: 'Set log & DPR', level: 1 })).toBeVisible()

  // 6. S1.1 & S1.2 — Daily progress & DPR tab.
  await expect(page.getByTestId('dpr-scenes-shot')).toHaveText('0 / 2')
  await expect(page.getByTestId('dpr-shots-completed')).toHaveText('0 / 2')

  await page.getByRole('checkbox', { name: /INT\. BARN - DAY/ }).check()
  await page.getByRole('checkbox', { name: /Wide establishing barn/ }).check()
  await expect(page.getByTestId('dpr-scenes-shot')).toHaveText('1 / 2')
  await expect(page.getByTestId('dpr-shots-completed')).toHaveText('1 / 2')

  await page.getByLabel(copy.dprCrewCall).fill('07:00')
  await page.getByLabel(copy.dprFirstShot).fill('07:40')
  await page.getByLabel(copy.dprCameraWrap).fill('18:30')
  await page.getByLabel(copy.dprDelays, { exact: true }).fill('10 min passing plane')
  await page.getByLabel(copy.dprWrapNotes, { exact: true }).fill('All barn coverage in the can.')
  await page.getByRole('button', { name: copy.dprSaveLog }).click()

  await page.getByRole('button', { name: copy.dprExportPdf }).click()
  await expect(page.getByText(copy.dprPdfSaved)).toBeVisible()
  await axe(page)

  // 7. S1.3 — Take log tab.
  await page.getByRole('tab', { name: copy.setLogTabTakes }).click()
  const takeForm = page.getByRole('form', { name: copy.takeLogAddHeading })
  await expect(takeForm.getByLabel(copy.takeLogTakeNumber)).toHaveValue('1')
  await takeForm.getByLabel(copy.takeLogLens).fill('35mm')
  await takeForm.getByLabel(copy.takeLogCameraRoll).fill('A001')
  await takeForm.getByLabel(copy.takeLogSoundRoll).fill('S001')
  await takeForm.getByLabel(copy.takeLogNotes).fill('Good pace, slight mic bump')
  await takeForm.locator('input[type="file"]').setInputFiles({
    name: 'still-1.png',
    mimeType: 'image/png',
    buffer: tinyPng,
  })
  await takeForm.getByRole('button', { name: copy.takeLogAddAction }).click()

  // Auto-suggested take number advances to 2!
  await expect(takeForm.getByLabel(copy.takeLogTakeNumber)).toHaveValue('2')
  await takeForm.getByLabel(copy.takeLogCircle).check()
  await takeForm.getByLabel(copy.takeLogNotes).fill('Print take!')
  await takeForm.getByRole('button', { name: copy.takeLogAddAction }).click()

  await expect(page.getByTestId('take-log-count')).toContainText('2 takes · 1 circled')
  await page.getByLabel(copy.takeLogFilterCircled).check()
  await expect(page.getByTestId('take-log-list').locator('li')).toHaveCount(1)
  await page.getByLabel(copy.takeLogFilterCircled).uncheck()
  await expect(page.getByTestId('take-log-list').locator('li')).toHaveCount(2)

  await page.getByRole('button', { name: copy.takeLogExportCsv }).click()
  await expect(page.getByText(copy.takeLogCsvSaved)).toBeVisible()
  await axe(page)

  // 8. S1.4 — Gear pack sheet tab.
  await page.getByRole('tab', { name: copy.setLogTabGear }).click()
  const gearForm = page.getByRole('form', { name: copy.gearAddHeading })
  await gearForm.getByLabel(copy.gearName).fill('FX6 Camera Kit')
  await gearForm.getByLabel(copy.gearDepartment).fill('Camera')
  await gearForm.getByRole('group', { name: copy.gearOwnership }).getByRole('button', { name: copy.gearRented }).click()
  await gearForm.getByLabel(copy.gearVendor).fill('LensRentals')
  await gearForm.getByLabel(copy.gearQuantity, { exact: true }).fill('2')
  await gearForm.getByRole('button', { name: copy.gearAddAction }).click()

  await gearForm.getByLabel(copy.gearName).fill('Boom Pole')
  await gearForm.getByLabel(copy.gearDepartment).fill('Sound')
  await gearForm.getByRole('group', { name: copy.gearOwnership }).getByRole('button', { name: copy.gearOwned }).click()
  await gearForm.getByLabel(copy.gearQuantity, { exact: true }).fill('1')
  await gearForm.getByRole('button', { name: copy.gearAddAction }).click()

  await expect(page.getByTestId('gear-total-items')).toHaveText('2 (3 units)')
  const fx6Card = page.getByTestId('gear-item-list').locator('li', { hasText: 'FX6 Camera Kit' })
  await fx6Card.getByRole('checkbox', { name: copy.gearPacked }).check()
  await expect(page.getByTestId('gear-packed-count')).toHaveText('1 / 2')

  const ownershipFilter = page.getByRole('group', { name: copy.gearFilterOwnership })
  await ownershipFilter.getByRole('button', { name: copy.gearRented }).click()
  await expect(page.getByTestId('gear-item-list').locator('li')).toHaveCount(1)
  await ownershipFilter.getByRole('button', { name: copy.gearAllOwnership }).click()

  await page.getByRole('button', { name: copy.gearExportPdf }).click()
  await expect(page.getByText(copy.gearPdfSaved)).toBeVisible()
  await axe(page)

  // 9. S1.4 — Releases tab.
  await page.getByRole('tab', { name: copy.setLogTabReleases }).click()
  await expect(page.getByTestId('releases-legal-notice')).toContainText(copy.releasesNotice)

  const talentForm = page.getByRole('form', { name: copy.releaseTalentHeading })
  await talentForm.getByLabel(copy.releasePickContact).selectOption({ label: 'Ada Lane' })
  await expect(talentForm.getByLabel(copy.releaseTalentName)).toHaveValue('Ada Lane')
  await talentForm.getByRole('button', { name: copy.releaseExportTalentPdf }).click()
  await expect(page.getByText(copy.releasePdfSaved)).toBeVisible()

  await page.getByRole('group', { name: copy.releasesHeading }).getByRole('button', { name: copy.releaseLocationHeading }).click()
  const locForm = page.getByRole('form', { name: copy.releaseLocationHeading })
  await locForm.getByLabel(copy.releasePickLocation).selectOption({ label: 'Red Barn' })
  await expect(locForm.getByLabel(copy.releaseLocationName)).toHaveValue('Red Barn')
  await expect(locForm.getByLabel(copy.releaseLocationAddress)).toHaveValue('42 Harvest Lane')
  await axe(page)

  // 10. Mobile 360px check — zero horizontal scroll and clean axe.
  await page.setViewportSize({ width: 360, height: 800 })
  for (const tabName of [
    copy.setLogTabDpr,
    copy.setLogTabTakes,
    copy.setLogTabGear,
    copy.setLogTabReleases,
  ]) {
    await page.getByRole('tab', { name: tabName }).click()
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    )
    expect(fits, `no horizontal scroll on ${tabName} at 360px`).toBe(true)
  }
  await axe(page)
})

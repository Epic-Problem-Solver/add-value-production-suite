import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'
import { openSection } from './helpers/nav'

const scriptText = [
  'INT. STUDIO - DAY',
  '',
  'MAYA',
  'Roll camera.',
  '',
  'JON',
  'Speeding.',
].join('\n')

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad).toEqual([])
}

test('Casting: face board, 1st/2nd/3rd shortlist, profile bio/demo/tapes/notes, ensemble & booking', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/script')

  // Import a 2-character script (MAYA and JON)
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'casting-test.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(scriptText),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await expect(page.getByRole('heading', { name: 'Breakdown', level: 1 })).toBeVisible()

  // Open Casting section under Plan
  await openSection(page, 'Casting')
  await expect(page.getByRole('heading', { name: 'Casting', level: 1 })).toBeVisible()

  // Characters MAYA & JON appear automatically
  await expect(page.getByRole('button', { name: /MAYA/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /JON/ })).toBeVisible()

  // Add three candidates for MAYA
  const quickInput = page.getByLabel(copy.castingCandidateNameLabel)
  const addBtn = page.getByRole('button', { name: copy.castingAddCandidateAction })

  await quickInput.fill('Elena Vance')
  await addBtn.click()
  await quickInput.fill('Sora Takahashi')
  await addBtn.click()
  await quickInput.fill('Nadia Brooks')
  await addBtn.click()

  const grid = page.getByTestId('casting-face-grid')
  await expect(grid.getByRole('heading', { name: 'Elena Vance' })).toBeVisible()
  await expect(grid.getByRole('heading', { name: 'Sora Takahashi' })).toBeVisible()
  await expect(grid.getByRole('heading', { name: 'Nadia Brooks' })).toBeVisible()

  // One-click 1st / 2nd / 3rd shortlisting directly on face board cards
  await page
    .getByRole('group', { name: 'Shortlist rank for Elena Vance' })
    .getByRole('button', { name: copy.castingRank1 })
    .click()
  await page
    .getByRole('group', { name: 'Shortlist rank for Sora Takahashi' })
    .getByRole('button', { name: copy.castingRank2 })
    .click()
  await page
    .getByRole('group', { name: 'Shortlist rank for Nadia Brooks' })
    .getByRole('button', { name: copy.castingRank3 })
    .click()

  const shortlistRegion = page.getByRole('region', { name: 'Shortlist choices' })
  await expect(shortlistRegion).toContainText('Elena Vance')
  await expect(shortlistRegion).toContainText('Sora Takahashi')
  await expect(shortlistRegion).toContainText('Nadia Brooks')

  // Accessibility check on Face Board
  await axe(page)

  // Click into Elena Vance's profile
  await grid.getByRole('button', { name: /Elena Vance/ }).click()
  await expect(page.getByRole('region', { name: /Actor profile: Elena Vance/ })).toBeVisible()

  // Fill bio, demo reel link, director notes, CD notes, and add an audition tape with a timestamped note
  await page.getByLabel(copy.castingBioLabel).fill('Award-winning indie film lead based in Chicago.')
  await page.getByLabel(copy.castingDemoReelUrlLabel).fill('https://vimeo.com/123456789')
  await page.getByLabel(copy.castingDirectorNotesLabel).first().fill('Electric eye contact and timing.')
  await page.getByLabel(copy.castingCdNotesLabel).first().fill('Strong agent response, open in December.')

  await page.getByLabel(copy.castingTapeLabel).fill('Callback Scene 1')
  await page.getByLabel(copy.castingTapeUrl).fill('https://youtu.be/dQw4w9WgXcQ')
  await page.getByRole('button', { name: copy.castingTapeAddAction }).click()
  await expect(page.getByText('Callback Scene 1', { exact: true })).toBeVisible()

  await page.getByLabel(copy.castingTimecodeLabel).fill('0:34')
  await page.getByLabel(copy.castingTimecodeText).fill('Nailed the comedic turn')
  await page.getByRole('button', { name: copy.castingTimecodeAdd }).click()
  await expect(page.getByText('Nailed the comedic turn')).toBeVisible()

  // Save to Device Talent Pool and Book actor for role
  const statusBanner = page.locator('.casting-screen [role="status"]')
  await page.getByRole('button', { name: copy.castingSaveToPoolAction }).click()
  await expect(statusBanner).toContainText('Saved Elena Vance to device Talent Pool')
  await page.getByRole('button', { name: copy.castingBookActorAction }).click()
  await expect(statusBanner).toContainText('Booked Elena Vance as MAYA')

  // Accessibility check on Profile view
  await axe(page)

  // Return to Face Board and verify Ensemble & Compare tabs
  await page.getByRole('button', { name: new RegExp(copy.castingProfileClose) }).click()
  await page.getByRole('tab', { name: copy.castingTabEnsemble }).click()
  await expect(page.getByRole('region', { name: copy.castingTabEnsemble })).toContainText('Elena Vance')

  await page.getByRole('tab', { name: copy.castingTabCompare }).click()
  await expect(page.getByRole('region', { name: copy.castingTabCompare })).toContainText('Electric eye contact')

  await page.getByRole('tab', { name: copy.castingTabTalentPool }).click()
  await expect(page.getByRole('region', { name: copy.castingTabTalentPool })).toContainText('Elena Vance')

  // Verify booked actor synced straight into Contacts
  await openSection(page, 'Contacts')
  await expect(page.getByRole('heading', { name: 'Contacts', level: 1 })).toBeVisible()
  await expect(page.getByRole('article', { name: 'Elena Vance' })).toBeVisible()
})

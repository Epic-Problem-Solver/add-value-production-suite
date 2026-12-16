import { openSection } from './helpers/nav'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy, fill } from '../../src/ui/copy'

const tinyPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)

const scriptText = [
  'INT. BARN - DAY',
  '',
  'MAYA',
  'Hand me the brass lantern.',
  '',
  'She sets the brass lantern on the table.',
  '',
  'EXT. ROAD - DAY',
  '',
  'JON',
  'I see the brass lantern from here.',
  '',
  'INT. SHED - NIGHT',
  '',
  'The brass lantern flickers in the dark.',
].join('\n')

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad).toEqual([])
}

async function selectQuote(page: Page, quote: string) {
  await page.locator('.script-text').evaluate((root, target) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.parentElement?.closest('.tag-letter')) return NodeFilter.FILTER_REJECT
        return NodeFilter.FILTER_ACCEPT
      },
    })
    let node = walker.nextNode()
    while (node) {
      const text = node.textContent ?? ''
      const at = text.indexOf(target)
      if (at >= 0) {
        const range = document.createRange()
        range.setStart(node, at)
        range.setEnd(node, at + target.length)
        const selection = window.getSelection()
        selection?.removeAllRanges()
        selection?.addRange(range)
        root.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
        return
      }
      node = walker.nextNode()
    }
    throw new Error(`missing ${target}`)
  }, quote)
}

test('Stage B1: Tag-All occurrences, Department Prep Checklist, and Story-Day Continuity Matrix', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'lantern.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(scriptText),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await expect(page.getByRole('heading', { name: 'Breakdown', level: 1 })).toBeVisible()

  // Set Story Days on Scene 1 and Scene 2, and renumber cast so MAYA and JON are Cast elements.
  const storyDayInput = page.getByRole('textbox', { name: copy.storyDay, exact: true })
  await storyDayInput.fill('Day 1')
  await storyDayInput.blur()
  await page.getByRole('button', { name: 'EXT. ROAD - DAY' }).click()
  await storyDayInput.fill('Day 2')
  await storyDayInput.blur()
  await page.getByRole('button', { name: 'INT. BARN - DAY' }).click()
  await page.getByRole('tab', { name: new RegExp(`^${copy.breakdownTabElements}`) }).click()
  await page.getByRole('button', { name: copy.renumberCast }).click()
  await page.getByRole('tab', { name: new RegExp(`^${copy.breakdownTabScenes}`) }).click()

  // B1.1 — Tag first occurrence of "brass lantern" in Scene 1, then Tag-All occurrences across scenes.
  await selectQuote(page, 'brass lantern')
  await page.keyboard.press('5') // Props
  await expect(page.getByText(fill(copy.tagged, { name: 'brass lantern', category: 'Props' }))).toBeVisible()

  // Trigger Tag all occurrences directly in ScriptTagger.
  const taggerTagAll = page.locator('.tagger').getByRole('button', { name: copy.tagAllOccurrences })
  await expect(taggerTagAll).toBeVisible()
  await taggerTagAll.click()

  const tagAllPanel = page.getByRole('region', {
    name: fill(copy.tagAllHeading, { name: 'brass lantern' }),
  })
  await expect(tagAllPanel).toBeVisible()
  // 3 untagged occurrences remain: 2nd in Scene 1, 1st in Scene 2, 1st in Scene 3.
  const matchCheckboxes = tagAllPanel.locator('.tag-all-list input[type="checkbox"]')
  await expect(matchCheckboxes).toHaveCount(3)
  // Uncheck the last match (Scene 3) to simulate skipping a false positive.
  await matchCheckboxes.nth(2).uncheck()
  await tagAllPanel.getByRole('button', { name: fill(copy.tagAllConfirm, { count: '2' }) }).click()

  // Status announcement reports 2 tagged occurrences.
  await expect(
    page.getByText(fill(copy.tagAllDone, { count: '2', name: 'brass lantern' })),
  ).toBeVisible()
  // Scene 1 now has 2 marks for brass lantern.
  await expect(page.locator('.tag-mark')).toHaveCount(2)
  // Scene 2 now has 1 mark for brass lantern.
  await page.getByRole('button', { name: 'EXT. ROAD - DAY' }).click()
  await expect(page.locator('.tag-mark')).toHaveCount(1)

  // Single-step Ctrl+Z undoes the entire Tag-All batch!
  await page.keyboard.press('Control+z')
  await expect(page.locator('.tag-mark')).toHaveCount(0)
  await page.getByRole('button', { name: 'INT. BARN - DAY' }).click()
  await expect(page.locator('.tag-mark')).toHaveCount(1)

  // Re-apply via Ctrl+Y so brass lantern stays tagged across scenes.
  await page.keyboard.press('Control+y')
  await expect(page.locator('.tag-mark')).toHaveCount(2)

  // Navigate to Elements screen to test tabs (Manage elements default, Prep checklist, Wardrobe & HMU continuity).
  await openSection(page, 'Elements')
  await expect(page.getByRole('heading', { name: 'Elements', level: 1 })).toBeVisible()
  await expect(page.getByRole('tab', { name: copy.elementsTabManage })).toHaveAttribute('aria-selected', 'true')

  // Verify Element Profile exposes Prep status, Vendor, Reference photo, and Tag-All.
  await page.getByRole('button', { name: `${copy.elementProfile} brass lantern`, exact: true }).click()
  const profile = page.getByRole('region', { name: copy.elementProfile })
  await expect(profile.getByRole('combobox', { name: copy.prepStatusLabel })).toBeVisible()
  await expect(profile.getByLabel(copy.prepVendorLabel)).toBeVisible()
  await expect(profile.getByRole('button', { name: copy.tagAllOccurrences })).toBeVisible()

  // B1.2 — Switch to Prep checklist tab.
  await page.getByRole('tab', { name: copy.elementsTabPrep }).click()
  await expect(page.getByRole('tab', { name: copy.elementsTabPrep })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('prep-progress-summary')).toContainText('0 of 3 ready on set')

  // Update brass lantern status to Ready on Set, add vendor, and upload a reference photo.
  await page.getByRole('combobox', { name: `${copy.prepStatusLabel}, brass lantern` }).selectOption('ready')
  await expect(page.getByTestId('prep-progress-summary')).toContainText('1 of 3 ready on set')

  const vendorInput = page.getByLabel(`${copy.prepVendorLabel}, brass lantern`)
  await vendorInput.fill('Valley Prop House')
  await vendorInput.blur()
  await expect(vendorInput).toHaveValue('Valley Prop House')

  const prepCard = page.locator('.prep-card').filter({ hasText: 'brass lantern' })
  await prepCard.locator('input[type="file"]').setInputFiles({
    name: 'lantern.png',
    mimeType: 'image/png',
    buffer: tinyPng,
  })
  await expect(prepCard.locator('img.element-photo-preview')).toBeVisible()

  // Filter by Department = Props and Status = Ready on Set.
  await page.getByRole('combobox', { name: copy.prepDepartmentFilter }).selectOption({ label: 'Props' })
  await expect(page.getByTestId('prep-progress-summary')).toContainText('1 of 1 ready on set')
  await page.getByRole('combobox', { name: copy.prepStatusLabel, exact: true }).selectOption('ready')
  await expect(page.locator('.prep-card')).toHaveCount(1)

  // Export department pull-list PDF trigger is visible and accessible.
  await expect(page.getByRole('button', { name: copy.exportPullListPdf })).toBeEnabled()
  await axe(page)

  // B1.3 — Switch to Wardrobe & HMU continuity tab.
  await page.getByRole('tab', { name: copy.elementsTabContinuity }).click()
  await expect(page.getByRole('tab', { name: copy.elementsTabContinuity })).toHaveAttribute('aria-selected', 'true')

  // Verify Cast x Story Day headers include scenes.
  await expect(page.getByRole('columnheader', { name: 'Day 1 (Sc 1)' })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Day 2 (Sc 2)' })).toBeVisible()

  // Add a custom Story Day.
  await page.getByRole('textbox', { name: copy.continuityAddStoryDayLabel }).fill('Flashback')
  await page.getByRole('button', { name: copy.continuityAddStoryDayAction }).click()
  await expect(page.getByRole('columnheader', { name: 'Flashback' })).toBeVisible()

  // Click MAYA x Day 1 cell to open inline editor.
  await page.getByRole('button', { name: `MAYA, Day 1: ${copy.continuityAddLook}` }).click()
  const editor = page.getByRole('region', {
    name: fill(copy.continuityEditorHeading, { name: 'MAYA', day: 'Day 1' }),
  })
  await expect(editor).toBeVisible()
  await editor.getByRole('textbox', { name: copy.continuityLookLabel }).fill('Look 1 — Barn Coat')
  await editor.getByRole('textbox', { name: copy.continuityWardrobe }).fill('Canvas jacket and boots')
  await editor.getByRole('textbox', { name: copy.continuityHairMakeup }).fill('Loose braid, light dust')
  await editor.getByRole('textbox', { name: copy.continuityNotes }).fill('Match dirt on right cuff')

  // Upload a continuity reference photo and save.
  await editor.locator('input[type="file"]').setInputFiles({
    name: 'maya-look1.png',
    mimeType: 'image/png',
    buffer: tinyPng,
  })
  await expect(editor.locator('img.element-photo-preview')).toBeVisible()
  await editor.getByRole('button', { name: copy.continuitySaveLook }).click()

  // Matrix cell reflects saved look & photo count.
  const updatedCell = page.getByRole('button', { name: /MAYA, Day 1:.*Look 1 — Barn Coat/ })
  await expect(updatedCell).toContainText('Look 1 — Barn Coat')
  await expect(updatedCell).toContainText('1 photo')
  await expect(page.getByRole('button', { name: copy.exportContinuityPdf })).toBeEnabled()
  await axe(page)

  // Verify zero horizontal page overflow at 360px across both Prep Checklist and Continuity Matrix!
  await page.setViewportSize({ width: 360, height: 800 })
  const continuityFits = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
  )
  expect(continuityFits).toBe(true)

  await page.getByRole('tab', { name: copy.elementsTabPrep }).click()
  const prepFits = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
  )
  expect(prepFits).toBe(true)
})

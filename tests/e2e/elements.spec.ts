import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy, fill } from '../../src/ui/copy'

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

const barn = ['INT. BARN - DAY', '', 'She lifts the red umbrella.', '', 'EXT. ROAD - DAY', '', 'A car passes.'].join('\n')

test('elements can be merged, renamed, removed, and found with the scenes', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'barn.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(barn),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await expect(page.getByRole('heading', { name: 'Breakdown', level: 1 })).toBeFocused()

  const find = page.getByRole('textbox', { name: copy.findSceneOrElement, exact: true })
  await page.keyboard.press('Control+f')
  await expect(find).toBeFocused()
  await find.fill('road')
  await page.getByRole('list', { name: copy.findResults }).getByRole('button', { name: 'EXT. ROAD - DAY' }).click()
  await expect(page.getByRole('heading', { name: 'EXT. ROAD - DAY', level: 2 })).toBeVisible()
  await page.keyboard.press('Control+f')
  await page.keyboard.press('Escape')
  await page.keyboard.press('k')
  await expect(page.getByRole('heading', { name: 'INT. BARN - DAY', level: 2 })).toBeVisible()

  await selectQuote(page, 'red umbrella')
  await page.keyboard.press('5')
  await expect(page.getByText(fill(copy.tagged, { name: 'red umbrella', category: 'Props' }))).toBeVisible()

  await page.getByRole('tab', { name: new RegExp(`^${copy.breakdownTabElements}`) }).click()
  await page.getByRole('button', { name: copy.elementsNewElementToggle }).click()
  await page.getByRole('checkbox', { name: /Wardrobe/ }).check()
  await page.getByRole('textbox', { name: copy.elementName, exact: true }).fill('Coat')
  await page.getByRole('button', { name: copy.addElement }).click()
  await page.getByRole('checkbox', { name: /Props/ }).check()
  await page.getByRole('textbox', { name: copy.elementName, exact: true }).fill('Rope')
  await page.getByRole('button', { name: copy.addElement }).click()
  await page.getByRole('checkbox', { name: /Props/ }).check()
  await page.getByRole('textbox', { name: copy.elementName, exact: true }).fill('Pail')
  await page.getByRole('button', { name: copy.addElement }).click()

  await page.getByRole('button', { name: `${copy.elementProfile} red umbrella`, exact: true }).click()
  const profile = page.getByRole('region', { name: copy.elementProfile })
  const notes = profile.getByRole('textbox', { name: copy.elementNotes, exact: true })
  await notes.fill('Hero prop')
  await notes.blur()
  await expect(notes).toHaveValue('Hero prop')
  await expect(profile.getByRole('button', { name: 'INT. BARN - DAY' })).toBeVisible()

  await page.getByRole('checkbox', { name: 'Select Rope', exact: true }).check()
  await page.getByRole('checkbox', { name: 'Select Pail', exact: true }).check()
  await page.getByRole('button', { name: copy.mergeElements }).click()
  await expect(page.getByText(fill(copy.merged, { count: '2', name: 'Rope' }))).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'Pail' })).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('listitem').filter({ hasText: 'Pail' })).toBeVisible()

  await page.getByRole('checkbox', { name: 'Select red umbrella', exact: true }).check()
  await page.getByRole('checkbox', { name: 'Select Coat', exact: true }).check()
  await page.getByRole('button', { name: copy.mergeElements }).click()
  await expect(page.getByText(copy.mergeConflict)).toBeVisible()
  await page.getByRole('button', { name: 'Props', exact: true }).click()
  await expect(page.getByText(fill(copy.merged, { count: '2', name: 'red umbrella' }))).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'Coat' })).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('listitem').filter({ hasText: 'Coat' })).toBeVisible()

  await page.getByRole('checkbox', { name: 'Select Rope', exact: true }).check()
  await page.getByRole('checkbox', { name: 'Select Pail', exact: true }).check()
  await page.getByRole('textbox', { name: copy.newName, exact: true }).fill('Gear')
  await page.getByRole('button', { name: copy.renameElements }).click()
  await expect(page.getByRole('listitem').filter({ hasText: 'Gear' })).toHaveCount(2)

  await page.getByRole('button', { name: `${copy.elementProfile} Gear`, exact: true }).first().click()
  await page.getByRole('button', { name: copy.removeEverywhere }).click()
  await expect(page.getByRole('listitem').filter({ hasText: 'Gear' })).toHaveCount(1)
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('listitem').filter({ hasText: 'Gear' })).toHaveCount(2)
  await axe(page)
})

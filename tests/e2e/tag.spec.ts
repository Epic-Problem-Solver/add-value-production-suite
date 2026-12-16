import { expect, test, type Page } from '@playwright/test'
import { copy, fill } from '../../src/ui/copy'

const barn = ['INT. BARN - DAY', '', 'She lifts the red umbrella.', '', 'EXT. ROAD - DAY', '', 'A car passes.'].join('\n')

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

test('selected text tags from a key or the menu, and an edit keeps or loses it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'barn.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(barn),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await expect(page.getByRole('heading', { name: 'Breakdown' })).toBeVisible()

  await selectQuote(page, 'red umbrella')
  await page.keyboard.press('5')
  await expect(page.getByText(fill(copy.tagged, { name: 'red umbrella', category: 'Props' }))).toBeVisible()
  await expect(page.locator('.tag-mark')).toContainText('red umbrella')
  await expect(page.locator('.tag-letter')).toHaveText('P')

  await page.keyboard.press('Control+z')
  await expect(page.locator('.tag-mark')).toHaveCount(0)

  await selectQuote(page, 'red umbrella')
  await page.getByRole('button', { name: copy.tagAs }).click()
  await page.getByRole('menuitem', { name: 'Wardrobe' }).click()
  await expect(page.getByText(fill(copy.tagged, { name: 'red umbrella', category: 'Wardrobe' }))).toBeVisible()
  await expect(page.locator('.tag-letter')).toHaveText('W')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await expect(page.locator('.tag-mark')).toHaveCount(0)

  await selectQuote(page, 'red umbrella')
  await page.keyboard.press('5')
  await expect(page.locator('.tag-letter')).toHaveText('P')
  await selectQuote(page, 'red umbrella')
  await page.keyboard.press('7')
  await expect(page.locator('.tag-letter')).toHaveText('P W')

  await page.getByRole('button', { name: copy.breakdownEditTextToggle }).click()
  const sceneText = page.getByRole('textbox', { name: copy.sceneText })
  const current = await sceneText.inputValue()
  await sceneText.fill(current.replace('the red umbrella.', 'the red umbrella again.'))
  await sceneText.blur()
  await expect(page.locator('.tag-mark')).toContainText('red umbrella')
  await expect(page.getByText(copy.tagNotFound)).toHaveCount(0)

  const kept = await sceneText.inputValue()
  await sceneText.fill(kept.replace('red umbrella', 'coat'))
  await sceneText.blur()
  await expect(page.getByText(copy.tagNotFound)).toBeVisible()
  await expect(page.locator('.tag-mark')).toHaveCount(0)

  await page.getByRole('button', { name: copy.breakdownAddToSceneToggle }).click()
  await page.getByRole('textbox', { name: `${copy.elementName}, this scene`, exact: true }).fill('Stunt mat')
  await page.getByRole('combobox', { name: copy.sceneCategory }).selectOption({ label: 'Stunts' })
  await page.getByRole('button', { name: copy.addToScene }).click()
  await page.getByRole('tab', { name: new RegExp(`^${copy.breakdownTabElements}`) }).click()
  await expect(page.getByRole('listitem').filter({ hasText: 'Stunt mat' })).toBeVisible()
})

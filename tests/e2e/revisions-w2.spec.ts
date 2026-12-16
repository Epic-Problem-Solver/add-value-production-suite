import { createNewProject, openSection, switchScriptView } from './helpers/nav'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy, fill } from '../../src/ui/copy'

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad, label).toEqual([])
}

async function fits(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)
}

function scriptFile(name: string, text: string) {
  return { name, mimeType: 'text/plain', buffer: Buffer.from(text) }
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

test('Stage W2: revision colors, live change bars, revised-pages-only PDF, and non-destructive revision merge with undo', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.addInitScript(() => {
    const target = window as Window & {
      showSaveFilePicker?: (options?: { suggestedName?: string }) => Promise<FileSystemFileHandle>
    }
    target.showSaveFilePicker = async (options) => {
      const root = await navigator.storage.getDirectory()
      const name = options?.suggestedName || 'revised.pdf'
      return root.getFileHandle(name, { create: true })
    }
  })

  await page.goto('/')
  await createNewProject(page)
  await page.getByRole('button', { name: copy.startWriting }).click()
  await switchScriptView(page, copy.layoutSplit)

  // Write a 2-page script so we can test page-level revision tracking and revised-pages-only PDF.
  const page1Lines = Array.from({ length: 50 }, (_, idx) => `Beat line ${idx + 1} inside the barn.`).join('\n')
  const draft1 = [
    'Title: Harvest Revisions',
    '',
    'INT. BARN - DAY #1#',
    '',
    'Mae checks the brass lantern and red tractor.',
    page1Lines,
    '',
    'EXT. ROAD - NIGHT #2#',
    '',
    'A lonely truck rolls past the mailbox.',
    '',
  ].join('\n')

  const editor = page.getByRole('textbox', { name: copy.fountainScript })
  await editor.fill(draft1)
  await editor.blur()
  await expect(page.locator('.screenplay-preview .sp-heading')).toHaveCount(2)

  // Save a White Draft snapshot, then configure active Blue Revision comparing against it.
  await page.getByRole('tab', { name: /Revisions/ }).click()
  await page.getByRole('textbox', { name: copy.snapshotLabel }).fill('White Draft')
  await page.getByRole('combobox', { name: copy.snapshotRevisionColorLabel }).selectOption('white')
  await page.getByRole('button', { name: copy.saveSnapshot }).click()
  await expect(page.getByText(fill(copy.snapshotSaved, { label: 'White Draft' }))).toBeVisible()

  await page.getByRole('combobox', { name: copy.revisionColorLabel, exact: true }).selectOption('blue')
  await page.getByLabel(copy.revisionDateLabel).fill('2026-12-11')
  await page.getByRole('combobox', { name: copy.revisionBaselineLabel }).selectOption({ label: 'White Draft' })
  await expect(page.getByTestId('revision-pages-summary')).toContainText(copy.revisionNoChangedPages)
  await axe(page, 'W2 revisions tab with controls')

  // Revised-pages-only PDF button is disabled while there are 0 changed pages.
  await page.getByRole('button', { name: copy.scriptSettings }).click()
  const revisedPdfBtn = page.getByRole('button', { name: copy.exportRevisedPagesPdf })
  await expect(revisedPdfBtn).toBeDisabled()
  await page.keyboard.press('Escape')

  // Edit page 2 in Write tab -> live change bar '*' and Blue Revision badge appear immediately!
  await page.getByRole('tab', { name: copy.scriptEditorTab }).click()
  const editedDraft = draft1.replace(
    'A lonely truck rolls past the mailbox.',
    'A blue pickup truck skids past the mailbox.',
  )
  await editor.fill(editedDraft)
  await editor.blur()

  await expect(page.getByTestId('editor-revision-pill')).toContainText('Blue Revision')
  await expect(page.getByTestId('preview-revision-badge')).toContainText('1 changed page')
  await expect(page.locator('.screenplay-preview .sp-change-bar')).toHaveCount(1)
  await axe(page, 'W2 write tab with live change bars')

  // Export revised pages only (PDF) is now enabled and writes a valid PDF file!
  await page.getByRole('button', { name: copy.scriptSettings }).click()
  await expect(revisedPdfBtn).toBeEnabled()
  await revisedPdfBtn.click()
  await page.keyboard.press('Escape')
  await expect
    .poll(async () => {
      return page.evaluate(async () => {
        const root = await navigator.storage.getDirectory()
        const names: string[] = []
        for await (const [name, handle] of (
          root as unknown as { entries(): AsyncIterable<[string, FileSystemFileHandle]> }
        ).entries()) {
          if (name.endsWith('.pdf')) {
            const bytes = new Uint8Array(await (await handle.getFile()).arrayBuffer())
            if (bytes.length > 100 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
              names.push(name)
            }
          }
        }
        return names.length
      })
    })
    .toBeGreaterThan(0)

  // Tag two phrases in Scene 1 on Breakdown, and schedule Scene 1 onto Day 1 on Stripboard.
  await openSection(page, 'Breakdown')
  const sceneText = page.locator('.script-text')
  await expect(sceneText).toContainText('brass lantern')

  await selectQuote(page, 'brass lantern')
  await page.getByRole('button', { name: copy.tagAs }).click()
  await page.getByRole('menuitem', { name: 'Props' }).click()
  await expect(page.locator('.tag-mark')).toContainText('brass lantern')

  await selectQuote(page, 'red tractor')
  await page.getByRole('button', { name: copy.tagAs }).click()
  await page.getByRole('menuitem', { name: 'Vehicles' }).click()
  await expect(page.locator('.tag-mark')).toHaveCount(2)

  // Schedule Scene 1 onto Day 1 on Stripboard.
  await openSection(page, 'Stripboard')
  await page.getByRole('button', { name: copy.addDayBreak }).click()
  const dayOne = page.getByRole('button', { name: 'Move strip, Day 1', exact: true })
  await expect(dayOne).toBeVisible()
  const sceneOne = page.getByRole('button', { name: 'Move strip, scene 1', exact: true })
  await sceneOne.focus()
  await page.keyboard.press('Space')
  await expect(sceneOne).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('li', { has: dayOne })).toHaveAttribute('data-over', 'true')
  await page.keyboard.press('Space')
  await expect(page.getByRole('heading', { name: 'Boneyard (1)' })).toBeVisible()

  // Return to Script and import a newer Fountain revision draft via Script settings!
  await openSection(page, 'Script')
  await page.getByRole('button', { name: copy.scriptSettings }).click()
  await page.getByRole('button', { name: copy.importReplaceScript }).click()

  const draftV2 = [
    'Title: Harvest Revisions',
    '',
    'INT. BARN - DUSK #1#',
    '',
    'Mae checks the brass lantern and green pickup.',
    '',
    'INT. KITCHEN - NIGHT #3#',
    '',
    'Steam rises from the stove.',
    '',
  ].join('\n')

  await page.locator('input[accept*=".fountain"]').setInputFiles(scriptFile('pink-rev.fountain', draftV2))

  // Import Check Report shows Merge Preview summary + both Merge and Replace options.
  await expect(page.getByTestId('merge-summary-scenes')).toContainText('1 matched scenes · 1 added · 1 omitted')
  await expect(page.getByTestId('merge-summary-tags')).toContainText('1 preserved tags · 1 marked lost')
  await expect(page.getByRole('button', { name: copy.mergeScriptRevision })).toBeVisible()
  await expect(page.getByRole('button', { name: copy.replaceScriptAction })).toBeVisible()
  await axe(page, 'W2 import merge preview report')

  // Merge non-destructively!
  await page.getByRole('button', { name: copy.mergeScriptRevision }).click()
  await expect(page.getByRole('status')).toContainText(copy.scriptMerged)

  // Pre-merge snapshot auto-saved (now 2 snapshots) and active change bars visible in preview!
  await expect(page.getByRole('tab', { name: `${copy.snapshotsTab} (2)` })).toBeVisible()
  await expect(page.locator('.sp-change-bar').first()).toBeVisible()

  // Breakdown shows Scene 1 updated with preserved tag + 1 lost tag, Scene 2 OMITTED, Scene 3 added!
  await openSection(page, 'Breakdown')
  await expect(page.getByRole('heading', { name: 'Breakdown', level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: 'INT. BARN - DUSK', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: copy.omitted, exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'INT. KITCHEN - NIGHT', exact: true })).toBeVisible()
  await expect(page.getByText(copy.tagNotFound)).toBeVisible()

  // Stripboard preserved Scene 1 on Day 1 and placed new Scene 3 in Boneyard!
  await openSection(page, 'Stripboard')
  await expect(page.getByRole('list', { name: 'Stripboard' })).toContainText('INT. BARN - DUSK')
  await expect(page.getByRole('heading', { name: 'Boneyard (1)' })).toBeVisible()

  // Ctrl+Z undoes the ENTIRE merge cleanly in one step!
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('list', { name: 'Stripboard' })).toContainText('INT. BARN - DAY')
  await openSection(page, 'Script')
  await expect(page.getByRole('tab', { name: `${copy.snapshotsTab} (1)` })).toBeVisible()

  // Responsive 360px check (zero horizontal scroll & accessible).
  await page.setViewportSize({ width: 360, height: 800 })
  await expect(page.getByTestId('editor-revision-pill')).toBeVisible()
  expect(await fits(page)).toBe(true)
  await page.getByRole('tab', { name: /Revisions/ }).click()
  expect(await fits(page)).toBe(true)
  await axe(page, 'W2 mobile 360px revisions tab')

  // Replace script option also works cleanly on a project that already has a script.
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.getByRole('button', { name: copy.scriptSettings }).click()
  await page.getByRole('button', { name: copy.importReplaceScript }).click()
  await page
    .locator('input[accept*=".fountain"]')
    .setInputFiles(scriptFile('brand-new.fountain', 'EXT. HARBOR - DAWN\n\nA ferry sounds its horn.\n'))
  await page.getByRole('button', { name: copy.replaceScriptAction }).click()
  await expect(page.getByRole('heading', { name: 'Breakdown', level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: 'EXT. HARBOR - DAWN', exact: true })).toBeVisible()
})

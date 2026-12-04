import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy, fill } from '../../src/ui/copy'

const themes = [
  { width: 1280, scheme: 'dark' as const },
  { width: 1280, scheme: 'light' as const },
  { width: 360, scheme: 'dark' as const },
  { width: 360, scheme: 'light' as const },
]

const partial = `INT. BARN - DAY

GET. OUT.
She runs.

MAYA (V.O.)
Hello.

BO (O.S.)
Here.

NIA (CONT'D)
Again.

INT.

EXT. ROAD - DAY

A car passes.
`

const clean = `INT. KITCHEN - NIGHT

The kettle clicks off.

MAYA
Found it.

EXT. ROAD - DAY

A car passes.
`

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad, label).toEqual([])
}

async function fits(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)
}

async function shoot(page: Page, name: string) {
  await page.screenshot({ path: `docs/screenshots/${name}.png`, fullPage: true })
}

function scriptFile(name: string, text: string) {
  return { name, mimeType: 'text/plain', buffer: Buffer.from(text) }
}

test('import empty state is the drop zone', async ({ page }) => {
  for (const item of themes) {
    await page.setViewportSize({ width: item.width, height: 800 })
    await page.emulateMedia({ colorScheme: item.scheme })
    await page.goto('/#/script')
    const zone = page.getByTestId('drop-zone')
    await expect(zone).toContainText(copy.importDrop)
    await zone.dispatchEvent('dragenter')
    await expect(zone).toHaveAttribute('data-drag', 'over')
    await zone.dispatchEvent('dragleave')
    await expect(zone).toHaveAttribute('data-drag', 'off')
    await expect(page.locator('html')).toHaveAttribute('data-theme', item.scheme)
    expect(await fits(page)).toBe(true)
    await axe(page, `import empty ${item.scheme} ${item.width}`)
    await shoot(page, `import-empty-${item.scheme}-${item.width}`)
  }
})

test('reading stays quiet for a second and then shows progress', async ({ page }) => {
  await page.clock.install()
  for (const item of themes) {
    await page.setViewportSize({ width: item.width, height: 800 })
    await page.emulateMedia({ colorScheme: item.scheme })
    await page.goto('/?import=slow#/script')
    await page.locator('input[accept*=".fountain"]').setInputFiles(scriptFile('slow.fountain', clean))
    await expect(page.getByText(copy.importReading)).toHaveCount(0)
    await page.clock.fastForward(1000)
    await expect(page.getByText(copy.importReading, { exact: true })).toBeVisible()
    await page.clock.fastForward(9000)
    await expect(page.getByText(fill(copy.importProgress, { n: '10' }))).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-theme', item.scheme)
    expect(await fits(page)).toBe(true)
    await axe(page, `import loading ${item.scheme} ${item.width}`)
    await shoot(page, `import-loading-${item.scheme}-${item.width}`)
  }
})

test('the report lists cues beside the source and opens from the keyboard', async ({ page }) => {
  for (const item of themes) {
    await page.setViewportSize({ width: item.width, height: 800 })
    await page.emulateMedia({ colorScheme: item.scheme })
    await page.goto('/#/script')
    await page.locator('input[accept*=".fountain"]').setInputFiles(scriptFile('cues.fountain', partial))
    const report = page.getByRole('heading', { name: copy.importReportHeading })
    await expect(report).toBeFocused()
    await expect(page.getByRole('link', { name: 'GET. OUT.' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'MAYA (V.O.)' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'BO (O.S.)' })).toBeVisible()
    await expect(page.getByRole('link', { name: "NIA (CONT'D)" })).toBeVisible()
    await expect(page.getByRole('link', { name: 'INT.' })).toBeVisible()
    await expect(page.locator('.import-columns')).toBeVisible()
    await expect(page.getByText(fill(copy.imported, { scenes: '2', pages: '0' }))).toBeVisible()
    expect(await fits(page)).toBe(true)
    await axe(page, `import partial ${item.scheme} ${item.width}`)
    await shoot(page, `import-report-partial-${item.scheme}-${item.width}`)
  }

  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'GET. OUT.' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('.line-mark')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: copy.openBreakdown })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Breakdown' })).toBeFocused()
  await expect(page.getByRole('listitem').filter({ hasText: 'INT. BARN - DAY' })).toBeVisible()
  await expect(page.getByText(copy.importReportHeading)).toHaveCount(0)
})

test('a clean script reports no problems', async ({ page }) => {
  for (const item of themes) {
    await page.setViewportSize({ width: item.width, height: 800 })
    await page.emulateMedia({ colorScheme: item.scheme })
    await page.goto('/#/script')
    await page.locator('input[accept*=".fountain"]').setInputFiles(scriptFile('clean.fountain', clean))
    await expect(page.getByText(copy.noProblems)).toBeVisible()
    await expect(page.getByRole('button', { name: copy.openBreakdown })).toBeVisible()
    await expect(page.getByText(fill(copy.imported, { scenes: '2', pages: '0' }))).toBeVisible()
    expect(await fits(page)).toBe(true)
    await axe(page, `import success ${item.scheme} ${item.width}`)
    await shoot(page, `import-report-success-${item.scheme}-${item.width}`)
  }
})

test('an unreadable file shows the spec message and creates nothing', async ({ page }) => {
  for (const item of themes) {
    await page.setViewportSize({ width: item.width, height: 800 })
    await page.emulateMedia({ colorScheme: item.scheme })
    await page.goto('/#/script')
    await page.locator('input[accept*=".fountain"]').setInputFiles({
      name: 'bad.fdx',
      mimeType: 'text/xml',
      buffer: Buffer.from('<FinalDraft><Content>'),
    })
    await expect(page.locator('.error')).toHaveText(copy.fdxUnreadable)
    await expect(page.getByRole('button', { name: copy.openBreakdown })).toHaveCount(0)
    await expect(page.locator('.project-title')).toHaveCount(0)
    expect(await fits(page)).toBe(true)
    await axe(page, `import error ${item.scheme} ${item.width}`)
    await shoot(page, `import-error-${item.scheme}-${item.width}`)
  }

  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles('tests/fixtures/pdf/scanned.pdf')
  await expect(page.locator('.error')).toHaveText(copy.pdfNoText)
  await page.goto('/#/home')
  await expect(page.getByText(copy.homeEmpty)).toBeVisible()
})

test('home import opens the file picker', async ({ page }) => {
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: copy.importScript }).click()
  const dialog = await chooser
  await dialog.setFiles(scriptFile('clean.fountain', clean))
  await expect(page.getByRole('heading', { name: copy.importReportHeading })).toBeFocused()
  await expect(page.getByText(copy.noProblems)).toBeVisible()
})

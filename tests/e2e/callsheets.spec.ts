import { createNewProject, openSection } from './helpers/nav'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy, fill } from '../../src/ui/copy'

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad).toEqual([])
}

const script = ['INT. BARN - DAY', '', 'MAE', 'She waits.', ''].join('\n')

test('call sheets need a shoot day', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/call-sheets')
  await expect(page.getByText(copy.callSheetsEmpty, { exact: true })).toBeVisible()
  await expect(page.getByRole('combobox', { name: copy.shootDay, exact: true })).toHaveCount(0)
  await axe(page)
})

test('a new day with no scenes says so', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await createNewProject(page)
  await openSection(page, 'Call sheets')
  await expect(page.getByText(copy.callSheetsEmpty, { exact: true })).toBeVisible()
  await openSection(page, 'Stripboard')
  await page.getByRole('button', { name: copy.addDayBreak }).click()
  await openSection(page, 'Call sheets')
  await page.getByRole('combobox', { name: copy.shootDay, exact: true }).selectOption({ label: 'Day 1' })
  await page.getByRole('tab', { name: new RegExp(`^${copy.callSheetTabDayDetails}`) }).click()
  await expect(page.locator('.call-sheet-editor').getByText(copy.noScenesDay)).toBeVisible()
  await page.getByRole('tab', { name: new RegExp(`^${copy.callSheetTabNotesLinks}`) }).click()
  await expect(page.getByRole('heading', { name: copy.productionNotes })).toBeVisible()
  await expect(page.getByRole('heading', { name: copy.bulletinBoard })).toBeVisible()
  await axe(page)
})

test('the builder fills the day and keeps call times, notes, and links', async ({ page, context }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  let releaseForecast = () => {}
  const gate = new Promise<void>((resolve) => {
    releaseForecast = resolve
  })
  let mode: 'ok' | 'fail' | 'outside' = 'ok'
  let points = 0
  let hits = 0
  await page.route(/api\.weather\.gov/, async (route) => {
    hits += 1
    const url = route.request().url()
    if (mode === 'fail') {
      await route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
      return
    }
    if (mode === 'outside') {
      await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' })
      return
    }
    if (url.includes('/points/')) {
      points += 1
      if (points === 1) await gate
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          properties: { forecast: 'https://api.weather.gov/gridpoints/TOP/31,80/forecast' },
        }),
      })
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        properties: {
          periods: [
            {
              startTime: '2026-06-01T06:00:00-05:00',
              isDaytime: true,
              temperature: 75,
              temperatureUnit: 'F',
              shortForecast: 'Sunny',
            },
            {
              startTime: '2026-06-01T18:00:00-05:00',
              isDaytime: false,
              temperature: 55,
              temperatureUnit: 'F',
              shortForecast: 'Clear',
            },
          ],
        },
      }),
    })
  })
  await page.goto('/#/script')
  await page.locator('input[accept*=".fountain"]').setInputFiles({
    name: 'barn.fountain',
    mimeType: 'text/plain',
    buffer: Buffer.from(script),
  })
  await page.getByRole('button', { name: copy.openBreakdown }).click()
  await openSection(page, 'Stripboard')

  const sceneOne = page.getByRole('button', { name: 'Move strip, scene 1', exact: true })
  await sceneOne.focus()
  await page.keyboard.press('d')
  const day = page.getByRole('button', { name: 'Move strip, Day 1', exact: true })
  await expect(day).toBeVisible()
  await sceneOne.focus()
  await page.keyboard.press('Space')
  await expect(sceneOne).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('li', { has: day })).toHaveAttribute('data-over', 'true')
  await page.keyboard.press('Space')
  await expect(page.getByText(fill(copy.sceneMoved, { scene: '1', day: '1', position: '1' }))).toBeVisible()

  await page.locator('[data-paper="int-day"]').getByRole('button', { name: copy.editStrip }).click()
  await page.getByRole('textbox', { name: copy.locationName }).fill('North road')
  await page.getByRole('button', { name: copy.addLocation }).click()
  await expect(page.locator('.scene-panel').locator('option:checked')).toHaveText('North road')
  await page.getByRole('checkbox', { name: 'MAE', exact: true }).check()
  await expect(page.getByRole('checkbox', { name: 'MAE', exact: true })).toBeChecked()

  await openSection(page, 'Contacts')
  const form = page.getByRole('form', { name: copy.addContact })
  await form.getByLabel(copy.contactName).fill('Ada Lane')
  await form.getByRole('button', { name: copy.addContact }).click()
  await expect(page.getByRole('article', { name: 'Ada Lane' })).toBeVisible()
  const projectDeps = page.getByRole('region', { name: copy.projectDepartments })
  await projectDeps.getByLabel(copy.departmentName).fill('Camera')
  await projectDeps.getByRole('button', { name: copy.addDepartment }).click()
  await expect(projectDeps.getByText('Camera')).toBeVisible()
  const assigned = page.getByRole('article', { name: 'Ada Lane' })
  await assigned.getByRole('combobox', { name: copy.department, exact: true }).selectOption({ label: 'Camera' })
  await assigned.getByRole('combobox', { name: copy.role, exact: true }).fill('1st AC')
  await assigned.getByRole('button', { name: copy.addToProject }).click()
  await expect(assigned.getByRole('listitem')).toHaveText('Camera 1st AC')

  await openSection(page, 'Call sheets')
  await page.getByRole('combobox', { name: copy.shootDay, exact: true }).selectOption({ label: 'Day 1' })
  await page.getByRole('tab', { name: new RegExp(`^${copy.callSheetTabDayDetails}`) }).click()
  await expect(page.getByRole('heading', { name: 'INT. BARN - DAY' })).toBeVisible()
  await expect(page.locator('.call-sheet-editor').getByText('1 MAE')).toBeVisible()
  await expect(page.getByRole('article', { name: 'North road' })).toBeVisible()

  await page.getByRole('tab', { name: new RegExp(`^${copy.callSheetTabCallTimes}`) }).click()
  const ada = page.getByRole('article', { name: 'Ada Lane' })
  await expect(ada.getByText('Camera 1st AC')).toBeVisible()
  await expect(ada.getByText(copy.noCallTime)).toBeVisible()

  await page.getByRole('textbox', { name: copy.generalCall }).fill('07:00')
  await page.getByRole('button', { name: copy.setAllCallTimes }).click()
  const time = ada.getByRole('textbox', { name: copy.callTime })
  await expect(time).toHaveValue('07:00')
  await expect(ada.getByText(copy.noCallTime)).toHaveCount(0)
  await time.fill('08:00')
  await expect(ada.getByText(copy.noCallTime)).toHaveCount(0)
  await time.blur()
  await expect(time).toHaveValue('08:00')
  await time.fill('')
  await expect(ada.getByText(copy.noCallTime)).toBeVisible()
  await time.blur()
  await expect(ada.getByText(copy.noCallTime)).toBeVisible()

  await page.getByRole('tab', { name: new RegExp(`^${copy.callSheetTabNotesLinks}`) }).click()
  await page.getByRole('textbox', { name: copy.note, exact: true }).fill('Bring the barn key')
  await page.getByRole('button', { name: copy.addNote }).click()
  await expect(page.getByRole('region', { name: copy.productionNotes }).getByText('Bring the barn key')).toBeVisible()
  await page.getByRole('combobox', { name: copy.department, exact: true }).selectOption({ label: 'Camera' })
  await page.getByRole('textbox', { name: copy.note, exact: true }).fill('Extra batteries')
  await page.getByRole('button', { name: copy.addNote }).click()
  await expect(page.getByRole('region', { name: copy.departmentNotes }).getByText('Extra batteries')).toBeVisible()
  await expect(page.getByRole('region', { name: copy.departmentNotes }).getByText('Camera')).toBeVisible()

  await page.getByRole('textbox', { name: copy.linkLabel }).fill('Gate map')
  await page.getByRole('textbox', { name: copy.linkUrl }).fill('https://example.com/gate')
  await page.getByRole('button', { name: copy.addLink }).click()
  const link = page.getByRole('link', { name: 'Gate map' })
  await expect(link).toHaveAttribute('href', 'https://example.com/gate')
  await expect(link).toHaveAttribute('rel', 'noreferrer')
  await page.getByRole('textbox', { name: copy.linkLabel }).fill('Bad')
  await page.getByRole('textbox', { name: copy.linkUrl }).fill('javascript:alert(1)')
  await page.getByRole('button', { name: copy.addLink }).click()
  await expect(page.getByRole('link', { name: 'Bad' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: copy.bulletinBoard }).getByText('Bad', { exact: true })).toBeVisible()

  await page.getByRole('tab', { name: new RegExp(`^${copy.callSheetTabWeather}`) }).click()
  const forecast = page.getByRole('button', { name: copy.getForecast })
  await expect(forecast).toBeDisabled()
  expect(hits).toBe(0)
  await openSection(page, 'Locations')
  const place = page.getByRole('article', { name: 'North road' })
  await place.getByLabel(copy.latitude, { exact: true }).fill('39.7')
  await place.getByLabel(copy.latitude, { exact: true }).blur()
  await place.getByLabel(copy.longitude, { exact: true }).fill('-86.1')
  await place.getByLabel(copy.longitude, { exact: true }).blur()
  await openSection(page, 'Call sheets')
  await page.getByRole('combobox', { name: copy.shootDay, exact: true }).selectOption({ label: 'Day 1' })
  await page.getByRole('tab', { name: new RegExp(`^${copy.callSheetTabWeather}`) }).click()
  await expect(forecast).toBeEnabled()
  expect(hits).toBe(0)
  await forecast.click()
  try {
    await expect(page.getByText(copy.gettingForecast)).toBeVisible()
  } finally {
    releaseForecast()
  }
  const summary = page.getByRole('textbox', { name: copy.weatherSummary, exact: true })
  await expect(summary).toHaveValue('Sunny')
  await expect(page.getByRole('textbox', { name: copy.weatherHigh, exact: true })).toHaveValue('75 F')
  await expect(page.getByRole('textbox', { name: copy.weatherLow, exact: true })).toHaveValue('55 F')
  await expect(page.getByText(copy.forecastFailed)).toHaveCount(0)
  await summary.fill('Hot')
  await summary.blur()
  await expect(summary).toHaveValue('Hot')

  mode = 'fail'
  await forecast.click()
  await expect(page.getByText(copy.forecastFailed)).toBeVisible()
  await expect(summary).toHaveValue('Hot')
  mode = 'outside'
  await forecast.click()
  await expect(page.getByText(copy.forecastFailed)).toHaveCount(0)
  await expect(summary).toHaveValue('Hot')
  await context.setOffline(true)
  await expect(forecast).toBeDisabled()
  await expect(page.getByText(copy.forecastFailed)).toHaveCount(0)
  await axe(page)
})

test('preview tabs and the call sheet PDF save', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.addInitScript(() => {
    const target = window as Window & {
      showSaveFilePicker?: () => Promise<FileSystemFileHandle>
    }
    target.showSaveFilePicker = async () => {
      const root = await navigator.storage.getDirectory()
      return root.getFileHandle('call-sheet.pdf', { create: true })
    }
  })
  await page.goto('/')
  await createNewProject(page)
  await openSection(page, 'Stripboard')
  await page.getByRole('button', { name: copy.addDayBreak }).click()
  await openSection(page, 'Call sheets')
  await page.getByRole('combobox', { name: copy.shootDay, exact: true }).selectOption({ label: 'Day 1' })
  const preview = page.locator('[data-call-sheet-preview]')
  await expect(page.getByRole('tab', { name: copy.previewDesktop, exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(preview).toContainText('Day 1 of 1')
  await expect(page.getByRole('checkbox', { name: copy.forCast, exact: true })).toBeChecked()
  await expect(page.getByRole('button', { name: copy.exportPdfEachPerson })).toBeDisabled()
  await page.getByRole('tab', { name: copy.previewPhone, exact: true }).click()
  await expect(preview).toHaveAttribute('data-call-sheet-preview', 'phone')
  await page.getByRole('tab', { name: copy.previewPrint, exact: true }).click()
  await expect(preview).toHaveAttribute('data-call-sheet-preview', 'print')
  await page.getByRole('textbox', { name: copy.generalCall, exact: true }).fill('07:00')
  await page.getByRole('textbox', { name: copy.generalCall, exact: true }).blur()
  await expect(preview).toContainText('07:00')
  await page.getByRole('button', { name: copy.exportCallSheetPdf }).click()
  await expect.poll(async () => {
    return page.evaluate(async () => {
      try {
        const root = await navigator.storage.getDirectory()
        const handle = await root.getFileHandle('call-sheet.pdf')
        const bytes = new Uint8Array(await (await handle.getFile()).arrayBuffer())
        return bytes.length > 100 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46
      } catch {
        return false
      }
    })
  }).toBe(true)
  await axe(page)
})

test('the phone call sheet is one HTML file with no requests', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.addInitScript(() => {
    const target = window as Window & {
      showSaveFilePicker?: (options?: { suggestedName?: string }) => Promise<FileSystemFileHandle>
    }
    target.showSaveFilePicker = async (options) => {
      const root = await navigator.storage.getDirectory()
      const name = options?.suggestedName ?? 'call-sheet.html'
      return root.getFileHandle(name, { create: true })
    }
  })
  await page.goto('/')
  await createNewProject(page)
  await openSection(page, 'Stripboard')
  await page.getByRole('button', { name: copy.addDayBreak }).click()
  await openSection(page, 'Call sheets')
  await page.getByRole('combobox', { name: copy.shootDay, exact: true }).selectOption({ label: 'Day 1' })
  const save = page.getByRole('button', { name: copy.exportPhoneCallSheet, exact: true })
  await expect(save).toBeEnabled()
  await save.click()
  let html = ''
  await expect.poll(async () => {
    html = await page.evaluate(async () => {
      try {
        const root = await navigator.storage.getDirectory()
        const handle = await root.getFileHandle('Day01_CallSheet.html')
        return await (await handle.getFile()).text()
      } catch {
        return ''
      }
    })
    return html.includes('Day 1 of 1') && !html.toLowerCase().includes('<script') && html.length < 300 * 1024
  }).toBe(true)
  const phone = await page.context().newPage()
  const hits: string[] = []
  phone.on('request', (request) => {
    const url = request.url()
    if (url.startsWith('http://') || url.startsWith('https://')) hits.push(url)
  })
  await phone.setContent(html, { waitUntil: 'load' })
  expect(hits).toEqual([])
  const metrics = await phone.evaluate(() => {
    const main = document.querySelector('main')
    if (!main) return null
    return {
      fontSize: Number.parseFloat(getComputedStyle(document.body).fontSize),
      maxWidth: getComputedStyle(main).maxWidth,
    }
  })
  expect(metrics?.fontSize).toBeGreaterThanOrEqual(16)
  expect(metrics?.maxWidth).toBe('360px')
  await axe(phone)
  await phone.close()
})

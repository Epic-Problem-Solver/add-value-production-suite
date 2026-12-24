import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'

async function enableCoarsePointer(page: Page) {
  const client = await page.context().newCDPSession(page)
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
  await page.evaluate(() => window.dispatchEvent(new Event('resize')))
}

async function tokenHeight(page: Page, token: string) {
  return page.evaluate((name) => {
    const probe = document.createElement('div')
    probe.style.minHeight = `var(${name})`
    document.body.appendChild(probe)
    const height = probe.getBoundingClientRect().height
    probe.remove()
    return height
  }, token)
}

const phases = ['Write', 'Visualize', 'Breakdown', 'Plan', 'Shoot', 'Project']

test('keyboard reaches every nav phase and active section link', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/script')
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  const seen: string[] = []
  for (let i = 0; i < phases.length + 14; i += 1) {
    await page.keyboard.press('Tab')
    const label = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '')
    if (phases.includes(label) || label === 'Ideas' || label === 'Script') seen.push(label)
  }
  expect(seen.slice(0, phases.length + 2)).toEqual([
    'Write',
    'Ideas',
    'Script',
    'Visualize',
    'Breakdown',
    'Plan',
    'Shoot',
    'Project',
  ])
})

test('system theme follows colorScheme and pinned themes stay put', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/#/settings')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')

  await page.getByRole('radio', { name: 'Light' }).check()
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')

  await page.getByRole('radio', { name: 'Dark' }).check()
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')

  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked()
})

test('resizing switches density and nav live', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/settings')
  const line = page.getByTestId('layout-line')
  await expect(line).toHaveText(copy.densityCompact)
  await expect(page.locator('html')).toHaveAttribute('data-nav', 'side')

  await page.setViewportSize({ width: 360, height: 800 })
  await expect(line).toHaveText(copy.densityRoomy)
  await expect(page.locator('html')).toHaveAttribute('data-nav', 'bottom')
  const navBox = await page.getByRole('navigation').boundingBox()
  const mainBox = await page.getByRole('main').boundingBox()
  expect(navBox && mainBox && navBox.y).toBeGreaterThan(mainBox?.y ?? 0)
  const wide = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)
  expect(wide).toBe(true)

  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(line).toHaveText(copy.densityCompact)
  await expect(page.locator('html')).toHaveAttribute('data-nav', 'side')
})

test('a coarse pointer at 1280 is roomy', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/settings')
  await enableCoarsePointer(page)
  await expect(page.getByTestId('layout-line')).toHaveText(copy.densityRoomy)
  expect(Math.round(await tokenHeight(page, '--density-target'))).toBe(44)
  expect(Math.round(await tokenHeight(page, '--density-strip'))).toBe(44)
})

test('a touch laptop stays compact with 44 px strips', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/settings')
  await page.evaluate(() => {
    document.documentElement.dataset.fixture = 'touch-laptop'
    window.dispatchEvent(new Event('resize'))
  })
  await expect(page.getByTestId('layout-line')).toHaveText(copy.densityCompactTouch)
  expect(Math.round(await tokenHeight(page, '--density-row'))).toBe(32)
  expect(Math.round(await tokenHeight(page, '--density-strip'))).toBe(44)
  expect(Math.round(await tokenHeight(page, '--density-target'))).toBe(44)
})

test('axe is clean on the shell in both themes and densities', async ({ page }) => {
  const cases = [
    { width: 1280, scheme: 'dark' as const },
    { width: 1280, scheme: 'light' as const },
    { width: 360, scheme: 'dark' as const },
    { width: 360, scheme: 'light' as const },
  ]
  for (const item of cases) {
    await page.setViewportSize({ width: item.width, height: 800 })
    await page.emulateMedia({ colorScheme: item.scheme })
    await page.goto('/#/settings')
    await expect(page.locator('html')).toHaveAttribute('data-theme', item.scheme)
    // Wait for theme color/background CSS transitions to finish before axe samples computed styles.
    await page.evaluate(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      await Promise.allSettled(
        document
          .getAnimations()
          .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
          .map((animation) => animation.finished),
      )
    })
    const results = await new AxeBuilder({ page }).analyze()
    const bad = results.violations.filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    expect(bad, `${item.scheme} ${item.width}`).toEqual([])
  }
})

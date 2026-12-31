import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'
import { createNewProject, switchScriptView } from './helpers/nav'

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad, label).toEqual([])
}

test('Stage UX2: full-project search with section locations, desktop phase rail, and decluttered script inspector', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')

  await createNewProject(page)
  await expect(page.locator('html')).toHaveAttribute('data-posture', 'desktop')

  // Start writing script
  await page.getByRole('button', { name: copy.startWriting }).click()
  await switchScriptView(page, copy.layoutFountain)
  const editor = page.getByRole('textbox', { name: copy.fountainScript })
  await editor.fill('INT. OLD MILL BARN - NIGHT\n\nMARA\nWatch the lantern.\n')
  await editor.blur()

  // Switch to Visualize -> Location scout and add a location scout entry
  await page.locator('.nav-rail-btn', { hasText: 'Visualize' }).click()
  await page.getByRole('link', { name: 'Location scout' }).click()
  await expect(page.getByRole('heading', { name: 'Location scout', level: 1 })).toBeVisible()
  await page.getByRole('textbox', { name: copy.captureScoutNewLocation }).fill('Old Mill Barn')
  await page.getByRole('textbox', { name: copy.captureScoutParking }).fill('Gravel lot fits 2 grip trucks')
  await page.getByRole('textbox', { name: copy.captureScoutNotes }).fill('20A panel east wall')
  await page.getByRole('button', { name: copy.captureScoutSave }).click()
  await expect(page.getByText(copy.captureScoutSaved)).toBeVisible()

  // Switch to Visualize -> Pre-vis and add a pre-vis clip entry
  await page.getByRole('link', { name: 'Pre-vis' }).click()
  await expect(page.getByRole('heading', { name: 'Pre-vis', level: 1 })).toBeVisible()
  await page.getByRole('textbox', { name: copy.capturePrevisTitle }).fill('Barn lantern push test')
  await page.getByRole('button', { name: copy.capturePrevisSave }).click()
  await expect(page.getByText(copy.capturePrevisSaved)).toBeVisible()

  // Full-project search bar (Ctrl+K) finds results across sections with section location labels
  await page.keyboard.press('Control+k')
  const search = page.getByRole('combobox', { name: copy.projectSearchLabel })
  await expect(search).toBeFocused()
  await search.fill('Barn')

  const listbox = page.getByRole('listbox', { name: copy.projectSearchLabel })
  await expect(listbox).toBeVisible()
  await expect(listbox).toContainText('Write · Script')
  await expect(listbox).toContainText('Visualize · Pre-vis')
  await expect(listbox).toContainText('Plan · Locations')

  // Clicking the Locations hit jumps directly to Plan -> Locations
  await listbox.getByRole('option', { name: /Plan · Locations/ }).click()
  await expect(page.getByRole('heading', { name: 'Locations', level: 1 })).toBeVisible()
  await expect(page.locator('input[value="Old Mill Barn"]')).toBeVisible()
  await axe(page, 'UX2 desktop locations after global search')
})

test('Stage UX2: tablet posture keeps rail slim and supports on-set Sides reader', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1024 })
  await page.goto('/')
  await createNewProject(page)
  await expect(page.locator('html')).toHaveAttribute('data-posture', 'tablet')

  await page.getByRole('button', { name: copy.startWriting }).click()
  await switchScriptView(page, copy.layoutFountain)
  const editor = page.getByRole('textbox', { name: copy.fountainScript })
  await editor.fill('INT. BARN - NIGHT\n\nMARA\nWe haul the crates at dawn.\n')
  await editor.blur()

  // Open Shoot phase on tablet rail -> Sides
  await page.locator('.nav-rail-btn', { hasText: 'Shoot' }).click()
  await page.getByRole('link', { name: 'Sides' }).click()
  await expect(page.getByRole('heading', { name: 'Sides', level: 1 })).toBeVisible()

  await page.getByRole('checkbox', { name: /INT\. BARN - NIGHT/ }).check()
  const reader = page.getByRole('region', { name: copy.sidesModeReader })
  await expect(reader).toBeVisible()
  const dialogueLine = reader.getByRole('button', { name: 'We haul the crates at dawn.' })
  await dialogueLine.click()
  await expect(dialogueLine).toHaveAttribute('aria-pressed', 'true')
  await axe(page, 'UX2 tablet sides reader')
})

test('Stage UX2: phone posture uses off-screen drawers, bottom bar, and field capture with zero overflow', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await createNewProject(page)
  await expect(page.locator('html')).toHaveAttribute('data-posture', 'phone')

  // Bottom bar opens Ideas directly
  await page.locator('.phone-bottom-bar').getByRole('link', { name: 'Ideas' }).click()
  await expect(page.getByRole('heading', { name: 'Ideas', level: 1 })).toBeVisible()

  const titleInput = page.getByRole('textbox', { name: copy.captureIdeaTitle })
  const bodyInput = page.getByRole('textbox', { name: copy.captureIdeaText })
  await titleInput.fill('Rain on tin roof')
  await bodyInput.fill('Record ambient rain before Mara enters.')
  await bodyInput.blur()
  await page.locator('.idea-toolbar').getByRole('button', { name: /Docs/ }).click()
  await expect(page.locator('.capture-list')).toContainText('Rain on tin roof')
  await page.locator('.idea-sidebar-close-mobile').click()

  // Off-screen left Sections drawer opens, styles links as vertical rows, and navigates
  await page.locator('.phone-bottom-bar').getByRole('button', { name: copy.navSectionsLabel }).click()
  const leftDrawer = page.locator('.phone-drawer-left.open')
  await expect(leftDrawer).toBeVisible()
  const drawerLayout = await leftDrawer.evaluate((drawer) => {
    const itemsList = drawer.querySelector('.nav-phase-items')
    const links = [...drawer.querySelectorAll<HTMLAnchorElement>('.nav-phase-items a')]
    const first = links[0]
    const second = links[1]
    const firstRect = first?.getBoundingClientRect()
    const secondRect = second?.getBoundingClientRect()
    return {
      flexDirection: itemsList ? getComputedStyle(itemsList).flexDirection : '',
      textDecoration: first ? getComputedStyle(first).textDecorationLine : '',
      minHeight: firstRect ? Math.round(firstRect.height) : 0,
      stackedVertically: Boolean(firstRect && secondRect && secondRect.top >= firstRect.bottom - 1),
    }
  })
  expect(drawerLayout.flexDirection).toBe('column')
  expect(drawerLayout.textDecoration).toBe('none')
  expect(drawerLayout.minHeight).toBeGreaterThanOrEqual(40)
  expect(drawerLayout.stackedVertically).toBe(true)
  await axe(page, 'UX2 phone sections drawer')
  await leftDrawer.getByRole('link', { name: 'Locations' }).click()
  await expect(page.getByRole('heading', { name: 'Locations', level: 1 })).toBeVisible()

  // Off-screen right Details/Tools drawer opens with Sync buttons
  await page.locator('.phone-bottom-bar').getByRole('button', { name: copy.detailsDrawerToggle }).click()
  const rightDrawer = page.locator('.phone-drawer-right.open')
  await expect(rightDrawer).toBeVisible()
  await expect(rightDrawer.getByRole('button', { name: copy.syncSendFile })).toBeVisible()
  await rightDrawer.getByRole('button', { name: copy.close }).click()

  // Center-screen horizontal swipes open/close drawers without competing with OS edge nav
  const dispatchSwipe = async (startX: number, endX: number, y = 420) => {
    await page.evaluate(
      ({ sx, ex, py }) => {
        const target = document.querySelector('main') ?? document.querySelector('.app')
        if (!target) throw new Error('Missing swipe target')
        const startTouch = new Touch({ identifier: 1, target, clientX: sx, clientY: py })
        const endTouch = new Touch({ identifier: 1, target, clientX: ex, clientY: py })
        target.dispatchEvent(
          new TouchEvent('touchstart', {
            bubbles: true,
            cancelable: true,
            touches: [startTouch],
            targetTouches: [startTouch],
            changedTouches: [startTouch],
          }),
        )
        target.dispatchEvent(
          new TouchEvent('touchend', {
            bubbles: true,
            cancelable: true,
            touches: [],
            targetTouches: [],
            changedTouches: [endTouch],
          }),
        )
      },
      { sx: startX, ex: endX, py: y },
    )
  }

  // Edge swipe from left window-nav zone does NOT hijack OS navigation
  await dispatchSwipe(12, 160)
  await expect(leftDrawer).toHaveCount(0)

  // Center-screen swipe right opens left Sections drawer; swipe left closes it
  await dispatchSwipe(195, 310)
  await expect(leftDrawer).toBeVisible()
  await dispatchSwipe(240, 120)
  await expect(leftDrawer).toHaveCount(0)

  // Center-screen swipe left opens right Tools drawer; swipe right closes it
  await dispatchSwipe(195, 80)
  await expect(rightDrawer).toBeVisible()
  await dispatchSwipe(150, 270)
  await expect(rightDrawer).toHaveCount(0)

  const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)
  expect(noOverflow).toBe(true)
  await axe(page, 'UX2 phone posture')
})

test('Stage UX2: phone landscape keeps phone posture, compact single-row header, and zero overflow', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await page.goto('/')
  await createNewProject(page)
  await expect(page.locator('html')).toHaveAttribute('data-posture', 'phone')
  await expect(page.locator('html')).toHaveAttribute('data-nav', 'bottom')
  await expect(page.locator('html')).toHaveAttribute('data-orientation', 'landscape')

  const topbarBox = await page.locator('.topbar').boundingBox()
  expect(topbarBox && topbarBox.height).toBeLessThanOrEqual(68)

  await page.locator('.phone-bottom-bar').getByRole('button', { name: copy.navSectionsLabel }).click()
  const leftDrawer = page.locator('.phone-drawer-left.open')
  await expect(leftDrawer).toBeVisible()
  await leftDrawer.getByRole('link', { name: 'Ideas' }).click()
  await expect(page.getByRole('heading', { name: 'Ideas', level: 1 })).toBeVisible()

  for (const viewport of [
    { width: 844, height: 390 },
    { width: 667, height: 375 },
  ]) {
    await page.setViewportSize(viewport)
    await expect(page.locator('html')).toHaveAttribute('data-posture', 'phone')
    await expect(page.locator('html')).toHaveAttribute('data-orientation', 'landscape')
    const noOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    )
    expect(noOverflow, `${viewport.width}x${viewport.height}`).toBe(true)
  }

  await axe(page, 'UX2 phone landscape')
})

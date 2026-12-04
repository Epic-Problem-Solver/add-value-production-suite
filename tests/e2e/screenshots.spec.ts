import { expect, test } from '@playwright/test'
import { copy } from '../../src/ui/copy'

const shots = [
  { name: 'shell-dark-1280', width: 1280, scheme: 'dark' as const, layout: copy.densityCompact },
  { name: 'shell-light-1280', width: 1280, scheme: 'light' as const, layout: copy.densityCompact },
  { name: 'shell-dark-360', width: 360, scheme: 'dark' as const, layout: copy.densityRoomy },
  { name: 'shell-light-360', width: 360, scheme: 'light' as const, layout: copy.densityRoomy },
]

for (const shot of shots) {
  test(shot.name, async ({ page }) => {
    await page.setViewportSize({ width: shot.width, height: 800 })
    await page.emulateMedia({ colorScheme: shot.scheme })
    await page.goto('/#/settings')
    await expect(page.locator('html')).toHaveAttribute('data-theme', shot.scheme)
    await expect(page.getByTestId('layout-line')).toHaveText(shot.layout)
    await page.screenshot({ path: `docs/screenshots/${shot.name}.png`, fullPage: true })
  })
}

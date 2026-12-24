import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { copy } from '../../src/ui/copy'
import { createNewProject } from './helpers/nav'
// @ts-expect-error Node relay is plain ESM .mjs
import { createSyncRelayServer } from '../../sync-relay/node/server.mjs'

test('two browser devices sync edits live over an E2EE room and pass axe accessibility', async ({
  browser,
}) => {
  const relay = createSyncRelayServer({ host: '127.0.0.1', port: 0 })
  const { wsUrl } = await relay.listen()

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const guestContext = await browser.newContext({ viewport: { width: 1280, height: 800 } })

  try {
    const hostPage = await hostContext.newPage()
    const guestPage = await guestContext.newPage()

    // 1. Host creates a project and navigates to Settings -> Live Sync
    await hostPage.goto('/')
    await createNewProject(hostPage)
    await hostPage.goto('/#/settings')
    const syncSection = hostPage.getByRole('region', { name: copy.liveSyncHeading })
    await expect(syncSection).toBeVisible()

    // Accessibility check on Live Sync panel before connecting
    const axe = await new AxeBuilder({ page: hostPage }).include('.live-sync-panel').analyze()
    expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([])

    await syncSection.getByLabel(copy.liveSyncDeviceNameLabel).fill('Director Laptop')
    await syncSection.getByLabel(copy.liveSyncRelayUrlLabel).fill(wsUrl)
    await syncSection.getByRole('button', { name: copy.liveSyncStart }).click()

    const inviteInput = syncSection.getByLabel(copy.liveSyncInviteLabel)
    await expect(inviteInput).toBeVisible()
    const inviteUrl = await inviteInput.inputValue()
    expect(inviteUrl).toContain('#sync=')

    await expect(hostPage.locator('.sync-pill')).toContainText('Live')

    // 2. Guest joins via the encrypted invite URL
    await guestPage.goto(inviteUrl)
    await expect(guestPage.locator('.sync-pill')).toContainText('Live · 2 online', {
      timeout: 10_000,
    })
    await expect(hostPage.locator('.sync-pill')).toContainText('Live · 2 online', {
      timeout: 10_000,
    })

    // 3. Host adds a shoot location -> Guest receives it live in real time
    await hostPage.goto('/#/locations')
    await guestPage.goto('/#/locations')

    await hostPage.getByLabel(copy.locationName).fill('Silver Diner')
    await hostPage.getByRole('button', { name: copy.addLocation }).click()

    await expect(guestPage.getByRole('article', { name: 'Silver Diner' })).toBeVisible({
      timeout: 10_000,
    })

    // 4. Live in-app presence chip & E2EE team comment thread sync live between Host & Guest
    await expect(guestPage.locator('.sync-presence-chip')).toContainText('Director Laptop', {
      timeout: 10_000,
    })

    await hostPage.getByRole('button', { name: new RegExp(copy.teamCommentsToggle) }).click()
    const hostComments = hostPage.getByRole('complementary', { name: copy.teamCommentsHeading })
    await expect(hostComments).toBeVisible()
    await hostComments.getByPlaceholder(copy.teamCommentsPlaceholder).fill('Scout parking on north side')
    await hostComments.getByRole('button', { name: copy.teamCommentsPost }).click()

    await guestPage.getByRole('button', { name: new RegExp(copy.teamCommentsToggle) }).click()
    const guestComments = guestPage.getByRole('complementary', { name: copy.teamCommentsHeading })
    await expect(guestComments).toContainText('Scout parking on north side', { timeout: 10_000 })

    // 5. Disconnect cleanly on host
    await hostPage.goto('/#/settings')
    await hostPage.getByRole('button', { name: copy.liveSyncDisconnect }).click()
    await expect(hostPage.getByRole('button', { name: copy.liveSyncStart })).toBeVisible()
  } finally {
    await hostContext.close()
    await guestContext.close()
    await relay.close()
  }
})

test('two devices sync Home Studio Workspace (Gear Locker & Studio Identity) live over E2EE', async ({
  browser,
}) => {
  const relay = createSyncRelayServer({ host: '127.0.0.1', port: 0 })
  const { wsUrl } = await relay.listen()

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const guestContext = await browser.newContext({ viewport: { width: 1280, height: 800 } })

  try {
    const hostPage = await hostContext.newPage()
    const guestPage = await guestContext.newPage()

    // 1. Host opens Studio Identity and starts Studio Sync
    await hostPage.goto('/')
    await hostPage.getByRole('button', { name: 'Studio Identity' }).click()
    const studioSyncPanel = hostPage.getByRole('region', { name: copy.studioSyncHeading })
    await expect(studioSyncPanel).toBeVisible()

    await studioSyncPanel.getByLabel(copy.liveSyncRelayUrlLabel).fill(wsUrl)
    await studioSyncPanel.getByRole('button', { name: copy.studioSyncStart }).click()

    const inviteInput = studioSyncPanel.getByLabel(copy.studioSyncInviteLabel)
    await expect(inviteInput).toBeVisible({ timeout: 10_000 })
    const studioInviteUrl = await inviteInput.inputValue()
    expect(studioInviteUrl).toContain('#studio-sync=')

    // WCAG 2.2 AA accessibility check on Studio Sync panel
    const axe = await new AxeBuilder({ page: hostPage }).include('.studio-sync-slot').analyze()
    expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([])

    // 2. Guest opens the encrypted Studio invite URL
    await guestPage.goto(studioInviteUrl)
    await guestPage.getByRole('button', { name: 'Studio Identity' }).click()
    const guestPanel = guestPage.getByRole('region', { name: copy.studioSyncHeading })
    await expect(guestPanel).toContainText('Live · 2 online', { timeout: 10_000 })

    // 3. Host loads the Starter Indie Camera Kit in Gear Locker -> Guest sees it live
    await hostPage.getByRole('button', { name: 'Gear', exact: true }).click()
    await guestPage.getByRole('button', { name: 'Gear', exact: true }).click()

    await hostPage.getByRole('button', { name: 'Load Starter Indie Kit' }).click()

    await expect(
      guestPage.locator('input[value*="Sony FX6"], input[value*="A-Cam"]').first(),
    ).toBeVisible({
      timeout: 10_000,
    })
  } finally {
    await hostContext.close()
    await guestContext.close()
    await relay.close()
  }
})

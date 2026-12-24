import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { copy } from '../../src/ui/copy'
import { createNewProject, openSection } from './helpers/nav'
// @ts-expect-error Node relay is plain ESM .mjs
import { createSyncRelayServer } from '../../sync-relay/node/server.mjs'

test('producer publishes a live call sheet and sees crew RSVP confirmation update in real time', async ({
  browser,
}) => {
  const relay = createSyncRelayServer({ host: '127.0.0.1', port: 0 })
  const { wsUrl } = await relay.listen()

  const producerContext = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const crewContext = await browser.newContext({ viewport: { width: 390, height: 844 } })

  try {
    const producerPage = await producerContext.newPage()
    const crewPage = await crewContext.newPage()

    // 1. Create a project, add Day 1 on the Stripboard, and assign a crew member
    await producerPage.goto('/')
    await createNewProject(producerPage)
    await openSection(producerPage, 'Stripboard')
    await producerPage.getByRole('button', { name: copy.addDayBreak }).click()

    await openSection(producerPage, 'Contacts')
    const form = producerPage.getByRole('form', { name: copy.addContact })
    await form.getByLabel(copy.contactName).fill('Maya Lin')
    await form.getByRole('button', { name: copy.addContact }).click()
    await expect(producerPage.getByRole('article', { name: 'Maya Lin' })).toBeVisible()

    const projectDeps = producerPage.getByRole('region', { name: copy.projectDepartments })
    await projectDeps.getByLabel(copy.departmentName).fill('Camera')
    await projectDeps.getByRole('button', { name: copy.addDepartment }).click()

    const mayaCard = producerPage.getByRole('article', { name: 'Maya Lin' })
    await mayaCard.getByRole('combobox', { name: copy.department, exact: true }).selectOption({ label: 'Camera' })
    await mayaCard.getByRole('combobox', { name: copy.role, exact: true }).fill('DP')
    await mayaCard.getByRole('button', { name: copy.addToProject }).click()

    // 2. Open Call Sheets -> set general call time -> open Send & track tab
    await openSection(producerPage, 'Call sheets')
    await producerPage.getByRole('combobox', { name: copy.shootDay, exact: true }).selectOption({ label: 'Day 1' })
    await producerPage.getByRole('textbox', { name: copy.generalCall }).fill('06:30')
    await producerPage.getByRole('button', { name: copy.setAllCallTimes }).click()

    await producerPage.getByRole('tab', { name: copy.callSheetTabDispatch }).click()
    const panel = producerPage.getByRole('region', { name: copy.callSheetDispatchHeading })
    await expect(panel).toBeVisible()

    // Set relay URL and publish & send
    await panel.getByLabel(copy.callSheetDispatchRelayLabel).fill(wsUrl)
    await panel.getByRole('button', { name: copy.callSheetDispatchPublishSend }).click()

    const mayaRow = panel.locator('tbody tr', { hasText: 'Maya Lin' })
    await expect(mayaRow).toBeVisible({ timeout: 10_000 })
    await expect(mayaRow).toContainText(copy.callSheetReceiptSent)

    // WCAG 2.2 AA accessibility check on the populated Send & track panel
    const axe = await new AxeBuilder({ page: producerPage }).include('.cs-dispatch-panel').analyze()
    expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([])

    // 3. Crew member opens their tokenized mobile link on their phone and clicks Confirm
    const crewHref = await mayaRow.getByRole('link', { name: copy.callSheetDispatchOpenLink }).getAttribute('href')
    expect(crewHref).toBeTruthy()
    await crewPage.goto(crewHref!)

    await expect(crewPage.getByText('Maya Lin · Call 06:30')).toBeVisible()
    await crewPage.getByRole('button', { name: 'Confirm call time' }).click()
    await expect(crewPage.getByText(/Call time confirmed/)).toBeVisible()

    // 4. Producer refreshes receipts and sees Maya Lin marked Confirmed
    await panel.getByRole('button', { name: copy.callSheetDispatchRefresh }).click()
    await expect(mayaRow).toContainText(copy.callSheetReceiptConfirmed, { timeout: 10_000 })
  } finally {
    await producerContext.close()
    await crewContext.close()
    await relay.close()
  }
})

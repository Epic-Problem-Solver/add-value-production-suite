import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { copy } from '../../src/ui/copy'
import { createNewProject, openSection } from './helpers/nav'
// @ts-expect-error Node relay is plain ESM .mjs
import { createSyncRelayServer } from '../../sync-relay/node/server.mjs'

test('producer shares a storyboard review link and receives live client comments & approval', async ({
  browser,
}) => {
  const relay = createSyncRelayServer({ host: '127.0.0.1', port: 0 })
  const { wsUrl } = await relay.listen()

  const producerContext = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const clientContext = await browser.newContext({ viewport: { width: 1024, height: 800 } })

  try {
    const producerPage = await producerContext.newPage()
    const clientPage = await clientContext.newPage()

    // 1. Producer creates a project and a Storyboard with one frame
    await producerPage.goto('/')
    await createNewProject(producerPage)
    await openSection(producerPage, 'Storyboards')

    await producerPage.getByLabel(copy.storyboardName).fill('Opening Boards')
    await producerPage.getByRole('button', { name: copy.addStoryboard }).click()

    await producerPage.getByLabel(copy.frameTitle).fill('Wide shot of diner')
    await producerPage.getByRole('button', { name: copy.addFrame }).click()

    // 2. Producer opens Client Review panel, sets relay URL, and publishes link
    await producerPage.getByRole('button', { name: copy.clientReviewButton }).click()
    const panel = producerPage.getByRole('region', { name: copy.clientReviewHeading })
    await expect(panel).toBeVisible()

    await panel.getByLabel(copy.clientReviewRelayLabel).fill(wsUrl)
    await panel.getByRole('button', { name: copy.clientReviewPublish }).click()

    const linkInput = panel.getByLabel(copy.clientReviewLinkLabel)
    await expect(linkInput).toBeVisible({ timeout: 10_000 })
    const reviewUrl = await linkInput.inputValue()
    expect(reviewUrl).toContain('/reviews/')

    // WCAG 2.2 AA accessibility check on Client Review panel
    const axe = await new AxeBuilder({ page: producerPage }).include('.client-review-panel').analyze()
    expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([])

    // 3. Client opens the tokenized web link in a separate context, comments & approves
    await clientPage.goto(reviewUrl)
    await expect(clientPage.getByRole('heading', { name: 'Opening Boards' })).toBeVisible()
    await expect(clientPage.getByRole('heading', { name: 'Wide shot of diner' })).toBeVisible()

    await clientPage.locator('#comment-author').fill('Alex Client')
    await clientPage.locator('#comment-body').fill('Love the framing on frame 1!')
    await clientPage.getByRole('button', { name: 'Post comment' }).click()
    await expect(clientPage.getByText('Comment posted.')).toBeVisible()

    await clientPage.locator('#reviewer-name').fill('Alex Client')
    await clientPage.locator('#approval-note').fill('Approved for shoot.')
    await clientPage.getByRole('button', { name: 'Approve' }).click()
    await expect(clientPage.locator('#approval-pill')).toContainText('Approved by Alex Client')

    // 4. Producer refreshes feedback -> sees comment + Approved badge and resolves comment
    await panel.getByRole('button', { name: copy.clientReviewRefresh }).click()
    await expect(panel).toContainText('Approved by Alex Client', { timeout: 10_000 })
    await expect(panel).toContainText('Love the framing on frame 1!')

    await panel.getByRole('button', { name: copy.clientReviewResolve }).click()
    await expect(panel).toContainText(copy.clientReviewResolvedTag)
  } finally {
    await producerContext.close()
    await clientContext.close()
    await relay.close()
  }
})

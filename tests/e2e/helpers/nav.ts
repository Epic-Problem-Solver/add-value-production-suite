import type { Page } from '@playwright/test'
import { copy } from '../../../src/ui/copy'

const phaseForSection: Record<string, string> = {
  Script: 'Write',
  Ideas: 'Write',
  Episodes: 'Write',
  'Mood boards': 'Visualize',
  Storyboards: 'Visualize',
  'Shot lists': 'Visualize',
  'Shot designer': 'Visualize',
  'Floor plans': 'Visualize',
  'Location scout': 'Visualize',
  'Pre-vis': 'Visualize',
  Breakdown: 'Breakdown',
  Elements: 'Breakdown',
  Casting: 'Plan',
  Pipeline: 'Plan',
  Stripboard: 'Plan',
  'Day Out of Days': 'Plan',
  Calendar: 'Plan',
  'Task board': 'Plan',
  Budget: 'Plan',
  Contacts: 'Plan',
  Locations: 'Plan',
  'Call sheets': 'Shoot',
  'Set log & DPR': 'Shoot',
  Sides: 'Shoot',
  Reports: 'Shoot',
  Settings: 'Project',
}

export async function selectPhase(page: Page, sectionName: string) {
  const phase = phaseForSection[sectionName]
  if (!phase) return
  const railBtn = page.locator('.nav-rail-btn', { hasText: phase })
  await railBtn.first().waitFor({ state: 'visible' })
  const pressed = await railBtn.first().getAttribute('aria-pressed')
  if (pressed !== 'true') await railBtn.first().click()
}

export async function openSection(page: Page, sectionName: string) {
  const bottomBar = page.locator('.phone-bottom-bar')
  if ((await bottomBar.count()) > 0 && (await bottomBar.first().isVisible())) {
    const sectionsBtn = bottomBar.getByRole('button', { name: 'Sections' })
    if ((await sectionsBtn.getAttribute('aria-expanded')) !== 'true') {
      await sectionsBtn.click()
    }
    await page.locator('.phone-drawer-left.open').getByRole('link', { name: sectionName }).click()
    return
  }
  await selectPhase(page, sectionName)
  await page.getByRole('navigation').getByRole('link', { name: sectionName, exact: true }).click()
}

export async function createNewProject(page: Page, title: string = copy.newProject) {
  await page.getByRole('button', { name: copy.newProject }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel(copy.projectTitle).fill(title)
  await dialog.getByRole('button', { name: copy.createProject }).click()
}

export async function switchScriptView(page: Page, viewLabel: string) {
  await page.getByTestId('editor-view-trigger').click()
  await page.getByRole('menuitemradio', { name: new RegExp(`^${viewLabel}`) }).click()
}

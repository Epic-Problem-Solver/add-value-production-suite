import { openSection } from './helpers/nav'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad).toEqual([])
}

test('contacts save on this device and can join a project', async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/contacts')
  await expect(page.getByText(copy.contactsEmpty)).toBeVisible()
  await axe(page)

  const form = page.getByRole('form', { name: copy.addContact })
  await expect(form.getByRole('radio', { name: copy.shareNameRole, exact: true })).toBeChecked()
  await form.getByLabel(copy.contactName).fill('Ada Lane')
  await form.getByLabel(copy.phone, { exact: true }).fill('+44 20 7946 0958')
  await form.getByLabel(copy.email, { exact: true }).fill('ada@example.com')
  await form.getByRole('button', { name: copy.addContact }).click()
  await expect(form.getByRole('status')).toHaveText(copy.contactAdded)
  const ada = page.getByRole('article', { name: 'Ada Lane' })
  await expect(ada.getByText('+44 20 7946 0958')).toBeVisible()
  await expect(page.getByText(copy.contactsEmpty)).toHaveCount(0)

  await form.getByLabel(copy.contactName).fill('Bad Email')
  await form.getByLabel(copy.phone, { exact: true }).fill('')
  await form.getByLabel(copy.email, { exact: true }).fill('not-an-email')
  await form.getByRole('button', { name: copy.addContact }).click()
  await expect(form.getByText(copy.invalidEmail)).toBeVisible()
  await expect(page.getByRole('article', { name: 'Bad Email' })).toHaveCount(0)

  await form.getByLabel(copy.email, { exact: true }).fill('')
  await form.getByLabel(copy.phone, { exact: true }).fill('123')
  await form.getByRole('button', { name: copy.addContact }).click()
  await expect(form.getByText(copy.invalidPhone)).toBeVisible()
  await expect(page.getByRole('article', { name: 'Bad Email' })).toHaveCount(0)

  await form.getByLabel(copy.contactName).fill('No Phone')
  await form.getByLabel(copy.phone, { exact: true }).fill('')
  await form.getByRole('button', { name: copy.addContact }).click()
  const quiet = page.getByRole('article', { name: 'No Phone' })
  await expect(quiet).toBeVisible()
  await expect(quiet.locator('p').filter({ hasText: /\d/ })).toHaveCount(0)
  await axe(page)

  await page.goto('/')
  await page.getByRole('button', { name: copy.newProject }).click()
  await page.getByRole('link', { name: copy.newProject }).click()
  await openSection(page, 'Contacts')
  const projectDeps = page.getByRole('region', { name: copy.projectDepartments })
  await projectDeps.getByLabel(copy.departmentName).fill('Camera')
  await projectDeps.getByRole('button', { name: copy.addDepartment }).click()
  await expect(projectDeps.getByText('Camera')).toBeVisible()
  await projectDeps.getByLabel(copy.role, { exact: true }).fill('1st AC')
  await projectDeps.getByRole('button', { name: copy.addRole }).click()
  await expect(projectDeps.getByRole('listitem')).toHaveText('1st AC')

  const company = page.getByRole('region', { name: copy.companyDepartments })
  await company.getByLabel(copy.departmentName).fill('Electric')
  await company.getByRole('button', { name: copy.addCompanyDepartment }).click()
  await company.getByRole('button', { name: copy.useOnProject }).click()
  await expect(projectDeps.getByText('Electric')).toBeVisible()

  const assigned = page.getByRole('article', { name: 'Ada Lane' })
  await assigned.getByRole('combobox', { name: copy.department, exact: true }).selectOption({ label: 'Camera' })
  await assigned.getByRole('combobox', { name: copy.role, exact: true }).fill('1st AC')
  await assigned.getByRole('button', { name: copy.addToProject }).click()
  await expect(assigned.getByRole('listitem')).toHaveText('Camera 1st AC')
  await assigned.getByRole('button', { name: copy.removeFromProject }).click()
  await expect(assigned.getByRole('listitem')).toHaveCount(0)

  await assigned.getByRole('button', { name: copy.removeFromDevice }).click()
  await expect(page.getByRole('article', { name: 'Ada Lane' })).toHaveCount(0)
  await expect(page.getByRole('article', { name: 'No Phone' })).toBeVisible()
  await axe(page)
})

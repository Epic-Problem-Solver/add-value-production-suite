import { openSection } from './helpers/nav'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { copy } from '../../src/ui/copy'

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(bad).toEqual([])
}

test('locations keep manual details and look up an address or hospital', async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  let releaseLookup = () => {}
  const gate = new Promise<void>((resolve) => {
    releaseLookup = resolve
  })
  let addressCalls = 0
  await page.route(/nominatim\.openstreetmap\.org/, async (route) => {
    const raw = route.request().url()
    if (raw.includes('%5Bhospital%5D') || raw.includes('[hospital]')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            lat: '39.71',
            lon: '-86.11',
            name: 'County General',
            display_name: 'County General, Indianapolis',
            extratags: { phone: '317-555-0100' },
          },
        ]),
      })
      return
    }
    const call = addressCalls + 1
    addressCalls = call
    if (call === 1) await gate
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body:
        call === 1
          ? JSON.stringify([{ lat: '39.7', lon: '-86.1', display_name: 'County barn' }])
          : '[]',
    })
  })

  await page.goto('/#/locations')
  await expect(page.getByText(copy.locationsEmpty)).toBeVisible()
  await expect(page.getByRole('button', { name: copy.addLocation })).toHaveCount(0)
  await axe(page)

  await page.goto('/#/contacts')
  const contactForm = page.getByRole('form', { name: copy.addContact })
  await contactForm.getByLabel(copy.contactName).fill('Ada Lane')
  await contactForm.getByRole('button', { name: copy.addContact }).click()
  await expect(page.getByRole('article', { name: 'Ada Lane' })).toBeVisible()

  await page.goto('/')
  await page.getByRole('button', { name: copy.newProject }).click()
  await page.getByRole('link', { name: copy.newProject }).click()
  await openSection(page, 'Locations')
  await expect(page.getByText(copy.locationsEmpty)).toBeVisible()
  await page.getByLabel(copy.locationName).fill('County barn')
  await page.getByRole('button', { name: copy.addLocation }).click()
  await expect(page.getByText(copy.locationsEmpty)).toHaveCount(0)

  const card = page.getByRole('article', { name: 'County barn' })
  await expect(card.getByText(copy.noMapLink)).toBeVisible()
  await expect(card.getByRole('link')).toHaveCount(0)
  await card.getByLabel(copy.parking, { exact: true }).fill('Behind the barn')
  await card.getByLabel(copy.scoutingNotes, { exact: true }).fill('Gravel drive')
  await card.getByLabel(copy.locationGroup, { exact: true }).fill('Barns')
  await card.getByRole('combobox', { name: copy.locationContact, exact: true }).selectOption({ label: 'Ada Lane' })
  await axe(page)

  await card.getByLabel(copy.address, { exact: true }).fill('123 County Road')
  const lookup = card.getByRole('button', { name: copy.lookUpAddress })
  await lookup.click()
  try {
    await expect(card.getByRole('status')).toHaveText(copy.lookingUpAddress)
  } finally {
    releaseLookup()
  }
  await expect(card.getByRole('link')).toHaveAttribute('href', /openstreetmap\.org\/\?mlat=39\.7&mlon=-86\.1/)
  await expect(card.getByText(copy.noMapLink)).toHaveCount(0)
  await expect(page.getByText(copy.mapAttribution)).toBeVisible()
  await expect(card.getByRole('combobox', { name: copy.locationContact, exact: true }).locator('option:checked')).toHaveText(
    'Ada Lane',
  )

  await card.getByRole('button', { name: copy.findHospital }).click()
  await expect(card.getByLabel(copy.hospitalName, { exact: true })).toHaveValue('County General')
  await expect(card.getByLabel(copy.hospitalPhone, { exact: true })).toHaveValue('317-555-0100')
  await expect(card.getByLabel(copy.hospitalAddress, { exact: true })).toHaveValue('County General, Indianapolis')

  await card.getByLabel(copy.address, { exact: true }).fill('Nowhere Known')
  await card.getByRole('button', { name: copy.lookUpAddress }).click()
  await expect(card.getByRole('status')).toHaveText(copy.noAddressMatch)
  await expect(card.getByLabel(copy.address, { exact: true })).toHaveValue('Nowhere Known')

  await context.setOffline(true)
  await expect(card.getByRole('button', { name: copy.lookUpAddress })).toBeDisabled()
  await expect(card.getByRole('button', { name: copy.findHospital })).toBeDisabled()
  await expect(page.getByText(copy.lookupOffline)).toBeVisible()
  await card.getByLabel(copy.hospitalName, { exact: true }).fill('Clinic')
  await card.getByLabel(copy.hospitalName, { exact: true }).blur()
  await expect(card.getByLabel(copy.hospitalName, { exact: true })).toHaveValue('Clinic')

  await card.getByRole('button', { name: copy.removeLocation }).click()
  await expect(page.getByText(copy.locationsEmpty)).toBeVisible()
  await axe(page)
})

import { execFile, spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'
import { promisify } from 'node:util'
import { expect, test } from '@playwright/test'

const exec = promisify(execFile)
const viteBin = path.join(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js')
const origin = 'http://127.0.0.1:4173'

function build(id: string) {
  return exec(process.execPath, [viteBin, 'build'], {
    env: { ...process.env, AVPS_BUILD_ID: id },
  })
}

async function waitForPreview() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(origin)
      if (response.ok) return
    } catch {
      // The preview server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error('preview did not start')
}

test('installed app loads offline and a new build waits for Reload', async ({ browser }) => {
  test.setTimeout(180000)
  await build('one')
  const server: ChildProcess = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], {
    stdio: 'ignore',
  })
  try {
    await waitForPreview()
    const context = await browser.newContext()
    const page = await context.newPage()
    await page.goto(origin)
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-build-id', 'one')
    await context.setOffline(true)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Script' })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-build-id', 'one')
    await context.setOffline(false)
    await build('two')
    await page.reload()
    await expect(page.locator('.update-banner')).toContainText('Update ready. Reload to update.')
    await expect(page.locator('html')).toHaveAttribute('data-build-id', 'one')
    await context.close()
  } finally {
    server.kill()
  }
})
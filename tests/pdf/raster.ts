import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium, type Browser, type Page } from 'playwright'

const pdfjsRoot = path.join(process.cwd(), 'node_modules', 'pdfjs-dist')
const pdfjsBuild = path.join(pdfjsRoot, 'build')

const html = `<!doctype html>
<meta charset="utf-8">
<canvas id="page"></canvas>
<script type="module">
  import * as pdfjs from 'https://pdf.test/pdf.mjs'
  pdfjs.GlobalWorkerOptions.workerSrc = 'https://pdf.test/pdf.worker.mjs'
  window.renderPage = async (base64, pageNumber) => {
    const binary = atob(base64)
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
    const doc = await pdfjs.getDocument({ data: bytes, disableFontFace: true }).promise
    const page = await doc.getPage(pageNumber)
    const viewport = page.getViewport({ scale: 1 })
    const canvas = document.getElementById('page')
    canvas.width = Math.floor(viewport.width)
    canvas.height = Math.floor(viewport.height)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvasContext: ctx, viewport, background: '#ffffff' }).promise
    return canvas.toDataURL('image/png').slice('data:image/png;base64,'.length)
  }
  window.pixelRatio = async (actualBase64, goldenBase64) => {
    const load = (data) => new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => reject(new Error('png failed'))
      image.src = 'data:image/png;base64,' + data
    })
    const actual = await load(actualBase64)
    const golden = await load(goldenBase64)
    if (actual.width !== golden.width || actual.height !== golden.height) return 1
    const width = actual.width
    const height = actual.height
    const read = (image) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, 0, 0)
      return ctx.getImageData(0, 0, width, height).data
    }
    const left = read(actual)
    const right = read(golden)
    let diff = 0
    const pixels = width * height
    for (let index = 0; index < left.length; index += 4) {
      if (left[index] !== right[index] || left[index + 1] !== right[index + 1] || left[index + 2] !== right[index + 2]) diff += 1
    }
    return diff / pixels
  }
</script>`

let browser: Browser | null = null
let page: Page | null = null

async function rasterPage(): Promise<Page> {
  if (page) return page
  browser = await chromium.launch()
  const context = await browser.newContext({ deviceScaleFactor: 1, viewport: { width: 800, height: 1100 } })
  page = await context.newPage()
  await page.route('https://pdf.test/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/' || url.pathname === '/index.html') {
      await route.fulfill({ contentType: 'text/html', body: html })
      return
    }
    const file = pdfjsFile(url.pathname)
    if (!file) {
      await route.abort()
      return
    }
    await route.fulfill({ path: file, contentType: contentType(file) })
  })
  await page.goto('https://pdf.test/')
  await page.waitForFunction(() => typeof window.renderPage === 'function')
  return page
}

export async function renderPdfPng(bytes: Uint8Array, pageNumber: number): Promise<Buffer> {
  const current = await rasterPage()
  const png = await current.evaluate(
    async ({ data, pageNumber: number }) => window.renderPage(data, number),
    { data: Buffer.from(bytes).toString('base64'), pageNumber },
  )
  return Buffer.from(png, 'base64')
}

export async function pixelRatio(actual: Buffer, golden: Buffer): Promise<number> {
  if (actual.equals(golden)) return 0
  const current = await rasterPage()
  return current.evaluate(
    ({ left, right }) => window.pixelRatio(left, right),
    { left: actual.toString('base64'), right: golden.toString('base64') },
  )
}

export function readGolden(name: string): Buffer {
  return readFileSync(path.join(process.cwd(), 'tests', 'pdf', 'goldens', name))
}

export function writeGolden(name: string, png: Buffer) {
  const file = path.join(process.cwd(), 'tests', 'pdf', 'goldens', name)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, png)
}

export async function closeRaster() {
  await browser?.close()
  browser = null
  page = null
}

function pdfjsFile(urlPath: string): string | null {
  const requested = decodeURIComponent(urlPath.replace(/^\/+/, ''))
  const candidates = [path.resolve(pdfjsBuild, requested), path.resolve(pdfjsRoot, requested)]
  for (const file of candidates) {
    const relative = path.relative(pdfjsRoot, file)
    if (relative.startsWith('..') || path.isAbsolute(relative)) continue
    if (existsSync(file)) return file
  }
  return null
}

function contentType(file: string): string {
  if (file.endsWith('.wasm')) return 'application/wasm'
  if (file.endsWith('.css')) return 'text/css'
  if (file.endsWith('.png')) return 'image/png'
  if (file.endsWith('.svg')) return 'image/svg+xml'
  return 'text/javascript'
}

declare global {
  interface Window {
    renderPage: (data: string, pageNumber: number) => Promise<string>
    pixelRatio: (actual: string, golden: string) => Promise<number>
  }
}

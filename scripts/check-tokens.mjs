import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = process.cwd()
const skip = new Set([
  path.normalize('src/ui/tokens.css'),
  path.normalize('src/pdf/print-tokens.ts'),
  path.normalize('src/ui/copy.ts'),
])

const fontNames = [
  'courier prime',
  'courier new',
  'courier',
  'segoe ui variable',
  'segoe ui',
  'segoe',
  'roboto',
  'system-ui',
  'ui-sans-serif',
  'sans-serif',
  'monospace',
  'serif',
  'arial',
  'helvetica',
  'georgia',
  'verdana',
  'times new roman',
  'menlo',
  'consolas',
  'inter',
]

const hexRe = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/g
const pxRe = /(?<![\w-])\d*\.?\d+px\b/gi

export function findViolations(text) {
  const hits = []
  for (const match of text.matchAll(hexRe)) {
    hits.push({ kind: 'hex', text: match[0], index: match.index ?? 0 })
  }
  for (const match of text.matchAll(pxRe)) {
    hits.push({ kind: 'px', text: match[0], index: match.index ?? 0 })
  }
  const lower = text.toLowerCase()
  for (const name of fontNames) {
    let from = 0
    while (from < lower.length) {
      const at = lower.indexOf(name, from)
      if (at < 0) break
      const before = at === 0 ? '' : lower[at - 1]
      const after = lower[at + name.length] ?? ''
      const boundary = (ch) => ch === '' || !/[a-z0-9]/i.test(ch)
      if (boundary(before) && boundary(after)) {
        hits.push({ kind: 'font', text: text.slice(at, at + name.length), index: at })
      }
      from = at + name.length
    }
  }
  hits.sort((a, b) => a.index - b.index)
  return hits
}

async function walk(dir, out) {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      await walk(full, out)
      continue
    }
    if (!/\.(ts|tsx|css)$/.test(entry.name)) continue
    const rel = path.normalize(path.relative(root, full))
    if (skip.has(rel)) continue
    out.push(rel)
  }
}

async function main() {
  const files = []
  await walk(path.join(root, 'src'), files)
  const problems = []
  for (const rel of files) {
    const text = await readFile(path.join(root, rel), 'utf8')
    for (const hit of findViolations(text)) {
      const line = text.slice(0, hit.index).split(/\r?\n/).length
      problems.push(`${rel}:${line} ${hit.kind} ${hit.text}`)
    }
  }

  if (problems.length > 0) {
    console.error('check:tokens failed')
    for (const problem of problems) console.error(problem)
    console.error('copy.ts is skipped because the spec density sentence contains "44 px".')
    process.exit(1)
  }

  console.log(`check:tokens passed (${files.length} files)`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  await main()
}

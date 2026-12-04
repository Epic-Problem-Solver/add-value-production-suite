import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

async function main() {
  const spec = await readFile(new URL('../docs/spec.md', import.meta.url), 'utf8')
  const copy = await readFile(new URL('../src/ui/copy.ts', import.meta.url), 'utf8')
  const start = spec.indexOf('### Copy\n')
  const end = spec.indexOf('### Layout and tokens')
  if (start < 0 || end < start) {
    console.error('check:copy failed: copy table not found in docs/spec.md')
    process.exit(1)
  }
  const section = spec.slice(start, end)
  const quoted = [...section.matchAll(/"([^"]+)"/g)].map((match) => match[1])
  const missing = quoted.filter((text) => !copy.includes(text))
  if (missing.length > 0) {
    console.error('check:copy failed. Missing from src/ui/copy.ts:')
    for (const text of missing) console.error(' - ' + text)
    process.exit(1)
  }
  console.log(`check:copy passed (${quoted.length} strings)`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  await main()
}

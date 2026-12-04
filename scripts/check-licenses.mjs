import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const allowed = new Set([
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  '0BSD',
  'OFL-1.1',
  'GPL-3.0',
  'GPL-3.0-only',
  'GPL-3.0-or-later',
  'AGPL-3.0',
  'AGPL-3.0-only',
  'AGPL-3.0-or-later',
  // Spec section 9 requires @axe-core/playwright. MPL-2.0 section 3.3
  // lets a larger work stay under AGPL-3.0. It is not a general exception.
  'MPL-2.0',
])

const aliases = new Map([
  ['bsd-2-clause', 'BSD-2-Clause'],
  ['bsd-3-clause', 'BSD-3-Clause'],
  ['bsd 2-clause', 'BSD-2-Clause'],
  ['bsd 3-clause', 'BSD-3-Clause'],
  ['apache-2.0', 'Apache-2.0'],
  ['apache 2.0', 'Apache-2.0'],
  ['ofl-1.1', 'OFL-1.1'],
  ['0bsd', '0BSD'],
  ['mpl-2.0', 'MPL-2.0'],
  ['mit', 'MIT'],
  ['isc', 'ISC'],
])

export function canonical(id) {
  const trimmed = id.trim().replace(/^license:\s*/i, '')
  const key = trimmed.toLowerCase()
  return aliases.get(key) ?? trimmed
}

function unwrap(expr) {
  let value = expr.trim()
  for (;;) {
    if (!value.startsWith('(') || !value.endsWith(')')) return value
    let depth = 0
    let wrapsAll = true
    for (let i = 0; i < value.length; i += 1) {
      if (value[i] === '(') depth += 1
      else if (value[i] === ')') depth -= 1
      if (depth === 0 && i < value.length - 1) {
        wrapsAll = false
        break
      }
    }
    if (!wrapsAll || depth !== 0) return value
    value = value.slice(1, -1).trim()
  }
}

function splitTop(expr, word) {
  const parts = []
  let depth = 0
  let buf = ''
  const upper = expr.toUpperCase()
  const needle = ` ${word} `
  for (let i = 0; i < expr.length; ) {
    const ch = expr[i]
    if (ch === '(') depth += 1
    if (ch === ')') depth -= 1
    if (depth === 0 && upper.startsWith(needle, i)) {
      parts.push(buf)
      buf = ''
      i += needle.length
      continue
    }
    buf += ch
    i += 1
  }
  parts.push(buf)
  return parts.map((part) => part.trim()).filter(Boolean)
}

export function licenseOk(license) {
  if (license == null) return false
  const expr = unwrap(String(license).trim())
  if (!expr) return false
  const orParts = splitTop(expr, 'OR')
  if (orParts.length > 1) return orParts.some((part) => licenseOk(part))
  const andParts = splitTop(expr, 'AND')
  if (andParts.length > 1) return andParts.every((part) => licenseOk(part))
  return allowed.has(canonical(expr))
}

export function licenseField(pkg) {
  if (typeof pkg.license === 'string') return pkg.license
  if (pkg.license && typeof pkg.license === 'object' && typeof pkg.license.type === 'string') {
    return pkg.license.type
  }
  if (Array.isArray(pkg.licenses) && pkg.licenses.length > 0) {
    return pkg.licenses
      .map((item) => (typeof item === 'string' ? item : item.type))
      .filter(Boolean)
      .join(' OR ')
  }
  return ''
}

async function directPackages() {
  const root = JSON.parse(await readFile(path.join(process.cwd(), 'package.json'), 'utf8'))
  const names = [
    ...Object.keys(root.dependencies ?? {}),
    ...Object.keys(root.devDependencies ?? {}),
    ...Object.keys(root.optionalDependencies ?? {}),
  ]
  const packages = []
  for (const name of names) {
    const pkg = JSON.parse(await readFile(path.join(process.cwd(), 'node_modules', name, 'package.json'), 'utf8'))
    packages.push({ name: pkg.name ?? name, version: pkg.version ?? '', license: licenseField(pkg) })
  }
  return packages
}

async function main() {
  const fixture = process.argv[2]
  const packages = fixture ? JSON.parse(await readFile(fixture, 'utf8')) : await directPackages()
  const bad = packages.filter((pkg) => !licenseOk(pkg.license))
  if (bad.length > 0) {
    console.error('check:licenses failed')
    for (const pkg of bad) {
      console.error(`${pkg.name}@${pkg.version}: ${pkg.license || '(no licence)'}`)
    }
    process.exit(1)
  }
  console.log(`check:licenses passed (${packages.length} packages)`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  await main()
}

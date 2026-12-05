import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

function channel(hex, index) {
  return parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16)
}

function linear(value) {
  const c = value / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

export function contrast(foreground, background) {
  const lum = (hex) =>
    0.2126 * linear(channel(hex, 0)) +
    0.7152 * linear(channel(hex, 1)) +
    0.0722 * linear(channel(hex, 2))
  const a = lum(foreground)
  const b = lum(background)
  const hi = Math.max(a, b)
  const lo = Math.min(a, b)
  return (hi + 0.05) / (lo + 0.05)
}

const text = 4.5
const ui = 3

const pairs = [
  ['#f2f2f0', '#0c0c0d', text],
  ['#f2f2f0', '#161618', text],
  ['#f2f2f0', '#1f1f22', text],
  ['#a6a6a0', '#0c0c0d', text],
  ['#a6a6a0', '#161618', text],
  ['#a6a6a0', '#1f1f22', text],
  ['#888882', '#0c0c0d', text],
  ['#888882', '#161618', text],
  ['#888882', '#1f1f22', text],
  ['#ffb454', '#0c0c0d', text],
  ['#ffb454', '#161618', text],
  ['#ffb454', '#1f1f22', text],
  ['#0c0c0d', '#ffb454', text],
  ['#0c0c0d', '#ffc473', text],
  ['#0c0c0d', '#e6a04c', text],
  ['#ff6b6b', '#0c0c0d', text],
  ['#ff6b6b', '#161618', text],
  ['#ff6b6b', '#1f1f22', text],
  ['#5fd08a', '#0c0c0d', text],
  ['#5fd08a', '#161618', text],
  ['#5fd08a', '#1f1f22', text],
  ['#6b6b70', '#0c0c0d', ui],
  ['#6b6b70', '#161618', ui],
  ['#6b6b70', '#1f1f22', ui],
  ['#141414', '#ffffff', text],
  ['#141414', '#f5f5f3', text],
  ['#141414', '#ebebe8', text],
  ['#55554f', '#ffffff', text],
  ['#55554f', '#f5f5f3', text],
  ['#55554f', '#ebebe8', text],
  ['#63635f', '#ffffff', text],
  ['#63635f', '#f5f5f3', text],
  ['#63635f', '#ebebe8', text],
  ['#8a4b00', '#ffffff', text],
  ['#8a4b00', '#f5f5f3', text],
  ['#8a4b00', '#ebebe8', text],
  ['#6e3b00', '#ffffff', text],
  ['#6e3b00', '#f5f5f3', text],
  ['#6e3b00', '#ebebe8', text],
  ['#b3261e', '#ffffff', text],
  ['#b3261e', '#f5f5f3', text],
  ['#b3261e', '#ebebe8', text],
  ['#1e6b3a', '#ffffff', text],
  ['#1e6b3a', '#f5f5f3', text],
  ['#1e6b3a', '#ebebe8', text],
  ['#7a7a74', '#ffffff', ui],
  ['#7a7a74', '#f5f5f3', ui],
  ['#7a7a74', '#ebebe8', ui],
  ['#111111', '#ffffff', text],
  ['#111111', '#fff3a6', text],
  ['#111111', '#b9d3ff', text],
  ['#111111', '#b8e6c1', text],
  ['#111111', '#f6c1c1', text],
  ['#111111', '#f7e7a1', text],
  ['#111111', '#f8c9a0', text],
  ['#111111', '#f5c4dd', text],
  ['#111111', '#d9c7f5', text],
  ['#111111', '#c5d8f8', text],
  ['#111111', '#c9efd6', text],
  ['#111111', '#f6d0b8', text],
  ['#111111', '#ead7b0', text],
  ['#111111', '#d5d6f6', text],
  ['#111111', '#d7e8c0', text],
  ['#111111', '#c5e6f2', text],
  ['#111111', '#e6e2da', text],
  ['#000000', '#ffffff', text],
]

async function main() {
  const tokens = await readFile(new URL('../src/ui/tokens.css', import.meta.url), 'utf8')
  const light = tokens.slice(tokens.indexOf('[data-theme="light"]'))
  if (/--color-accent-text:\s*#ffb454/i.test(light) || /--color-focus:\s*#ffb454/i.test(light)) {
    console.error('check:contrast failed: #ffb454 is text or focus on a light surface')
    process.exit(1)
  }

const required = [
  '#0c0c0d',
  '#161618',
  '#1f1f22',
  '#f2f2f0',
  '#a6a6a0',
  '#888882',
  '#ffb454',
  '#ffc473',
  '#e6a04c',
  '#ff6b6b',
  '#5fd08a',
  '#6b6b70',
  '#ffffff',
  '#f5f5f3',
  '#ebebe8',
  '#141414',
  '#55554f',
  '#63635f',
  '#8a4b00',
  '#6e3b00',
  '#b3261e',
  '#1e6b3a',
  '#7a7a74',
  '#111111',
  '#fff3a6',
  '#b9d3ff',
  '#b8e6c1',
]
const missing = required.filter((hex) => !tokens.toLowerCase().includes(hex))
if (missing.length > 0) {
  console.error('check:contrast failed: tokens.css is missing ' + missing.join(', '))
  process.exit(1)
}

const problems = []
for (const [fg, bg, min] of pairs) {
  const ratio = contrast(fg, bg)
  if (ratio + 0.01 < min) {
    problems.push(`${fg} on ${bg} is ${ratio.toFixed(2)}:1, need ${min}:1`)
  }
}
if (problems.length > 0) {
  console.error('check:contrast failed')
  for (const problem of problems) console.error(problem)
  process.exit(1)
}

console.log(`check:contrast passed (${pairs.length} pairs)`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  await main()
}

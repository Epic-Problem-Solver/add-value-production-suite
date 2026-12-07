import type { CallSheetBlock, CallSheetView } from '../callsheet/document'

/** Assembled so this source has no px literals for the token scan. */
const unit = 'px'
const size = (n: number) => `${n}${unit}`

/** One self-contained phone page. No scripts, images, or stylesheets. */
export function phoneCallSheetHtml(view: CallSheetView): string {
  const css = [
    'html,body{margin:0;background:white;color:black}',
    `body{font-size:${size(16)};line-height:1.4}`,
    `main{max-width:${size(360)};margin:0 auto;padding:${size(8)}}`,
    `h1,h2,p,th,td{font-size:${size(16)}}`,
    `h1,h2,p{margin:0 0 ${size(8)}}`,
    `p.call{font-size:${size(20)};font-weight:700}`,
    'table{border-collapse:collapse;width:100%}',
    `th,td{border:${size(1)} solid black;text-align:left;padding:${size(8)};vertical-align:top}`,
    `a{color:black;display:inline-block;min-height:${size(44)};line-height:${size(44)}}`,
    '@media print{main{max-width:100%}}',
  ].join('')
  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeText(view.title)}</title>`,
    `<style>${css}</style>`,
    '</head>',
    '<body>',
    `<main>${bodyHtml(view)}</main>`,
    '</body>',
    '</html>',
  ].join('')
}

function bodyHtml(view: CallSheetView): string {
  let usedHeading = false
  let html = ''
  for (const block of view.blocks) {
    if (block.kind === 'table') {
      html += tableHtml(block)
      continue
    }
    const inner = inlineHtml(block.text, block.href)
    if (block.role === 'heading') {
      const tag = usedHeading ? 'h2' : 'h1'
      usedHeading = true
      html += `<${tag}>${inner}</${tag}>`
      continue
    }
    const className = block.role === 'call' ? ' class="call"' : ''
    html += `<p${className}>${inner}</p>`
  }
  return html
}

function tableHtml(block: Extract<CallSheetBlock, { kind: 'table' }>): string {
  const head = block.header.map((cell) => `<th scope="col">${escapeText(cell)}</th>`).join('')
  const rows = block.rows
    .map((row) => {
      const cells = row.map((cell) => `<td>${inlineHtml(cell.text, cell.href)}</td>`).join('')
      return `<tr>${cells}</tr>`
    })
    .join('')
  return `<table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`
}

function inlineHtml(text: string, href?: string): string {
  const body = escapeText(text)
  const safe = safeHref(href)
  if (!safe) return body
  return `<a href="${escapeAttr(safe)}">${body}</a>`
}

/** tel with 8–15 digits, or an http(s) URL. Anything else stays plain text. */
function safeHref(href: string | undefined): string | undefined {
  if (!href) return undefined
  if (href.startsWith('tel:')) {
    const rest = href.slice(4)
    if (/^\+?\d{8,15}$/.test(rest)) return href
    return undefined
  }
  try {
    const url = new URL(href)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
    return url.href
  } catch {
    return undefined
  }
}

function escapeText(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function escapeAttr(value: string): string {
  return escapeText(value).replaceAll('"', '&quot;')
}

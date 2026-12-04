/** Build a one-font PDF with absolute text positions. Offsets are computed so the xref is valid. */

export interface PdfText {
  text: string
  x: number
  y: number
}

export function textLayerPdf(pages: PdfText[][]): Uint8Array {
  return buildPdf(pages.map((lines) => textStream(lines)))
}

export function scannedPdf(): Uint8Array {
  return buildPdf(['0 0 0 rg\n0 0 612 792 re\nf'])
}

function textStream(lines: PdfText[]): string {
  const commands = ['BT', '/F1 12 Tf']
  for (const line of lines) {
    commands.push(`1 0 0 1 ${line.x} ${line.y} Tm ${pdfString(line.text)} Tj`)
  }
  commands.push('ET')
  return commands.join('\n')
}

function pdfString(value: string): string {
  return `(${value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')})`
}

function buildPdf(streams: string[]): Uint8Array {
  const pageCount = streams.length
  const fontId = 3 + pageCount * 2
  const bodies = new Map<number, string>()
  const pageIds: number[] = []
  const contentIds: number[] = []
  for (let index = 0; index < pageCount; index += 1) {
    pageIds.push(3 + index * 2)
    contentIds.push(4 + index * 2)
  }
  bodies.set(1, '<< /Type /Catalog /Pages 2 0 R >>')
  bodies.set(2, `<< /Type /Pages /Count ${pageCount} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>`)
  for (let index = 0; index < pageCount; index += 1) {
    const stream = streams[index] ?? ''
    const contentId = contentIds[index]
    const pageId = pageIds[index]
    if (contentId === undefined || pageId === undefined) continue
    bodies.set(contentId, `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`)
    bodies.set(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`,
    )
  }
  bodies.set(fontId, '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>')

  const parts: string[] = []
  let cursor = 0
  const offsets: number[] = []
  const push = (text: string) => {
    parts.push(text)
    cursor += Buffer.byteLength(text)
  }
  push('%PDF-1.4\n')
  for (let id = 1; id <= fontId; id += 1) {
    offsets[id] = cursor
    push(`${id} 0 obj\n${bodies.get(id) ?? ''}\nendobj\n`)
  }
  const xref = cursor
  push(`xref\n0 ${fontId + 1}\n`)
  push('0000000000 65535 f \n')
  for (let id = 1; id <= fontId; id += 1) {
    push(`${String(offsets[id] ?? 0).padStart(10, '0')} 00000 n \n`)
  }
  push(`trailer\n<< /Size ${fontId + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return new Uint8Array(Buffer.from(parts.join(''), 'binary'))
}

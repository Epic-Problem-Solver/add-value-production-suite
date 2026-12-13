import { readFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { callSheetView } from '../../src/callsheet/document'
import { phoneCallSheetHtml } from '../../src/export/callsheet-html'
import { callSheetFileName, callSheetHtmlName, callSheetZipName, personInitials } from '../../src/files/name'
import { createProject, type CallSheet, type Contact, type Element, type Project, type Scene } from '../../src/model'
import { callSheetPdf, callSheetZip } from '../../src/pdf/callsheet'

const fontBytes = new Uint8Array(readFileSync('src/pdf/script-latin-400.ttf'))
const crewPhone = '900-555-0142'
const castPhone = '900-555-0160'
const hospitalPhone = '900-555-0100'
const adaNote = 'Quiet cable only'
const crewNote = 'Crew secret'

function sample(forCast: boolean): { project: Project; sheet: CallSheet; people: Contact[] } {
  const project = createProject({ title: 'Barn', id: 'p1', timeZone: 'UTC', scheduleId: 'sch1' })
  const schedule = project.schedules[0]
  if (!schedule) throw new Error('missing schedule')
  project.company = 'North Farm'
  project.scenes = [scene('s1', { number: '1', heading: 'INT. BARN - DAY', elementIds: ['mae'], locationId: 'north' })]
  project.elements = [element('mae', 'MAE', 1)]
  project.departments = [{ id: 'cam', name: 'Camera', roles: ['1st AC'] }]
  project.contacts = [
    { contactId: 'ada', departmentId: 'cam', role: 'Lead', castElementId: 'mae' },
    { contactId: 'cam', departmentId: 'cam', role: '1st AC' },
  ]
  project.locations = [
    {
      id: 'north',
      name: 'North road',
      address: '1 Road',
      parking: 'Lot',
      scoutingNotes: '',
      hospital: { name: 'County', address: '2 Road', phone: hospitalPhone, source: 'manual' },
    },
  ]
  schedule.strips = [
    { kind: 'day', id: 'day1', label: 'Day 1', date: '2026-06-01' },
    { kind: 'scene', id: 'strip1', sceneId: 's1', dayId: 'day1' },
  ]
  const sheet: CallSheet = {
    id: 'cs1',
    dayId: 'day1',
    scheduleId: 'sch1',
    generalCall: '06:30',
    calls: [
      { contactId: 'ada', time: '07:00', privateNote: adaNote },
      { contactId: 'cam', time: '08:00', privateNote: crewNote },
    ],
    locationIds: ['north'],
    notes: [{ text: 'Bring the barn key' }],
    links: [{ label: 'Gate map', url: 'https://example.com/gate' }],
    forCast,
    weather: { summary: 'Sunny', high: '75 F', low: '55 F', fetchedAt: '2026-06-01T15:00:00.000Z', source: 'nws' },
  }
  const people: Contact[] = [
    { id: 'ada', name: 'Ada Lane', phone: castPhone, email: 'ada@example.com', notes: '', shareOnCallSheet: 'name-role-phone' },
    {
      id: 'cam',
      name: 'Cam Reed',
      phone: crewPhone,
      email: 'cam@example.com',
      notes: '',
      shareOnCallSheet: 'name-role-phone-email',
    },
  ]
  return { project, sheet, people }
}

function scene(id: string, overrides: Partial<Scene>): Scene {
  return {
    id,
    number: id,
    omitted: false,
    intExt: 'INT',
    set: '',
    timeOfDay: 'DAY',
    heading: '',
    lineStart: 1,
    lineEnd: 4,
    pageStart: 1,
    eighths: 8,
    synopsis: '',
    notes: '',
    elementIds: [],
    highlights: [],
    ...overrides,
  }
}

function element(id: string, name: string, castId?: number): Element {
  return {
    id,
    name,
    categoryIds: castId === undefined ? ['builtin-props'] : ['builtin-cast'],
    castId,
    notes: '',
    source: 'manual',
    status: 'accepted',
  }
}

function textOf(view: NonNullable<ReturnType<typeof callSheetView>>): string {
  return view.blocks
    .map((block) =>
      block.kind === 'text' ? block.text : block.rows.map((row) => row.map((cell) => cell.text).join(' ')).join('\n'),
    )
    .join('\n')
}

async function readPdf(bytes: Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: bytes.slice(), disableWorkerRendering: true }).promise
  const meta = await doc.getMetadata()
  const info = meta.info as { Title?: string; Author?: string }
  const words: string[] = []
  let callHeight = 0
  for (let number = 1; number <= doc.numPages; number += 1) {
    const page = await doc.getPage(number)
    const content = await page.getTextContent()
    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue
      words.push(item.str)
      if (item.str.includes('06:30')) callHeight = Math.max(callHeight, item.height)
    }
  }
  return { info, text: words.join('\n'), callHeight, width: (await doc.getPage(1)).getViewport({ scale: 1 }).width }
}

describe('call sheet names', () => {
  it('uses the day and initials, not the full name', () => {
    expect(personInitials('Ada Lane')).toBe('AL')
    expect(personInitials('Mary-Jane Watson')).toBe('MJW')
    expect(callSheetFileName('2026-12-12', 3, 'JD')).toBe('2026-12-12_Day03_CallSheet_JD.pdf')
    expect(callSheetFileName(undefined, 3)).toBe('Day03_CallSheet.pdf')
    expect(callSheetZipName('2026-12-12', 3)).toBe('2026-12-12_Day03_CallSheet.zip')
    expect(callSheetHtmlName('2026-12-12', 3)).toBe('2026-12-12_Day03_CallSheet.html')
    expect(callSheetHtmlName(undefined, 1)).toBe('Day01_CallSheet.html')
  })
})

describe('call sheet document', () => {
  it('hides crew phones and other private notes on a cast copy', () => {
    const { project, sheet, people } = sample(true)
    const shared = callSheetView(project, sheet, people)
    const ada = callSheetView(project, sheet, people, 'ada')
    const cam = callSheetView(project, sheet, people, 'cam')
    if (!shared || !ada || !cam) throw new Error('missing view')
    const sharedText = textOf(shared)
    const adaText = textOf(ada)
    const camText = textOf(cam)
    expect(shared.dayLabel).toBe('Day 1 of 1')
    expect(shared.date).toBe('2026-06-01')
    expect(sharedText).toContain(castPhone)
    expect(sharedText).not.toContain(crewPhone)
    expect(sharedText).toContain(hospitalPhone)
    expect(sharedText).toContain('cam@example.com')
    expect(sharedText).not.toContain('ada@example.com')
    expect(sharedText).not.toContain(adaNote)
    expect(sharedText).not.toContain(crewNote)
    expect(adaText).toContain('07:00')
    expect(adaText).toContain(adaNote)
    expect(adaText).not.toContain(crewNote)
    expect(adaText).not.toContain(crewPhone)
    expect(camText).toContain(crewNote)
    expect(camText).not.toContain(adaNote)
    expect(camText).not.toContain(crewPhone)
  })

  it('keeps a shared crew phone when For cast is off', () => {
    const { project, sheet, people } = sample(false)
    const shared = callSheetView(project, sheet, people)
    if (!shared) throw new Error('missing view')
    expect(textOf(shared)).toContain(crewPhone)
  })
})

describe('phone call sheet HTML', () => {
  it('hides crew phones and keeps tap links inside one file', () => {
    const { project, sheet, people } = sample(true)
    const location = project.locations[0]
    if (!location) throw new Error('missing location')
    location.lat = 44.1
    location.lon = -72.2
    sheet.links.push({ label: 'Bad', url: 'javascript:alert(1)' })
    sheet.notes.push({ text: '<script>alert(1)</script>' })
    const view = callSheetView(project, sheet, people)
    if (!view) throw new Error('missing view')
    const html = phoneCallSheetHtml(view)
    expect(html).toContain('Day 1 of 1')
    expect(html).toContain('<h1>')
    expect(html).toContain('<th scope="col">')
    expect(html).not.toContain(crewPhone)
    expect(html).not.toContain('href="tel:9005550142"')
    expect(html).toContain('href="tel:9005550160"')
    expect(html).toContain('href="tel:9005550100"')
    expect(html).toContain('href="https://www.openstreetmap.org/?mlat=44.1&amp;mlon=-72.2#map=16/44.1/-72.2"')
    expect(html).toContain('href="https://example.com/gate"')
    expect(html).toContain('javascript:alert(1)')
    expect(html).not.toContain('href="javascript:')
    expect(html).toContain('&lt;script&gt;')
    expect(html.toLowerCase()).not.toContain('<script')
    expect(html.toLowerCase()).not.toContain('<img')
    expect(html.toLowerCase()).not.toContain('<link')
    expect(html).not.toContain('url(')
    expect(html).not.toContain('@import')
    expect(new TextEncoder().encode(html).byteLength).toBeLessThan(300 * 1024)
  })

  it('links a shared crew phone when For cast is off', () => {
    const { project, sheet, people } = sample(false)
    const view = callSheetView(project, sheet, people)
    if (!view) throw new Error('missing view')
    const html = phoneCallSheetHtml(view)
    expect(html).toContain('href="tel:9005550142"')
  })
})

describe('call sheet PDF', () => {
  it('embeds the forecast, hides crew phones, and leaves the user name out', async () => {
    const { project, sheet, people } = sample(true)
    const bytes = await callSheetPdf(project, sheet, people, fontBytes)
    const pdf = await readPdf(bytes)
    expect(pdf.info.Title).toBe('Barn')
    expect(pdf.info.Author).toBe('North Farm')
    expect(pdf.text).toContain('Day 1 of 1')
    expect(pdf.text).toContain('Page 1 of 1')
    expect(pdf.text).toContain('Sunny')
    expect(pdf.text).toContain(hospitalPhone)
    expect(pdf.text).toContain(castPhone)
    expect(pdf.text).not.toContain(crewPhone)
    expect(pdf.text).not.toContain(adaNote)
    expect(pdf.callHeight).toBeGreaterThan(14)
    expect(pdf.width).toBeCloseTo(8.5 * 72, 0)
    expect(hidesUser(bytes)).toBe(true)

    const zip = unzipSync(await callSheetZip(project, sheet, people, fontBytes))
    const adaName = '2026-06-01_Day01_CallSheet_AL.pdf'
    const camName = '2026-06-01_Day01_CallSheet_CR.pdf'
    const adaBytes = zip[adaName]
    const camBytes = zip[camName]
    if (!adaBytes || !camBytes) throw new Error('missing personal pdf')
    const adaPdf = await readPdf(adaBytes)
    const camPdf = await readPdf(camBytes)
    expect(adaPdf.text).toContain(adaNote)
    expect(adaPdf.text).not.toContain(crewNote)
    expect(adaPdf.text).not.toContain(crewPhone)
    expect(camPdf.text).toContain(crewNote)
    expect(camPdf.text).not.toContain(adaNote)
    expect(camPdf.text).not.toContain(crewPhone)
    expect(adaPdf.info.Title).toBe('Barn')
  })

  it('uses A4 when the project asks for it', async () => {
    const { project, sheet, people } = sample(true)
    project.settings.paper = 'a4'
    const pdf = await readPdf(await callSheetPdf(project, sheet, people, fontBytes))
    expect(pdf.width).toBeCloseTo(8.27 * 72, 0)
  })
})

function hidesUser(bytes: Uint8Array): boolean {
  const username = userInfo().username
  if (username.trim().length < 3) return true
  const known = 'Barn North Farm Ada Lane Cam Reed'
  if (known.toLowerCase().includes(username.toLowerCase())) return true
  const raw = Buffer.from(bytes).toString('latin1')
  const utf16le = Buffer.from(username, 'utf16le').toString('latin1')
  const utf16be = Buffer.from(swap16(Buffer.from(username, 'utf16le'))).toString('latin1')
  return !raw.includes(username) && !raw.includes(utf16le) && !raw.includes(utf16be)
}

function swap16(buffer: Buffer): Buffer {
  const out = Buffer.alloc(buffer.length)
  for (let index = 0; index + 1 < buffer.length; index += 2) {
    out[index] = buffer[index + 1] ?? 0
    out[index + 1] = buffer[index] ?? 0
  }
  return out
}

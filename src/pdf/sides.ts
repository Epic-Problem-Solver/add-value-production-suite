import type { PDFDocument, PDFFont, PDFPage, RGB } from 'pdf-lib'
import {
  episodeById,
  episodeLabel,
  formatSceneCode,
  type Element,
  type Episode,
  type Project,
  type Scene,
} from '../model'
import { layoutLines, type LayoutKind, type LayoutLine } from '../paginate/liner'
import { profileForPaper } from '../paginate/profiles'
import { revisionColorLabel } from '../script/revisions'
import { castOnScene } from '../schedule/cast'
import { shootDays } from '../schedule/days'
import type { PdfRun } from './engine'
import { printTokens } from './print-tokens'

// Same page geometry as src/pdf/script.ts. Duplicated so the script PDF keeps its own page map.
const point = 72
const charWidth = 0.1 * point
const topMargin = 1 * point
const rightMargin = 1 * point
const pageNumberTop = 0.5 * point
const sceneNumberX = 0.5 * point
const notShooting = 'NOT SHOOTING'
const fixedDate = new Date(Date.UTC(2026, 0, 1))

const pageSize = {
  letter: { width: 8.5 * point, height: 11 * point },
  a4: { width: 8.27 * point, height: 11.7 * point },
}

const feed: Record<LayoutKind, number> = {
  scene_heading: 1.5 * point,
  action: 1.5 * point,
  character: 3.5 * point,
  parenthetical: 3 * point,
  dialogue: 2.5 * point,
  transition: 0,
  blank: 1.5 * point,
}

export type SidesPick =
  | { kind: 'day'; dayId: string }
  | { kind: 'scenes'; sceneIds: readonly string[] }
  | { kind: 'set'; set: string }
  | { kind: 'character'; elementId: string }
  | { kind: 'episode'; episodeId: string }

export interface SidesStrike {
  x1: number
  y1: number
  x2: number
  y2: number
  labelX: number
  labelY: number
}

export interface SidesPagePlan {
  /** 0 is the cover. A script page keeps its script page number. */
  scriptPage: number
  width: number
  height: number
  runs: PdfRun[]
  strikes: SidesStrike[]
}

export class MissingPdfPageError extends Error {
  readonly page: number

  constructor(page: number) {
    super('missing-pdf-page')
    this.name = 'MissingPdfPageError'
    this.page = page
  }
}

export function sideSets(project: Project): string[] {
  const seen = new Set<string>()
  const sets: string[] = []
  for (const scene of project.scenes) {
    if (scene.omitted) continue
    const set = scene.set.trim()
    const key = set.toLowerCase()
    if (!set || seen.has(key)) continue
    seen.add(key)
    sets.push(set)
  }
  return sets
}

export function sideCharacters(project: Project): (Element & { castId: number })[] {
  return project.elements
    .filter((element): element is Element & { castId: number } => element.castId !== undefined)
    .sort((left, right) => left.castId - right.castId || left.name.localeCompare(right.name))
}

/** Scenes the sides packet prints, in script order. A day, set, or character skips omitted scenes. */
export function chosenScenes(project: Project, pick: SidesPick): Scene[] {
  const wanted = new Set(idsFor(project, pick))
  return project.scenes.filter((scene) => wanted.has(scene.id) && (pick.kind === 'scenes' || !scene.omitted))
}

export function coverLine(project: Project, pick: SidesPick, scenes: readonly Scene[]): string {
  const numbers = scenes.map((scene) => formatSceneCode(project, scene)).join(', ')
  if (pick.kind === 'day') {
    const label = shootDays(project).find((day) => day.dayId === pick.dayId)?.label ?? ''
    return label ? `${label}  ${numbers}` : numbers
  }
  if (pick.kind === 'episode') {
    const ep = episodeById(project, pick.episodeId)
    const label = ep ? episodeLabel(ep) : ''
    return label ? `${label}  ${numbers}` : numbers
  }
  if (pick.kind === 'character') {
    const name = project.elements.find((element) => element.id === pick.elementId)?.name.trim() ?? ''
    return name ? `${name}  ${numbers}` : numbers
  }
  if (pick.kind === 'set') {
    const set = pick.set.trim()
    return set ? `${set}  ${numbers}` : numbers
  }
  return numbers
}

function buildScriptPages(
  fountain: string,
  allScenes: readonly Scene[],
  chosen: readonly Scene[],
  paper: Project['settings']['paper'],
  episodeHeader?: string,
): SidesPagePlan[] {
  if (!fountain.trim() || chosen.length === 0) return []
  const chosenIndexes = new Set(chosen.map((scene) => allScenes.indexOf(scene)).filter((idx) => idx >= 0))
  if (chosenIndexes.size === 0) return []
  const profile = profileForPaper(paper)
  const lines = layoutLines(fountain, profile)
  const size = pageSize[profile.id]
  const pages: SidesPagePlan[] = []
  for (let start = 0; start < lines.length; start += profile.linesPerPage) {
    const slice = lines.slice(start, start + profile.linesPerPage)
    if (!slice.some((line) => chosenIndexes.has(line.sceneIndex))) continue
    const scriptPage = Math.floor(start / profile.linesPerPage) + 1
    const runs: PdfRun[] = []
    if (episodeHeader) {
      runs.push({
        text: episodeHeader,
        x: sceneNumberX,
        y: size.height - pageNumberTop,
        size: printTokens.bodyPt,
      })
    }
    if (scriptPage > 1) runs.push(pageNumberRun(scriptPage, size.width, size.height))
    const strikes: SidesStrike[] = []
    let strikeStart: number | null = null
    let strikeEnd = 0
    const flush = () => {
      if (strikeStart === null) return
      strikes.push(strikeFor(strikeStart, strikeEnd, size.width, size.height))
      strikeStart = null
    }
    slice.forEach((line, index) => {
      const on = chosenIndexes.has(line.sceneIndex)
      if (!on) {
        if (strikeStart === null) strikeStart = index
        strikeEnd = index
        return
      }
      flush()
      pushLine(runs, lines, start + index, line, index, size.width, size.height, allScenes)
    })
    flush()
    pages.push({ scriptPage, width: size.width, height: size.height, runs, strikes })
  }
  return pages
}

function episodeHeaderStamp(episode: Episode): string {
  const rev = episode.script?.revisionColor ? ` · ${revisionColorLabel(episode.script.revisionColor).toUpperCase()}` : ''
  return `EP ${episode.code}${rev}`
}

/** Fountain, FDX, and text sides. Pages with no chosen scene are left out. Supports multi-episode cross-boarded packets. */
export function sidesPlan(project: Project, pick: SidesPick): SidesPagePlan[] {
  const chosen = chosenScenes(project, pick)
  if (chosen.length === 0) return []
  const profile = profileForPaper(project.settings.paper)
  const size = pageSize[profile.id]

  const hasEpisodicScenes =
    (project.episodes?.length ?? 0) > 0 && chosen.some((scene) => Boolean(scene.episodeId))

  if (hasEpisodicScenes) {
    const episodeOrder: string[] = []
    const byEpisode = new Map<string, Scene[]>()
    for (const scene of chosen) {
      if (!scene.episodeId) continue
      const existing = byEpisode.get(scene.episodeId)
      if (existing) existing.push(scene)
      else {
        episodeOrder.push(scene.episodeId)
        byEpisode.set(scene.episodeId, [scene])
      }
    }
    const pages: SidesPagePlan[] = []
    for (const epId of episodeOrder) {
      const ep = episodeById(project, epId)
      const epScript = ep?.script
      if (!ep || !epScript || epScript.source === 'pdf' || !epScript.fountain.trim()) continue
      const epAllScenes = project.scenes.filter((scene) => scene.episodeId === epId)
      const epChosen = byEpisode.get(epId) ?? []
      pages.push(
        ...buildScriptPages(
          epScript.fountain,
          epAllScenes,
          epChosen,
          project.settings.paper,
          episodeHeaderStamp(ep),
        ),
      )
    }
    if (pages.length === 0) return []
    return [coverPage(coverLine(project, pick, chosen), size.width, size.height), ...pages]
  }

  const script = project.script
  if (!script || script.source === 'pdf' || !script.fountain.trim()) return []
  const pages = buildScriptPages(script.fountain, project.scenes, chosen, project.settings.paper)
  if (pages.length === 0) return []
  return [coverPage(coverLine(project, pick, chosen), size.width, size.height), ...pages]
}

export async function sidesPdf(
  project: Project,
  pick: SidesPick,
  fontBytes: Uint8Array,
  original?: Uint8Array,
): Promise<Uint8Array> {
  if (project.script?.source === 'pdf') return renderOriginal(project, pick, fontBytes, original)
  const pages = sidesPlan(project, pick)
  if (pages.length === 0) throw new Error('Nothing to print.')
  return drawPages(project, pages, fontBytes)
}

function idsFor(project: Project, pick: SidesPick): string[] {
  if (pick.kind === 'scenes') return [...pick.sceneIds]
  if (pick.kind === 'day') {
    const day = shootDays(project).find((item) => item.dayId === pick.dayId)
    if (!day) return []
    return day.items.filter((item) => item.kind === 'scene').map((item) => item.sceneId)
  }
  if (pick.kind === 'episode') {
    return project.scenes
      .filter((scene) => !scene.omitted && scene.episodeId === pick.episodeId)
      .map((scene) => scene.id)
  }
  if (pick.kind === 'set') {
    const key = pick.set.trim().toLowerCase()
    return project.scenes
      .filter((scene) => !scene.omitted && scene.set.trim().toLowerCase() === key)
      .map((scene) => scene.id)
  }
  return project.scenes
    .filter((scene) => !scene.omitted && castOnScene(project, scene).some((person) => person.id === pick.elementId))
    .map((scene) => scene.id)
}

function pushLine(
  runs: PdfRun[],
  lines: readonly LayoutLine[],
  absolute: number,
  line: LayoutLine,
  index: number,
  pageWidth: number,
  pageHeight: number,
  scenes: readonly Scene[],
) {
  const y = baseline(index, pageHeight)
  if (line.text) runs.push({ text: line.text, x: xFor(line, pageWidth), y, size: printTokens.bodyPt })
  const number = scenes[line.sceneIndex]?.number
  if (number && isHeadingStart(lines, absolute)) {
    runs.push({ text: number, x: sceneNumberX, y, size: printTokens.bodyPt })
  }
}

function coverPage(text: string, width: number, height: number): SidesPagePlan {
  return {
    scriptPage: 0,
    width,
    height,
    runs: [{ text, x: 1.5 * point, y: baseline(0, height), size: printTokens.bodyPt }],
    strikes: [],
  }
}

function strikeFor(start: number, end: number, pageWidth: number, pageHeight: number): SidesStrike {
  const top = baseline(start, pageHeight) + printTokens.linePt
  const bottom = baseline(end, pageHeight)
  const x1 = sceneNumberX
  const x2 = pageWidth - rightMargin
  const labelX = (pageWidth - notShooting.length * charWidth) / 2
  const labelY = (top + bottom) / 2 - printTokens.bodyPt / 2
  return { x1, y1: top, x2, y2: bottom, labelX, labelY }
}

function baseline(lineIndex: number, pageHeight: number): number {
  return pageHeight - topMargin - (lineIndex + 1) * printTokens.linePt
}

function xFor(line: LayoutLine, pageWidth: number): number {
  if (line.kind === 'transition') return pageWidth - rightMargin - line.text.length * charWidth
  return feed[line.kind]
}

function isHeadingStart(lines: readonly LayoutLine[], index: number): boolean {
  const line = lines[index]
  if (!line || line.kind !== 'scene_heading') return false
  const previous = lines[index - 1]
  return !previous || previous.sceneIndex !== line.sceneIndex
}

function pageNumberRun(pageNumber: number, pageWidth: number, pageHeight: number): PdfRun {
  const text = String(pageNumber)
  return {
    text,
    x: pageWidth - rightMargin - text.length * charWidth,
    y: pageHeight - pageNumberTop - printTokens.linePt,
    size: printTokens.bodyPt,
  }
}

function listedPage(chosen: readonly Scene[]): number {
  return chosen.find((scene) => scene.pageStart >= 1)?.pageStart ?? 1
}

async function renderOriginal(
  project: Project,
  pick: SidesPick,
  fontBytes: Uint8Array,
  original: Uint8Array | undefined,
): Promise<Uint8Array> {
  const chosen = chosenScenes(project, pick)
  if (!original) throw new MissingPdfPageError(listedPage(chosen))
  const { PDFDocument } = await import('pdf-lib')
  const source = await PDFDocument.load(original.slice())
  const pageCount = source.getPageCount()
  const tooFar = chosen.find((scene) => scene.pageStart > pageCount)
  if (tooFar) throw new MissingPdfPageError(tooFar.pageStart)
  if (chosen.some((scene) => scene.pageStart < 1)) throw new MissingPdfPageError(1)
  const included = includedPages(project.scenes, chosen, pageCount)
  const first = included[0]
  if (!first) throw new MissingPdfPageError(listedPage(chosen))
  const sample = source.getPage(first - 1)
  const size = sample.getSize()
  const { pdfDoc, font, color } = await openDoc(project, fontBytes)
  const cover = coverPage(coverLine(project, pick, chosen), size.width, size.height)
  paintPage(pdfDoc.addPage([cover.width, cover.height]), cover.runs, cover.strikes, font, color)
  const copied = await pdfDoc.copyPages(source, included.map((page) => page - 1))
  copied.forEach((page, index) => {
    pdfDoc.addPage(page)
    const pageNumber = included[index]
    if (!pageNumber) return
    const box = page.getSize()
    const strikes = bandsFor(project.scenes, chosen, pageNumber, pageCount, box.width, box.height)
    paintPage(page, [], strikes, font, color)
  })
  return pdfDoc.save()
}

function includedPages(scenes: readonly Scene[], chosen: readonly Scene[], pageCount: number): number[] {
  const pages = new Set<number>()
  for (const scene of chosen) {
    for (const page of pagesOf(scene, scenes, pageCount)) pages.add(page)
  }
  return [...pages].sort((left, right) => left - right)
}

function pagesOf(scene: Scene, scenes: readonly Scene[], pageCount: number): number[] {
  const index = scenes.indexOf(scene)
  const start = scene.pageStart
  if (start < 1 || start > pageCount || index < 0) return []
  const next = scenes[index + 1]
  const end = next ? Math.min(pageCount, Math.max(start, next.pageStart - 1)) : pageCount
  const pages: number[] = []
  for (let page = start; page <= end; page += 1) pages.push(page)
  return pages
}

function bandsFor(
  scenes: readonly Scene[],
  chosen: readonly Scene[],
  pageNumber: number,
  pageCount: number,
  width: number,
  height: number,
): SidesStrike[] {
  const onPage = scenes.filter((scene) => pagesOf(scene, scenes, pageCount).includes(pageNumber))
  if (onPage.length === 0) return []
  const chosenIds = new Set(chosen.map((scene) => scene.id))
  const top = height - topMargin
  const bottom = topMargin
  const band = (top - bottom) / onPage.length
  const strikes: SidesStrike[] = []
  onPage.forEach((scene, index) => {
    if (chosenIds.has(scene.id)) return
    const yTop = top - index * band
    const yBottom = yTop - band
    const labelX = (width - notShooting.length * charWidth) / 2
    const labelY = (yTop + yBottom) / 2 - printTokens.bodyPt / 2
    strikes.push({
      x1: sceneNumberX,
      y1: yTop,
      x2: width - rightMargin,
      y2: yBottom,
      labelX,
      labelY,
    })
  })
  return strikes
}

async function drawPages(project: Project, pages: readonly SidesPagePlan[], fontBytes: Uint8Array): Promise<Uint8Array> {
  const { pdfDoc, font, color } = await openDoc(project, fontBytes)
  for (const plan of pages) {
    paintPage(pdfDoc.addPage([plan.width, plan.height]), plan.runs, plan.strikes, font, color)
  }
  return pdfDoc.save()
}

async function openDoc(project: Project, fontBytes: Uint8Array) {
  const { PDFDocument, rgb } = await import('pdf-lib')
  const pdfDoc = await PDFDocument.create()
  const font = await embed(pdfDoc, fontBytes)
  const [red, green, blue] = channels(printTokens.ink)
  const color = rgb(red, green, blue)
  stamp(pdfDoc, project)
  return { pdfDoc, font, color }
}

function stamp(pdfDoc: PDFDocument, project: Project) {
  pdfDoc.setTitle(project.title)
  pdfDoc.setProducer('Add Value Production Suite')
  pdfDoc.setCreator('Add Value Production Suite')
  pdfDoc.setCreationDate(fixedDate)
  pdfDoc.setModificationDate(fixedDate)
  const author = project.company?.trim()
  if (author) pdfDoc.setAuthor(author)
}

function paintPage(
  page: PDFPage,
  runs: readonly PdfRun[],
  strikes: readonly SidesStrike[],
  font: PDFFont,
  color: RGB,
) {
  for (const run of runs) page.drawText(run.text, { x: run.x, y: run.y, size: run.size, font, color })
  for (const strike of strikes) {
    page.drawLine({
      start: { x: strike.x1, y: strike.y1 },
      end: { x: strike.x2, y: strike.y2 },
      thickness: 1,
      color,
    })
    page.drawText(notShooting, { x: strike.labelX, y: strike.labelY, size: printTokens.bodyPt, font, color })
  }
}

async function embed(pdfDoc: PDFDocument, fontBytes: Uint8Array) {
  const loaded = (await import('@pdf-lib/fontkit')) as unknown as {
    default: Parameters<typeof pdfDoc.registerFontkit>[0]
  }
  pdfDoc.registerFontkit(loaded.default)
  return pdfDoc.embedFont(Uint8Array.from(fontBytes), { subset: true })
}

function channels(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace('#', ''), 16)
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255]
}

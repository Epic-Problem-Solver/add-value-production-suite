import { useMemo, useRef, useState } from 'react'
import { saveScheduleCsv } from '../export/schedule-csv'
import type { Project } from '../model'
import { breakdownPdf, type BreakdownKind } from '../pdf/breakdown'
import { saveSchedulePdf } from '../pdf/save-schedule'
import { scheduleReportPdf } from '../pdf/schedule-report'
import { loadScriptFont } from '../pdf/script'
import { saveReportFile } from '../pdf/save-report'
import type { ScheduleReportKind } from '../schedule/reports'
import { copy } from './copy'
import { setExporting as markExporting } from './update'

const breakdownReports = [
  ['sheets', 'Breakdown sheets', 'Scene-by-scene sheets with tagged elements', copy.exportBreakdownSheets],
  ['summary', 'Breakdown summary', 'Counts and category overview across scenes', copy.exportBreakdownSummary],
  ['elements', 'Element list', 'Grouped inventory by breakdown category', copy.exportElementList],
  ['characters', 'Character list', 'Speaking roles and scene appearances', copy.exportCharacterList],
] as const

const scheduleGroups: readonly {
  kind: ScheduleReportKind
  title: string
  detail: string
  pdfLabel: string
  csvLabel: string
}[] = [
  {
    kind: 'one-liner',
    title: 'One-liner',
    detail: 'Compact shoot order with scene headings and page counts',
    pdfLabel: copy.exportOneLinerPdf,
    csvLabel: copy.exportOneLinerCsv,
  },
  {
    kind: 'shooting-schedule',
    title: 'Shooting schedule',
    detail: 'Full day-by-day stripboard breakdown for crew',
    pdfLabel: copy.exportShootingSchedulePdf,
    csvLabel: copy.exportShootingScheduleCsv,
  },
  {
    kind: 'dood',
    title: 'Day Out of Days (DOOD)',
    detail: 'Cast work, hold, and travel grid across shoot days',
    pdfLabel: copy.exportDoodPdf,
    csvLabel: copy.exportDoodCsv,
  },
]

export function Reports({ project }: { project: Project | undefined }) {
  const busy = useRef(false)
  const [holding, setHolding] = useState(false)
  const [status, setStatus] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [sceneId, setSceneId] = useState('')

  const activeCategoryId =
    project && categoryId && project.categories.some((category) => category.id === categoryId) ? categoryId : ''
  const activeSceneId =
    project && sceneId && project.scenes.some((scene) => scene.id === sceneId) ? sceneId : ''

  const scopeStats = useMemo(() => {
    if (!project) return { scenes: 0, totalScenes: 0, elements: 0 }
    const matchingScenes = activeSceneId
      ? project.scenes.filter((scene) => scene.id === activeSceneId)
      : project.scenes.filter((scene) => !scene.omitted)
    const sceneElementIds = new Set<string>()
    for (const scene of matchingScenes) {
      for (const id of scene.elementIds) sceneElementIds.add(id)
      for (const highlight of scene.highlights) {
        if (!highlight.lost) sceneElementIds.add(highlight.elementId)
      }
    }
    const matchingElements = project.elements.filter((element) => {
      if (activeCategoryId && !element.categoryIds.includes(activeCategoryId)) return false
      if (activeSceneId && !sceneElementIds.has(element.id)) return false
      return true
    })
    return {
      scenes: matchingScenes.length,
      totalScenes: project.scenes.filter((scene) => !scene.omitted).length,
      elements: matchingElements.length,
    }
  }, [activeCategoryId, activeSceneId, project])

  async function onExport(kind: BreakdownKind) {
    if (!project || project.scenes.length === 0 || busy.current) return
    busy.current = true
    setHolding(true)
    setStatus('')
    markExporting(true)
    const timer = window.setTimeout(() => setStatus(copy.buildingPdf), 1000)
    try {
      const bytes = await breakdownPdf(
        project,
        kind,
        { categoryId: activeCategoryId || undefined, sceneId: activeSceneId || undefined },
        await loadScriptFont(),
      )
      await saveReportFile(bytes, project.title, kind)
    } catch {
      setStatus(copy.pdfFailed)
    } finally {
      window.clearTimeout(timer)
      busy.current = false
      setHolding(false)
      markExporting(false)
      setStatus((current) => (current === copy.buildingPdf ? '' : current))
    }
  }

  async function onSchedule(kind: ScheduleReportKind, format: 'pdf' | 'csv') {
    if (!project || project.scenes.length === 0 || busy.current) return
    busy.current = true
    setHolding(true)
    setStatus('')
    markExporting(true)
    const timer = format === 'pdf' ? window.setTimeout(() => setStatus(copy.buildingPdf), 1000) : 0
    try {
      const saved =
        format === 'pdf'
          ? await saveSchedulePdf(await scheduleReportPdf(project, kind, await loadScriptFont()), project.title, kind)
          : await saveScheduleCsv(project, kind)
      if (saved === 'saved' && kind === 'one-liner') setStatus(copy.oneLinerSaved)
    } catch {
      if (format === 'pdf') setStatus(copy.pdfFailed)
    } finally {
      if (timer) window.clearTimeout(timer)
      busy.current = false
      setHolding(false)
      markExporting(false)
      setStatus((current) => (current === copy.buildingPdf ? '' : current))
    }
  }

  if (!project || project.scenes.length === 0) {
    return (
      <section className="report-form">
        <div className="guided-empty-card">
          <p>{copy.reportsEmpty}</p>
          <a className="button-link primary" href="#/stripboard">
            {copy.openStripboard}
          </a>
        </div>
      </section>
    )
  }

  const isFiltered = activeCategoryId !== '' || activeSceneId !== ''

  return (
    <section className="report-form">
      <div className="reports-grid">
        <div className="ui-card">
          <div className="ui-card-head">
            <h2>{copy.reportsBreakdownHeading}</h2>
            <span className={isFiltered ? 'meta-pill meta-pill-accent' : 'meta-pill'}>
              {scopeStats.scenes === 1 ? '1 scene' : `${scopeStats.scenes} scenes`} ·{' '}
              {scopeStats.elements === 1 ? '1 element' : `${scopeStats.elements} elements`}
            </span>
          </div>

          <div className="ui-row-flex" role="group" aria-label="Breakdown report scope">
            <select
              className="ui-select-pill"
              aria-label={copy.categoriesHeading}
              value={activeCategoryId}
              onChange={(event) => setCategoryId(event.target.value)}
            >
              <option value="">All categories</option>
              {project.categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
            <select
              className="ui-select-pill"
              aria-label={copy.sceneNumber}
              value={activeSceneId}
              onChange={(event) => setSceneId(event.target.value)}
            >
              <option value="">All scenes</option>
              {project.scenes.map((scene) => (
                <option key={scene.id} value={scene.id}>
                  {scene.omitted ? `Sc. ${scene.number} (${copy.omitted})` : `Sc. ${scene.number} — ${scene.heading}`}
                </option>
              ))}
            </select>
            {isFiltered ? (
              <button
                type="button"
                className="ui-chip-btn"
                onClick={() => {
                  setCategoryId('')
                  setSceneId('')
                }}
              >
                Reset
              </button>
            ) : null}
          </div>

          <div className="setlog-card-list">
            {breakdownReports.map(([kind, title, detail, label], index) => (
              <div key={kind} className="ui-compact-row">
                <div className="ui-compact-row-head">
                  <div className="ui-prop-item">
                    <strong>{title}</strong>
                    <span className="ui-inline-label-muted">{detail}</span>
                  </div>
                  <button
                    type="button"
                    className={index === 0 ? 'primary' : 'ui-pill-btn'}
                    disabled={holding}
                    onClick={() => void onExport(kind)}
                  >
                    {label}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="ui-card">
          <div className="ui-card-head">
            <h2>{copy.reportsScheduleHeading}</h2>
            <span className="meta-pill">
              {scopeStats.totalScenes === 1 ? '1 scene' : `${scopeStats.totalScenes} scenes`}
            </span>
          </div>

          <div className="setlog-card-list">
            {scheduleGroups.map((group) => (
              <div key={group.kind} className="ui-compact-row">
                <div className="ui-compact-row-head">
                  <div className="ui-prop-item">
                    <strong>{group.title}</strong>
                    <span className="ui-inline-label-muted">{group.detail}</span>
                  </div>
                  <div className="ui-chip-bar">
                    <button
                      type="button"
                      className="ui-pill-btn"
                      data-tone="accent"
                      aria-label={group.pdfLabel}
                      disabled={holding}
                      onClick={() => void onSchedule(group.kind, 'pdf')}
                    >
                      PDF
                    </button>
                    <button
                      type="button"
                      className="ui-pill-btn"
                      aria-label={group.csvLabel}
                      disabled={holding}
                      onClick={() => void onSchedule(group.kind, 'csv')}
                    >
                      CSV
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <p role="status" className="help">{status}</p>
    </section>
  )
}

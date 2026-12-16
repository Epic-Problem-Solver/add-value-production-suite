import { useRef, useState } from 'react'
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

const kinds = [
  ['sheets', copy.exportBreakdownSheets],
  ['summary', copy.exportBreakdownSummary],
  ['elements', copy.exportElementList],
  ['characters', copy.exportCharacterList],
] as const

const scheduleExports = [
  ['one-liner', 'pdf', copy.exportOneLinerPdf],
  ['one-liner', 'csv', copy.exportOneLinerCsv],
  ['shooting-schedule', 'pdf', copy.exportShootingSchedulePdf],
  ['shooting-schedule', 'csv', copy.exportShootingScheduleCsv],
  ['dood', 'pdf', copy.exportDoodPdf],
  ['dood', 'csv', copy.exportDoodCsv],
] as const

export function Reports({ project }: { project: Project | undefined }) {
  const busy = useRef(false)
  const [holding, setHolding] = useState(false)
  const [status, setStatus] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [sceneId, setSceneId] = useState('')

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
        { categoryId: categoryId || undefined, sceneId: sceneId || undefined },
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

  return (
    <section className="report-form">
      <div className="reports-grid">
        <div className="ui-card">
          <div className="ui-card-head">
            <h2>{copy.reportsBreakdownHeading}</h2>
          </div>
          <div className="field-grid-2">
            <label>
              {copy.categoriesHeading}
              <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
                <option value="">{copy.categoriesHeading}</option>
                {project.categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {copy.sceneNumber}
              <select value={sceneId} onChange={(event) => setSceneId(event.target.value)}>
                <option value="">{copy.sceneNumber}</option>
                {project.scenes.map((scene) => (
                  <option key={scene.id} value={scene.id}>
                    {scene.omitted ? `${scene.number} ${copy.omitted}` : scene.number}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="reports-button-grid">
            {kinds.map(([kind, label], index) => (
              <button
                key={kind}
                type="button"
                className={index === 0 ? 'primary' : undefined}
                disabled={holding}
                onClick={() => void onExport(kind)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="ui-card">
          <div className="ui-card-head">
            <h2>{copy.reportsScheduleHeading}</h2>
          </div>
          <div className="reports-button-grid">
            {scheduleExports.map(([kind, format, label]) => (
              <button
                key={`${kind}-${format}`}
                type="button"
                className={format === 'pdf' ? 'primary' : undefined}
                disabled={holding}
                onClick={() => void onSchedule(kind, format)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <p role="status" className="help">{status}</p>
    </section>
  )
}

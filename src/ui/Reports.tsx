import { useRef, useState } from 'react'
import type { Project } from '../model'
import { breakdownPdf, type BreakdownKind } from '../pdf/breakdown'
import { loadScriptFont } from '../pdf/script'
import { saveReportFile } from '../pdf/save-report'
import { copy } from './copy'
import { setExporting as markExporting } from './update'

const kinds = [
  ['sheets', copy.exportBreakdownSheets],
  ['summary', copy.exportBreakdownSummary],
  ['elements', copy.exportElementList],
  ['characters', copy.exportCharacterList],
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

  if (!project || project.scenes.length === 0) {
    return (
      <section className="report-form">
        <p>{copy.reportsEmpty}</p>
        <a href="#/stripboard">{copy.openStripboard}</a>
      </section>
    )
  }

  return (
    <section className="report-form">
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
      {kinds.map(([kind, label]) => (
        <button key={kind} type="button" disabled={holding} onClick={() => void onExport(kind)}>
          {label}
        </button>
      ))}
      <p role="status">{status}</p>
    </section>
  )
}

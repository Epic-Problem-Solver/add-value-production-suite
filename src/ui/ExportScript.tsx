import { useMemo, useRef, useState } from 'react'
import { saveFdxFile, saveFountainFile } from '../export/script'
import { paginate } from '../paginate/paginate'
import { loadScriptFont, paperProfile, scriptPdf } from '../pdf/script'
import { saveScriptFile } from '../pdf/save-script'
import type { Project } from '../model'
import { resolveProjectRevision, revisionColorLabel } from '../script/revisions'
import { copy } from './copy'
import { setExporting as markExporting } from './update'

export function ExportScript({ project }: { project: Project }) {
  const busy = useRef(false)
  const [holding, setHolding] = useState(false)
  const profile = paperProfile(project.settings.paper)
  const hasScript = project.script !== null && project.script.fountain.trim().length > 0
  const ready = project.script !== null && paginate(project.script.fountain, profile).pageCount > 0
  const revision = useMemo(() => resolveProjectRevision(project), [project])
  const hasRevisedPages = Boolean(
    ready && revision.baselineSnapshot && revision.comparison && revision.comparison.changedPages.length > 0,
  )

  async function runExport(action: () => Promise<unknown>) {
    if (!project.script || busy.current) return
    busy.current = true
    setHolding(true)
    markExporting(true)
    try {
      await action()
    } catch {
      // The project stays as it is. A failed save leaves the file unwritten.
    } finally {
      busy.current = false
      setHolding(false)
      markExporting(false)
    }
  }

  function onExportPdf() {
    if (!project.script || !ready) return
    const fountain = project.script.fountain
    const changedLines = revision.comparison?.changedLines
    const revisionHeader = revision.header
    void runExport(async () => {
      const bytes = await scriptPdf({
        fountain,
        paper: project.settings.paper,
        title: project.title,
        author: project.company,
        sceneNumbers: project.scenes.map((scene) => scene.number),
        fontBytes: await loadScriptFont(),
        ...(changedLines ? { changedLines } : {}),
        ...(revisionHeader ? { revisionHeader } : {}),
        ...(project.settings.moresAndContinueds ? { moresAndContinueds: true } : {}),
        ...(project.settings.sceneContinueds ? { sceneContinueds: true } : {}),
      })
      await saveScriptFile(bytes, project.title)
    })
  }

  function onExportRevisedPdf() {
    if (!project.script || !hasRevisedPages || !revision.comparison) return
    const fountain = project.script.fountain
    const changedLines = revision.comparison.changedLines
    const revisionHeader = revision.header
    const suffix = revision.color
      ? `${revisionColorLabel(revision.color, revision.round)} Revised Pages`
      : 'Revised Pages'
    void runExport(async () => {
      const bytes = await scriptPdf({
        fountain,
        paper: project.settings.paper,
        title: project.title,
        author: project.company,
        sceneNumbers: project.scenes.map((scene) => scene.number),
        fontBytes: await loadScriptFont(),
        changedLines,
        revisedPagesOnly: true,
        ...(revisionHeader ? { revisionHeader } : {}),
        ...(project.settings.moresAndContinueds ? { moresAndContinueds: true } : {}),
        ...(project.settings.sceneContinueds ? { sceneContinueds: true } : {}),
      })
      await saveScriptFile(bytes, project.title, suffix)
    })
  }

  return (
    <div className="export-script-actions">
      <button type="button" disabled={!ready || holding} onClick={onExportPdf}>
        {copy.exportScriptPdf}
      </button>
      <button type="button" disabled={!hasRevisedPages || holding} onClick={onExportRevisedPdf}>
        {copy.exportRevisedPagesPdf}
      </button>
      <button
        type="button"
        disabled={!hasScript || holding}
        onClick={() => void runExport(() => saveFountainFile(project))}
      >
        {copy.exportFountain}
      </button>
      <button
        type="button"
        disabled={!hasScript || holding}
        onClick={() => void runExport(() => saveFdxFile(project))}
      >
        {copy.exportFdx}
      </button>
    </div>
  )
}

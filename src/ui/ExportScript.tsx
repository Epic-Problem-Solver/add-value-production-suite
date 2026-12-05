import { useRef, useState } from 'react'
import { paginate } from '../paginate/paginate'
import { loadScriptFont, paperProfile, scriptPdf } from '../pdf/script'
import { saveScriptFile } from '../pdf/save-script'
import type { Project } from '../model'
import { copy } from './copy'
import { setExporting as markExporting } from './update'

export function ExportScript({ project }: { project: Project }) {
  const busy = useRef(false)
  const [holding, setHolding] = useState(false)
  const profile = paperProfile(project.settings.paper)
  const ready = project.script !== null && paginate(project.script.fountain, profile).pageCount > 0

  async function onExport() {
    if (!project.script || !ready || busy.current) return
    busy.current = true
    setHolding(true)
    markExporting(true)
    try {
      const bytes = await scriptPdf({
        fountain: project.script.fountain,
        paper: project.settings.paper,
        title: project.title,
        author: project.company,
        sceneNumbers: project.scenes.map((scene) => scene.number),
        fontBytes: await loadScriptFont(),
      })
      await saveScriptFile(bytes, project.title)
    } catch {
      // The project stays as it is. A failed save leaves the file unwritten.
    } finally {
      busy.current = false
      setHolding(false)
      markExporting(false)
    }
  }

  return (
    <button type="button" disabled={!ready || holding} onClick={() => void onExport()}>
      {copy.exportScriptPdf}
    </button>
  )
}

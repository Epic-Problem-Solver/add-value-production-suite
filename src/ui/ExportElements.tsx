import { useRef, useState } from 'react'
import { saveElementsCsv } from '../export/elements-csv'
import type { Project } from '../model'
import { copy } from './copy'
import { setExporting as markExporting } from './update'

export function ExportElements({ project }: { project: Project }) {
  const busy = useRef(false)
  const [holding, setHolding] = useState(false)

  async function onExport() {
    if (busy.current) return
    busy.current = true
    setHolding(true)
    markExporting(true)
    try {
      await saveElementsCsv(project)
    } catch {
      // The project stays as it is. A failed save leaves the file unwritten.
    } finally {
      busy.current = false
      setHolding(false)
      markExporting(false)
    }
  }

  return (
    <button type="button" disabled={holding} onClick={() => void onExport()}>
      {copy.exportElementsCsv}
    </button>
  )
}

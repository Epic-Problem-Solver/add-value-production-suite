import { useRef, useState } from 'react'
import type { Project } from '../model'
import { paginate } from '../paginate/paginate'
import { saveSidesFile } from '../pdf/save-sides'
import { loadScriptFont, paperProfile } from '../pdf/script'
import {
  chosenScenes,
  MissingPdfPageError,
  sideCharacters,
  sideSets,
  sidesPdf,
  type SidesPick,
} from '../pdf/sides'
import { shootDays } from '../schedule/days'
import { listOriginals } from '../store/db'
import { copy, fill } from './copy'
import { setExporting as markExporting } from './update'

export function Sides({ project }: { project: Project | undefined }) {
  const busy = useRef(false)
  const [holding, setHolding] = useState(false)
  const [status, setStatus] = useState('')
  const [held, setHeld] = useState<{ id: string; pick: SidesPick | null }>({ id: '', pick: null })
  const projectId = project?.id ?? ''
  const pick = held.id === projectId ? held.pick : null
  const days = project ? shootDays(project) : []
  const sets = project ? sideSets(project) : []
  const characters = project ? sideCharacters(project) : []
  const listed = project ? project.scenes.filter((scene) => !scene.omitted) : []
  const ready = project !== undefined && pick !== null && canPrint(project) && chosenScenes(project, pick).length > 0

  function setPick(next: SidesPick | null) {
    setHeld({ id: projectId, pick: next })
  }

  function onScene(sceneId: string, checked: boolean) {
    const current = pick?.kind === 'scenes' ? pick.sceneIds : []
    const next = checked ? [...current, sceneId] : current.filter((id) => id !== sceneId)
    setPick(next.length > 0 ? { kind: 'scenes', sceneIds: next } : null)
  }

  async function onExport() {
    if (!project || !pick || !ready || busy.current) return
    busy.current = true
    setHolding(true)
    setStatus('')
    markExporting(true)
    const timer =
      project.script?.source === 'pdf' ? window.setTimeout(() => setStatus(copy.buildingSides), 1000) : 0
    try {
      const fontBytes = await loadScriptFont()
      const original = project.script?.source === 'pdf' ? await loadOriginal(project) : undefined
      const bytes = await sidesPdf(project, pick, fontBytes, original)
      const saved = await saveSidesFile(bytes, project.title)
      if (saved === 'aborted') return
    } catch (error) {
      if (error instanceof MissingPdfPageError) {
        setStatus(fill(copy.missingPdfPage, { page: String(error.page) }))
      }
    } finally {
      if (timer) window.clearTimeout(timer)
      busy.current = false
      setHolding(false)
      markExporting(false)
      setStatus((current) => (current === copy.buildingSides ? '' : current))
    }
  }

  return (
    <section className="sides-form">
      {pick ? null : <p>{copy.sidesEmpty}</p>}
      {project && project.scenes.length > 0 ? (
        <>
          <label>
            {copy.shootDay}
            <select
              value={pick?.kind === 'day' ? pick.dayId : ''}
              onChange={(event) => setPick(event.target.value ? { kind: 'day', dayId: event.target.value } : null)}
            >
              <option value="">{copy.shootDay}</option>
              {days.map((day) => (
                <option key={day.dayId} value={day.dayId}>
                  {day.label}
                </option>
              ))}
            </select>
          </label>
          {listed.length > 0 ? (
            <div className="sides-scenes">
              {listed.map((scene) => (
                <label key={scene.id}>
                  <input
                    type="checkbox"
                    checked={pick?.kind === 'scenes' && pick.sceneIds.includes(scene.id)}
                    onChange={(event) => onScene(scene.id, event.target.checked)}
                  />
                  {`${scene.number} ${scene.heading}`}
                </label>
              ))}
            </div>
          ) : null}
          <label>
            {copy.setName}
            <select
              value={pick?.kind === 'set' ? pick.set : ''}
              onChange={(event) => setPick(event.target.value ? { kind: 'set', set: event.target.value } : null)}
            >
              <option value="">{copy.setName}</option>
              {sets.map((set) => (
                <option key={set} value={set}>
                  {set}
                </option>
              ))}
            </select>
          </label>
          <label>
            {copy.characterLabel}
            <select
              value={pick?.kind === 'character' ? pick.elementId : ''}
              onChange={(event) =>
                setPick(event.target.value ? { kind: 'character', elementId: event.target.value } : null)
              }
            >
              <option value="">{copy.characterLabel}</option>
              {characters.map((element) => (
                <option key={element.id} value={element.id}>
                  {element.name}
                </option>
              ))}
            </select>
          </label>
          <button type="button" disabled={!ready || holding} onClick={() => void onExport()}>
            {copy.exportSidesPdf}
          </button>
        </>
      ) : null}
      <p role="status">{status}</p>
    </section>
  )
}

function canPrint(project: Project): boolean {
  const script = project.script
  if (!script) return false
  if (script.source === 'pdf') return true
  return paginate(script.fountain, paperProfile(project.settings.paper)).pageCount > 0
}

async function loadOriginal(project: Project): Promise<Uint8Array | undefined> {
  const script = project.script
  if (!script || script.source !== 'pdf') return undefined
  const originals = await listOriginals(project.id)
  const only = originals.length === 1 ? originals[0] : undefined
  if (only) return copyBytes(only.data)
  const hash = script.pdfPages
  if (!hash) return undefined
  for (const item of originals) {
    const bytes = copyBytes(item.data)
    if ((await sha256Hex(bytes)) === hash) return bytes
  }
  return undefined
}

function copyBytes(data: ArrayBuffer): Uint8Array {
  return new Uint8Array(data.slice(0))
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copyOf = new Uint8Array(bytes)
  const digest = await crypto.subtle.digest('SHA-256', copyOf)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

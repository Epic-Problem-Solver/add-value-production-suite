import { useMemo, useRef, useState } from 'react'
import {
  episodeById,
  episodeLabel,
  formatSceneCode,
  projectEpisodes,
  type Project,
} from '../model'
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
import { SegmentedControl, type SegmentedOption } from './controls'
import { copy, fill } from './copy'
import { setExporting as markExporting } from './update'

type SidesMode = 'day' | 'character' | 'set' | 'episode' | 'scenes'

export function Sides({ project }: { project: Project | undefined }) {
  const busy = useRef(false)
  const [holding, setHolding] = useState(false)
  const [status, setStatus] = useState('')
  const [held, setHeld] = useState<{ id: string; pick: SidesPick | null }>({ id: '', pick: null })
  const [heldMode, setHeldMode] = useState<{ id: string; mode: SidesMode | null }>({ id: '', mode: null })
  const [highlighted, setHighlighted] = useState<Record<string, boolean>>({})
  const projectId = project?.id ?? ''
  const pick = held.id === projectId ? held.pick : null
  const days = useMemo(() => (project ? shootDays(project) : []), [project])
  const sets = useMemo(() => (project ? sideSets(project) : []), [project])
  const characters = useMemo(() => (project ? sideCharacters(project) : []), [project])
  const episodes = useMemo(() => projectEpisodes(project), [project])
  const listed = useMemo(() => (project ? project.scenes.filter((scene) => !scene.omitted) : []), [project])
  const script = project?.script ?? null
  const paper = project?.settings.paper ?? 'letter'
  const printable = useMemo(() => {
    if (canPrint(script, paper)) return true
    return episodes.some((episode) => canPrint(episode.script, paper))
  }, [episodes, paper, script])
  const selectedScenes = useMemo(
    () => (project && pick ? chosenScenes(project, pick) : []),
    [pick, project],
  )
  const scriptLines = useMemo(
    () => (script?.fountain ? script.fountain.split(/\r\n|\r|\n/) : []),
    [script],
  )
  const linesByEpisodeId = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const episode of episodes) {
      if (episode.script?.fountain) {
        map.set(episode.id, episode.script.fountain.split(/\r\n|\r|\n/))
      }
    }
    return map
  }, [episodes])
  const ready = useMemo(
    () => project !== undefined && pick !== null && printable && selectedScenes.length > 0,
    [pick, printable, project, selectedScenes.length],
  )

  const defaultMode: SidesMode =
    episodes.length > 0 ? 'episode' : days.length > 0 ? 'day' : 'scenes'
  const rawMode = heldMode.id === projectId && heldMode.mode ? heldMode.mode : defaultMode
  const mode: SidesMode = rawMode === 'episode' && episodes.length === 0 ? defaultMode : rawMode

  const modeOptions = useMemo<SegmentedOption<SidesMode>[]>(() => {
    const options: SegmentedOption<SidesMode>[] = [
      { value: 'day', label: 'By Day', disabled: days.length === 0 },
      { value: 'character', label: 'By Character', disabled: characters.length === 0 },
      { value: 'set', label: 'By Set', disabled: sets.length === 0 },
    ]
    if (episodes.length > 0) {
      options.push({ value: 'episode', label: 'By Episode' })
    }
    options.push({ value: 'scenes', label: 'Pick Scenes' })
    return options
  }, [characters.length, days.length, episodes.length, sets.length])

  function setMode(next: SidesMode) {
    setHeldMode({ id: projectId, mode: next })
  }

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
      {project && project.scenes.length > 0 ? (
        <div className="sides-workspace">
          <div className="ui-card sides-picker-card">
            <div className="ui-card-head">
              <h2>{copy.sidesSelectHeading}</h2>
              <div className="ui-row-flex">
                {selectedScenes.length > 0 ? (
                  <span className="meta-pill meta-pill-accent">
                    {selectedScenes.length === 1 ? '1 scene' : `${selectedScenes.length} scenes`}
                  </span>
                ) : null}
                <button
                  type="button"
                  className="primary"
                  disabled={!ready || holding}
                  onClick={() => void onExport()}
                >
                  {copy.exportSidesPdf}
                </button>
              </div>
            </div>

            <div className="ui-row-between">
              <SegmentedControl
                value={mode}
                options={modeOptions}
                onChange={setMode}
                ariaLabel="Sides selection mode"
                size="sm"
              />
              {pick ? (
                <button type="button" className="ui-chip-btn" onClick={() => setPick(null)}>
                  Clear
                </button>
              ) : null}
            </div>

            {mode === 'day' ? (
              <div className="ui-row-flex">
                <label>
                  <span className="ui-prop-label">{copy.shootDay}</span>
                  <select
                    className="ui-select-pill"
                    value={pick?.kind === 'day' ? pick.dayId : ''}
                    onChange={(event) =>
                      setPick(event.target.value ? { kind: 'day', dayId: event.target.value } : null)
                    }
                  >
                    <option value="">{copy.shootDay}</option>
                    {days.map((day) => (
                      <option key={day.dayId} value={day.dayId}>
                        {day.label}
                      </option>
                    ))}
                  </select>
                </label>
                {days.length > 0 && days.length <= 10 ? (
                  <div className="ui-chip-bar" role="group" aria-label="Quick day pick">
                    {days.map((day) => {
                      const active = pick?.kind === 'day' && pick.dayId === day.dayId
                      return (
                        <button
                          key={day.dayId}
                          type="button"
                          className="ui-chip-btn"
                          aria-pressed={active}
                          onClick={() => setPick(active ? null : { kind: 'day', dayId: day.dayId })}
                        >
                          {day.label}
                        </button>
                      )
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}

            {mode === 'character' ? (
              <div className="ui-row-flex">
                <label>
                  <span className="ui-prop-label">{copy.characterLabel}</span>
                  <select
                    className="ui-select-pill"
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
                {characters.length > 0 && characters.length <= 12 ? (
                  <div className="ui-chip-bar" role="group" aria-label="Quick character pick">
                    {characters.map((element) => {
                      const active = pick?.kind === 'character' && pick.elementId === element.id
                      return (
                        <button
                          key={element.id}
                          type="button"
                          className="ui-chip-btn"
                          aria-pressed={active}
                          onClick={() => setPick(active ? null : { kind: 'character', elementId: element.id })}
                        >
                          {element.name}
                        </button>
                      )
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}

            {mode === 'set' ? (
              <div className="ui-row-flex">
                <label>
                  <span className="ui-prop-label">{copy.setName}</span>
                  <select
                    className="ui-select-pill"
                    value={pick?.kind === 'set' ? pick.set : ''}
                    onChange={(event) =>
                      setPick(event.target.value ? { kind: 'set', set: event.target.value } : null)
                    }
                  >
                    <option value="">{copy.setName}</option>
                    {sets.map((set) => (
                      <option key={set} value={set}>
                        {set}
                      </option>
                    ))}
                  </select>
                </label>
                {sets.length > 0 && sets.length <= 12 ? (
                  <div className="ui-chip-bar" role="group" aria-label="Quick set pick">
                    {sets.map((set) => {
                      const active = pick?.kind === 'set' && pick.set === set
                      return (
                        <button
                          key={set}
                          type="button"
                          className="ui-chip-btn"
                          aria-pressed={active}
                          onClick={() => setPick(active ? null : { kind: 'set', set })}
                        >
                          {set}
                        </button>
                      )
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}

            {mode === 'episode' && episodes.length > 0 ? (
              <div className="ui-row-flex">
                <label>
                  <span className="ui-prop-label">{copy.sidesEpisodeFilter}</span>
                  <select
                    className="ui-select-pill"
                    aria-label={copy.sidesEpisodeFilter}
                    value={pick?.kind === 'episode' ? pick.episodeId : ''}
                    onChange={(event) =>
                      setPick(event.target.value ? { kind: 'episode', episodeId: event.target.value } : null)
                    }
                  >
                    <option value="">{copy.sidesEpisodeFilter}</option>
                    {episodes.map((episode) => (
                      <option key={episode.id} value={episode.id}>
                        {episodeLabel(episode)}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="ui-chip-bar" role="group" aria-label="Quick episode pick">
                  {episodes.map((episode) => {
                    const active = pick?.kind === 'episode' && pick.episodeId === episode.id
                    return (
                      <button
                        key={episode.id}
                        type="button"
                        className="ui-chip-btn"
                        aria-pressed={active}
                        onClick={() => setPick(active ? null : { kind: 'episode', episodeId: episode.id })}
                      >
                        {episodeLabel(episode)}
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : null}

            {mode === 'scenes' && listed.length > 0 ? (
              <div className="setlog-stack">
                <div className="ui-row-between">
                  <span className="ui-inline-label-muted">
                    {pick?.kind === 'scenes'
                      ? `${pick.sceneIds.length} of ${listed.length} scenes selected`
                      : `${listed.length} scenes available`}
                  </span>
                  <div className="ui-chip-bar">
                    <button
                      type="button"
                      className="ui-chip-btn"
                      onClick={() => setPick({ kind: 'scenes', sceneIds: listed.map((scene) => scene.id) })}
                    >
                      Select all
                    </button>
                  </div>
                </div>
                <div className="sides-scenes choice-pill-grid">
                  {listed.map((scene) => (
                    <label key={scene.id} className="choice choice-pill">
                      <input
                        type="checkbox"
                        checked={pick?.kind === 'scenes' && pick.sceneIds.includes(scene.id)}
                        onChange={(event) => onScene(scene.id, event.target.checked)}
                      />
                      {`${formatSceneCode(project, scene)} ${scene.heading}`}
                    </label>
                  ))}
                </div>
              </div>
            ) : null}

            {pick ? null : <p className="help">{copy.sidesEmpty}</p>}
          </div>
          {selectedScenes.length > 0 && (scriptLines.length > 0 || linesByEpisodeId.size > 0) ? (
            <section className="sides-reader ui-card" aria-label={copy.sidesModeReader}>
              <div className="sides-reader-head">
                <h2>{`${copy.sidesModeReader} (${selectedScenes.length})`}</h2>
                {Object.values(highlighted).some(Boolean) ? (
                  <button type="button" className="btn-ghost" onClick={() => setHighlighted({})}>
                    {copy.sidesClearHighlights}
                  </button>
                ) : null}
              </div>
              {selectedScenes.map((scene) => {
                const epLines = scene.episodeId ? linesByEpisodeId.get(scene.episodeId) : undefined
                const sourceLines = epLines ?? scriptLines
                const slice = sourceLines.slice(Math.max(0, scene.lineStart - 1), scene.lineEnd)
                const ep = episodeById(project, scene.episodeId)
                return (
                  <article key={scene.id} className="sides-scene-sheet">
                    <h3>
                      {ep ? `Ep ${ep.code} · ` : ''}
                      {`${scene.number} · ${scene.heading}`}
                    </h3>
                    <div className="sides-lines">
                      {slice.map((line, idx) => {
                        const key = `${scene.id}:${idx}`
                        const isMarked = Boolean(highlighted[key])
                        if (!line.trim()) return <div key={key} className="sides-blank" aria-hidden="true" />
                        return (
                          <button
                            key={key}
                            type="button"
                            className={isMarked ? 'sides-line marked' : 'sides-line'}
                            aria-pressed={isMarked}
                            onClick={() =>
                              setHighlighted((current) => ({ ...current, [key]: !current[key] }))
                            }
                          >
                            {line}
                          </button>
                        )
                      })}
                    </div>
                  </article>
                )
              })}
            </section>
          ) : null}
        </div>
      ) : (
        <div className="guided-empty-card">
          <p>{copy.sidesEmpty}</p>
        </div>
      )}
      <p role="status" className="help">{status}</p>
    </section>
  )
}

function canPrint(script: Project['script'], paper: Project['settings']['paper']): boolean {
  if (!script) return false
  if (script.source === 'pdf') return true
  return paginate(script.fountain, paperProfile(paper)).pageCount > 0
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

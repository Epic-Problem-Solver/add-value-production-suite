import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { importScriptFile } from '../import/run'
import { importTitle, type ImportedScript } from '../import/script'
import type { Command, Element, Project, Scene } from '../model'
import { copy, fill } from './copy'
import { Estimator } from './Estimator'
import { ScenePanel } from './ScenePanel'
import { ScriptTagger } from './ScriptTagger'

export function ImportScreen({
  visible,
  registerPick,
  onAccept,
}: {
  visible: boolean
  registerPick: (pick: () => void) => void
  onAccept: (result: ImportedScript, title: string) => Promise<void>
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const reportRef = useRef<HTMLHeadingElement>(null)
  const phase = useRef<'idle' | 'reading' | 'done'>('idle')
  const [drag, setDrag] = useState(false)
  const [reading, setReading] = useState(false)
  const [showReading, setShowReading] = useState(false)
  const [showPercent, setShowPercent] = useState(false)
  const [result, setResult] = useState<ImportedScript | null>(null)
  const [error, setError] = useState('')
  const [mark, setMark] = useState(0)
  const [accepting, setAccepting] = useState(false)
  const [fileName, setFileName] = useState('')

  useEffect(() => {
    registerPick(() => inputRef.current?.click())
  }, [registerPick])

  useEffect(() => {
    if (result) reportRef.current?.focus()
  }, [result])

  async function read(file: File) {
    phase.current = 'reading'
    setReading(true)
    setShowReading(false)
    setShowPercent(false)
    setResult(null)
    setError('')
    setMark(0)
    setFileName(file.name)
    const readingTimer = window.setTimeout(() => {
      if (phase.current === 'reading') setShowReading(true)
    }, 1000)
    const percentTimer = window.setTimeout(() => {
      if (phase.current === 'reading') setShowPercent(true)
    }, 10000)
    try {
      if (new URLSearchParams(window.location.search).get('import') === 'slow') {
        await new Promise<void>((resolve) => {
          window.setTimeout(resolve, 120_000)
        })
      }
      const bytes = new Uint8Array(await file.arrayBuffer())
      const imported = await importScriptFile(file.name, bytes)
      if (phase.current !== 'reading') return
      if (!imported.ok) {
        setError(imported.message)
        setResult(null)
      } else {
        setResult(imported)
        setError('')
      }
    } catch {
      if (phase.current === 'reading') {
        setResult(null)
        setError('')
      }
    } finally {
      window.clearTimeout(readingTimer)
      window.clearTimeout(percentTimer)
      if (phase.current === 'reading') {
        phase.current = 'done'
        setReading(false)
      }
    }
  }

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) void read(file)
  }

  function focusLine(line: number) {
    setMark(line)
    document.getElementById(`source-line-${line}`)?.focus()
  }

  const rows = result
    ? [
        ...result.script.importReport.issues.map((issue) => ({ line: issue.line, text: issue.text })),
        ...result.reviews.map((review) => ({ line: review.line, text: review.text })),
      ].sort((a, b) => a.line - b.line || a.text.localeCompare(b.text))
    : []
  const lines = result ? sourceLines(result.script.fountain) : []

  return (
    <>
      <input
        ref={inputRef}
        className="file-input"
        type="file"
        tabIndex={-1}
        aria-hidden="true"
        accept=".fountain,.fdx,.txt,.pdf,text/plain"
        onChange={onFile}
      />
      {visible ? (
    <div className="import">
      <div
        className="drop"
        data-testid="drop-zone"
        data-drag={drag ? 'over' : 'off'}
        onDragEnter={(event) => {
          event.preventDefault()
          setDrag(true)
        }}
        onDragOver={(event) => {
          event.preventDefault()
          setDrag(true)
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(event) => {
          event.preventDefault()
          setDrag(false)
          const file = event.dataTransfer.files[0]
          if (file) void read(file)
        }}
      >
        <p>{copy.importDrop}</p>
        <button type="button" onClick={() => inputRef.current?.click()}>
          {copy.importScript}
        </button>
      </div>
      {reading && showReading ? (
        <p className="loading">{showPercent ? fill(copy.importProgress, { n: '10' }) : copy.importReading}</p>
      ) : null}
      {error ? (
        <p className="error" tabIndex={-1}>
          {error}
        </p>
      ) : null}
      {result ? (
        <section className="report" aria-labelledby="import-report-heading">
          <h2 id="import-report-heading" ref={reportRef} tabIndex={-1}>
            {copy.importReportHeading}
          </h2>
          {rows.length === 0 ? <p>{copy.noProblems}</p> : null}
          {rows.length > 0 ? (
            <ul className="issue-list">
              {rows.map((row) => (
                <li key={`${row.line}-${row.text}`}>
                  <a
                    href={`#source-line-${row.line}`}
                    onClick={(event) => {
                      event.preventDefault()
                      focusLine(row.line)
                    }}
                  >
                    {row.text}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="import-columns">
            <pre className="source">
              {lines.map((line, index) => {
                const number = index + 1
                return (
                  <span
                    key={number}
                    id={`source-line-${number}`}
                    tabIndex={-1}
                    className={mark === number ? 'source-line line-mark' : 'source-line'}
                  >
                    {line.length > 0 ? line : ' '}
                    {'\n'}
                  </span>
                )
              })}
            </pre>
            <ol className="scene-list">
              {result.scenes.map((scene) => (
                <li key={scene.id}>{scene.heading}</li>
              ))}
            </ol>
          </div>
          <p>
            {fill(copy.imported, {
              scenes: String(result.script.importReport.sceneCount),
              pages: String(result.script.importReport.pageCount),
            })}
          </p>
          <button
            type="button"
            className="primary"
            disabled={accepting}
            onClick={() => {
              if (accepting) return
              setAccepting(true)
              void onAccept(result, importTitle(fileName)).finally(() => setAccepting(false))
            }}
          >
            {copy.openBreakdown}
          </button>
        </section>
      ) : null}
    </div>
      ) : null}
    </>
  )
}

function sourceLines(source: string): string[] {
  const lines = source.split(/\r\n|\r|\n/)
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

export function ScriptSettings({
  locked,
  onLock,
  children,
}: {
  locked: boolean
  onLock: (locked: boolean) => void
  children?: ReactNode
}) {
  return (
    <section className="script-settings">
      <h2>{copy.scriptSettings}</h2>
      <button type="button" onClick={() => onLock(!locked)}>
        {locked ? copy.unlockScript : copy.lockScript}
      </button>
      {children}
    </section>
  )
}

function sceneHaystack(scene: Scene, elements: readonly Element[]): string {
  const names = elements
    .filter(
      (element) =>
        scene.elementIds.includes(element.id) ||
        scene.highlights.some((highlight) => highlight.elementId === element.id),
    )
    .map((element) => element.name)
  return [scene.heading, scene.number, scene.set, scene.synopsis, scene.notes, ...names].join('\n').toLowerCase()
}

export function Breakdown({
  project,
  onInsert,
  onOmit,
  onNumber,
  onCommand,
  sceneId,
  onSelectScene,
  onOpenElement,
  onFocusHeading,
}: {
  project: Project | undefined
  onInsert: (sceneId: string) => void
  onOmit: (sceneId: string, omitted: boolean) => void
  onNumber: (sceneId: string, number: string) => void
  onCommand: (command: Command) => void
  sceneId: string | null
  onSelectScene: (sceneId: string) => void
  onOpenElement: (elementId: string) => void
  onFocusHeading: () => void
}) {
  const scenes = useMemo(() => project?.scenes ?? [], [project])
  const elements = useMemo(() => project?.elements ?? [], [project])
  const [query, setQuery] = useState('')
  const queryRef = useRef('')
  const findRef = useRef<HTMLInputElement>(null)
  function setFind(value: string) {
    queryRef.current = value
    setQuery(value)
  }
  const selected = scenes.find((scene) => scene.id === sceneId) ?? scenes[0]
  const needle = query.trim().toLowerCase()
  const matchedScenes = useMemo(
    () => (needle ? scenes.filter((scene) => sceneHaystack(scene, elements).includes(needle)) : []),
    [elements, needle, scenes],
  )
  const matchedElements = useMemo(
    () =>
      needle ? elements.filter((element) => `${element.name}\n${element.notes}`.toLowerCase().includes(needle)) : [],
    [elements, needle],
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        findRef.current?.focus()
        findRef.current?.select()
        return
      }
      if (event.key === 'Escape' && document.activeElement === findRef.current) {
        event.preventDefault()
        setFind('')
        onFocusHeading()
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key.toLowerCase() !== 'j' && event.key.toLowerCase() !== 'k') return
      const target = event.target
      if (target instanceof HTMLElement) {
        const name = target.tagName
        if (name === 'INPUT' || name === 'TEXTAREA' || name === 'SELECT' || target.isContentEditable) return
      }
      const needleNow = queryRef.current.trim().toLowerCase()
      const pool = needleNow ? scenes.filter((scene) => sceneHaystack(scene, elements).includes(needleNow)) : scenes
      if (pool.length === 0) return
      const index = pool.findIndex((scene) => scene.id === selected?.id)
      const delta = event.key.toLowerCase() === 'j' ? 1 : -1
      const next = index < 0 ? pool[delta > 0 ? 0 : pool.length - 1] : pool[index + delta]
      if (!next) return
      event.preventDefault()
      onSelectScene(next.id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [elements, onFocusHeading, onSelectScene, scenes, selected?.id])

  const find = project ? (
    <form
      className="find-bar"
      role="search"
      onSubmit={(event) => {
        event.preventDefault()
      }}
    >
      <label>
        {copy.findSceneOrElement}
        <input ref={findRef} value={query} onChange={(event) => setFind(event.target.value)} />
      </label>
      {needle ? (
        <ul className="find-results" aria-label={copy.findResults}>
          {matchedScenes.map((scene) => (
            <li key={scene.id}>
              <button type="button" onClick={() => onSelectScene(scene.id)}>
                {scene.omitted ? copy.omitted : scene.heading}
              </button>
            </li>
          ))}
          {matchedElements.map((element) => (
            <li key={element.id}>
              <button type="button" onClick={() => onOpenElement(element.id)}>
                {element.castId ? `${element.castId} ${element.name}` : element.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </form>
  ) : null

  if (!project?.script || scenes.length === 0) {
    return (
      <>
        {find}
        <p>{copy.breakdownEmpty}</p>
      </>
    )
  }
  const locked = project.script.locked
  return (
    <>
      {find}
      {selected ? <Estimator project={project} scene={selected} onCommand={onCommand} /> : null}
      {locked ? <p className="scene-note">{copy.scriptLocked}</p> : null}
      <div className="breakdown-columns">
        <div>
          <ol className="scene-list">
            {scenes.map((scene) => (
              <li key={scene.id}>
                <div className="scene-row">
                  <button
                    type="button"
                    aria-pressed={scene.id === selected?.id}
                    onClick={() => onSelectScene(scene.id)}
                  >
                    {scene.omitted ? copy.omitted : scene.heading}
                  </button>
                  {scene.elementIds.length === 0 ? <span>{copy.notBrokenDown}</span> : null}
                  <label>
                    {copy.sceneNumber}
                    <input
                      key={scene.number}
                      defaultValue={scene.number}
                      onBlur={(event) => {
                        const next = event.target.value.trim()
                        if (!next || next === scene.number) {
                          event.target.value = scene.number
                          return
                        }
                        onNumber(scene.id, next)
                      }}
                    />
                  </label>
                  <button type="button" onClick={() => onInsert(scene.id)}>
                    {copy.insertScene}
                  </button>
                  <button type="button" onClick={() => onOmit(scene.id, !scene.omitted)}>
                    {scene.omitted ? copy.restoreScene : copy.omitScene}
                  </button>
                </div>
              </li>
            ))}
          </ol>
          {selected ? <ScriptTagger project={project} scene={selected} onCommand={onCommand} /> : null}
        </div>
        {selected ? <ScenePanel project={project} scene={selected} onCommand={onCommand} /> : null}
      </div>
    </>
  )
}

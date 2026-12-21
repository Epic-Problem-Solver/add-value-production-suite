import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { previewScriptRevisionMerge } from '../import/merge-script'
import { importScriptFile } from '../import/run'
import { importTitle, type ImportedScript } from '../import/script'
import type { Command, Project, Scene } from '../model'
import { copy, fill } from './copy'
import { contributeContextMenu, copyTextToClipboard } from './context-menu'
import { Estimator } from './Estimator'
import { ScenePanel } from './ScenePanel'
import { ScriptTagger } from './ScriptTagger'

export function ImportScreen({
  visible,
  hasScript = false,
  externalTrigger = false,
  project,
  registerPick,
  registerExpand,
  onAccept,
  onMerge,
  onReplace,
}: {
  visible: boolean
  hasScript?: boolean
  externalTrigger?: boolean
  project?: Project
  registerPick: (pick: () => void) => void
  registerExpand?: (expand: () => void) => void
  onAccept: (result: ImportedScript, title: string) => Promise<void>
  onMerge?: (result: ImportedScript) => Promise<void>
  onReplace?: (result: ImportedScript, title: string) => Promise<void>
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const reportRef = useRef<HTMLHeadingElement>(null)
  const phase = useRef<'idle' | 'reading' | 'done'>('idle')
  const [drag, setDrag] = useState(false)
  const [expanded, setExpanded] = useState(false)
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
    registerExpand?.(() => setExpanded(true))
  }, [registerExpand])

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
  const canMerge = Boolean(project?.script && onMerge)
  const mergeSummary = useMemo(
    () => (canMerge && project && result ? previewScriptRevisionMerge(project, result) : null),
    [canMerge, project, result],
  )

  const showDropZone = !hasScript || expanded || reading || Boolean(error) || Boolean(result)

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
      {visible && (!hasScript || showDropZone || !externalTrigger) ? (
    <div className="import">
      {hasScript && !showDropZone ? (
        <div className="import-collapsed">
          <button type="button" onClick={() => setExpanded(true)}>
            {copy.importReplaceScript}
          </button>
        </div>
      ) : (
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
          <div className="import-drop-actions">
            <button type="button" className="primary" onClick={() => inputRef.current?.click()}>
              {copy.importScript}
            </button>
            {hasScript && !reading && !result ? (
              <button type="button" className="btn-ghost" onClick={() => setExpanded(false)}>
                {copy.hideImportZone}
              </button>
            ) : null}
          </div>
        </div>
      )}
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
          {mergeSummary && canMerge ? (
            <div className="merge-preview" role="region" aria-label={copy.mergePreviewHeading}>
              <h3>{copy.mergePreviewHeading}</h3>
              <p data-testid="merge-summary-scenes">
                {fill(copy.mergeSummaryScenes, {
                  matched: String(mergeSummary.matchedScenes),
                  added: String(mergeSummary.addedScenes),
                  omitted: String(mergeSummary.omittedScenes),
                })}
              </p>
              <p data-testid="merge-summary-tags">
                {fill(copy.mergeSummaryTags, {
                  preserved: String(mergeSummary.preservedTags),
                  lost: String(mergeSummary.lostTags),
                })}
              </p>
              {mergeSummary.addedCategories > 0 || mergeSummary.addedElements > 0 ? (
                <p data-testid="merge-summary-fdx">
                  {fill(copy.mergeSummaryFdx, {
                    categories: String(mergeSummary.addedCategories),
                    elements: String(mergeSummary.addedElements),
                  })}
                </p>
              ) : null}
            </div>
          ) : null}
          {mergeSummary && canMerge ? (
            <div className="import-report-actions">
              <button
                type="button"
                className="primary"
                disabled={accepting}
                onClick={() => {
                  if (accepting || !onMerge) return
                  setAccepting(true)
                  void onMerge(result)
                    .then(() => {
                      setResult(null)
                      setExpanded(false)
                      setMark(0)
                    })
                    .finally(() => setAccepting(false))
                }}
              >
                {copy.mergeScriptRevision}
              </button>
              <button
                type="button"
                disabled={accepting}
                onClick={() => {
                  if (accepting) return
                  setAccepting(true)
                  const action = onReplace ?? onAccept
                  void action(result, importTitle(fileName))
                    .then(() => {
                      setResult(null)
                      setExpanded(false)
                      setMark(0)
                    })
                    .finally(() => setAccepting(false))
                }}
              >
                {copy.replaceScriptAction}
              </button>
            </div>
          ) : (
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
          )}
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
  onOpenImport,
  moresAndContinueds = false,
  sceneContinueds = false,
  onToggleMores,
  onToggleSceneContinueds,
  children,
}: {
  locked: boolean
  onLock: (locked: boolean) => void
  onOpenImport?: () => void
  moresAndContinueds?: boolean
  sceneContinueds?: boolean
  onToggleMores?: (enabled: boolean) => void
  onToggleSceneContinueds?: (enabled: boolean) => void
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && event.target instanceof Node && !menuRef.current.contains(event.target)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open])

  return (
    <section className="script-settings" aria-label={copy.scriptSettings}>
      <div className="script-settings-menu" ref={menuRef}>
        <button
          ref={triggerRef}
          type="button"
          className="script-settings-trigger"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          {copy.scriptSettings}
        </button>
        {locked ? <span className="project-group-badge">{copy.lockScript}</span> : null}
        {open ? (
          <div className="script-settings-popover" role="region" aria-label={copy.scriptSettings}>
            <button type="button" onClick={() => onLock(!locked)}>
              {locked ? copy.unlockScript : copy.lockScript}
            </button>
            {onOpenImport ? (
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  onOpenImport()
                }}
              >
                {copy.importReplaceScript}
              </button>
            ) : null}
            {onToggleMores || onToggleSceneContinueds ? (
              <>
                <hr className="project-menu-divider" />
                <div className="script-settings-checks">
                  {onToggleMores ? (
                    <label className="script-settings-check">
                      <input
                        type="checkbox"
                        checked={moresAndContinueds}
                        onChange={(event) => onToggleMores(event.target.checked)}
                      />
                      <span>Mores &amp; Continueds (dialogue)</span>
                    </label>
                  ) : null}
                  {onToggleSceneContinueds ? (
                    <label className="script-settings-check">
                      <input
                        type="checkbox"
                        checked={sceneContinueds}
                        onChange={(event) => onToggleSceneContinueds(event.target.checked)}
                      />
                      <span>Scene CONTINUEDs</span>
                    </label>
                  ) : null}
                </div>
              </>
            ) : null}
            {children ? <hr className="project-menu-divider" /> : null}
            {children}
          </div>
        ) : null}
      </div>
    </section>
  )
}

function sceneHaystack(scene: Scene, elementNames: Map<string, string>): string {
  const seen = new Set<string>()
  const names: string[] = []
  const push = (id: string) => {
    if (seen.has(id)) return
    seen.add(id)
    const name = elementNames.get(id)
    if (name) names.push(name)
  }
  for (const id of scene.elementIds) push(id)
  for (const highlight of scene.highlights) push(highlight.elementId)
  return [scene.heading, scene.number, scene.set, scene.synopsis, scene.notes, ...names].join('\n').toLowerCase()
}

export function Breakdown({
  project,
  onInsert,
  onOmit,
  onNumber,
  onCommand,
  sceneId,
  selectedElementId = null,
  onSelectScene,
  onOpenElement,
  onImportScript,
  onFocusHeading,
}: {
  project: Project | undefined
  onInsert: (sceneId: string) => void
  onOmit: (sceneId: string, omitted: boolean) => void
  onNumber: (sceneId: string, number: string) => void
  onCommand: (command: Command) => void
  sceneId: string | null
  selectedElementId?: string | null
  onSelectScene: (sceneId: string) => void
  onOpenElement: (elementId: string) => void
  onImportScript?: () => void
  onFocusHeading: () => void
}) {
  const scenes = useMemo(() => project?.scenes ?? [], [project])
  const elements = useMemo(() => project?.elements ?? [], [project])
  const elementNames = useMemo(
    () => new Map(elements.map((element) => [element.id, element.name])),
    [elements],
  )
  const sceneHaystacks = useMemo(
    () => scenes.map((scene) => ({ scene, text: sceneHaystack(scene, elementNames) })),
    [elementNames, scenes],
  )
  const findInputId = useId()
  const [query, setQuery] = useState('')
  const [openMenuSceneId, setOpenMenuSceneId] = useState<string | null>(null)
  const queryRef = useRef('')
  const findRef = useRef<HTMLInputElement>(null)
  const sceneMenuRef = useRef<HTMLDivElement>(null)
  function setFind(value: string) {
    queryRef.current = value
    setQuery(value)
  }
  const selected = scenes.find((scene) => scene.id === sceneId) ?? scenes[0]
  const needle = query.trim().toLowerCase()
  const matchedScenes = useMemo(
    () => (needle ? sceneHaystacks.filter((entry) => entry.text.includes(needle)).map((entry) => entry.scene) : []),
    [needle, sceneHaystacks],
  )
  const matchedElements = useMemo(
    () =>
      needle ? elements.filter((element) => `${element.name}\n${element.notes}`.toLowerCase().includes(needle)) : [],
    [elements, needle],
  )

  useEffect(() => {
    if (!openMenuSceneId) return
    const onPointerDown = (event: PointerEvent) => {
      if (sceneMenuRef.current && event.target instanceof Node && !sceneMenuRef.current.contains(event.target)) {
        setOpenMenuSceneId(null)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpenMenuSceneId(null)
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [openMenuSceneId])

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
      const pool = needleNow
        ? sceneHaystacks.filter((entry) => entry.text.includes(needleNow)).map((entry) => entry.scene)
        : scenes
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
  }, [onFocusHeading, onSelectScene, sceneHaystacks, scenes, selected?.id])

  const find = project ? (
    <form
      className="find-bar"
      role="search"
      onSubmit={(event) => {
        event.preventDefault()
      }}
    >
      <div className="ui-search-pill">
        <label htmlFor={findInputId} className="sr-only">
          {copy.findSceneOrElement}
        </label>
        <input
          id={findInputId}
          ref={findRef}
          type="text"
          placeholder={copy.findSceneOrElement}
          value={query}
          onChange={(event) => setFind(event.target.value)}
        />
        {query ? (
          <button
            type="button"
            className="ui-ghost-cue"
            aria-label={copy.clearSearch}
            onClick={() => {
              setFind('')
              findRef.current?.focus()
            }}
          >
            ×
          </button>
        ) : null}
      </div>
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
        <div className="guided-empty-card">
          <p>{copy.breakdownEmpty}</p>
          {onImportScript ? (
            <button type="button" className="primary" onClick={onImportScript}>
              {copy.importScript}
            </button>
          ) : null}
        </div>
      </>
    )
  }
  const locked = project.script.locked
  return (
    <div className="breakdown-studio">
      <div className="breakdown-top-row">
        {find}
        {selected ? <Estimator project={project} scene={selected} onCommand={onCommand} /> : null}
      </div>
      {locked ? <p className="scene-note meta-pill">{copy.scriptLocked}</p> : null}
      <div className="breakdown-columns">
        <aside className="breakdown-scene-rail ui-card" aria-label={copy.scenes}>
          <div className="ui-card-head">
            <h2>{copy.scenes}</h2>
            <span className="meta-pill">{scenes.length}</span>
          </div>
          <ol className="scene-list">
            {scenes.map((scene) => {
              const isSelected = scene.id === selected?.id
              const menuOpen = openMenuSceneId === scene.id
              return (
                <li
                  key={scene.id}
                  className={isSelected ? 'scene-rail-item active' : 'scene-rail-item'}
                  onContextMenu={(event) => {
                    contributeContextMenu(event, {
                      contextLabel: `Scene ${scene.number}`,
                      contextDetail: scene.omitted ? 'Omitted' : 'Breakdown',
                      phase: 'breakdown',
                      groups: [
                        {
                          id: `scene-row-${scene.id}`,
                          items: [
                            {
                              id: `scene-select-${scene.id}`,
                              label: 'Open scene',
                              icon: 'open',
                              disabled: isSelected,
                              onSelect: () => onSelectScene(scene.id),
                            },
                            {
                              id: `scene-insert-${scene.id}`,
                              label: copy.insertScene,
                              icon: 'add',
                              onSelect: () => onInsert(scene.id),
                            },
                            {
                              id: `scene-copy-${scene.id}`,
                              label: 'Copy scene heading',
                              icon: 'copy',
                              onSelect: () => void copyTextToClipboard(`${scene.number}. ${scene.heading}`),
                            },
                            {
                              id: `scene-omit-${scene.id}`,
                              label: scene.omitted ? copy.restoreScene : copy.omitScene,
                              icon: scene.omitted ? 'restore' : 'eye-off',
                              danger: !scene.omitted,
                              onSelect: () => onOmit(scene.id, !scene.omitted),
                            },
                          ],
                        },
                      ],
                    })
                  }}
                >
                  <div className="scene-row">
                    <button
                      type="button"
                      className="scene-pick-btn"
                      aria-pressed={isSelected}
                      onClick={() => onSelectScene(scene.id)}
                    >
                      <span className="scene-num-badge" aria-hidden="true">{scene.number}</span>
                      <span className="scene-heading-text">
                        {scene.omitted ? copy.omitted : scene.heading}
                      </span>
                    </button>
                    {scene.elementIds.length === 0 ? (
                      <span className="scene-untagged-badge">{copy.notBrokenDown}</span>
                    ) : null}
                    <div className="project-menu" ref={menuOpen ? sceneMenuRef : undefined}>
                      <button
                        type="button"
                        className="project-menu-trigger btn-ghost"
                        aria-label={`${copy.breakdownSceneActions}, ${scene.number}`}
                        aria-haspopup="menu"
                        aria-expanded={menuOpen}
                        onClick={() => setOpenMenuSceneId((current) => (current === scene.id ? null : scene.id))}
                      >
                        <span aria-hidden="true">⋯</span>
                      </button>
                      {menuOpen ? (
                        <div
                          className="project-menu-popover scene-actions-popover"
                          role="region"
                          aria-label={`${copy.breakdownSceneActions}, ${scene.number}`}
                        >
                          <label className="project-menu-group">
                            <span className="ui-prop-label">{copy.sceneNumber}</span>
                            <input
                              key={scene.number}
                              type="text"
                              className="ui-inline-input"
                              defaultValue={scene.number}
                              onBlur={(event) => {
                                const next = event.target.value.trim()
                                if (!next || next === scene.number) {
                                  event.target.value = scene.number
                                  return
                                }
                                onNumber(scene.id, next)
                              }}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                  event.preventDefault()
                                  const next = event.currentTarget.value.trim()
                                  if (next && next !== scene.number) {
                                    onNumber(scene.id, next)
                                  } else {
                                    event.currentTarget.value = scene.number
                                  }
                                  setOpenMenuSceneId(null)
                                } else if (event.key === 'Escape') {
                                  event.preventDefault()
                                  event.currentTarget.value = scene.number
                                  setOpenMenuSceneId(null)
                                }
                              }}
                            />
                          </label>
                          <hr className="project-menu-divider" />
                          <div className="project-menu-actions">
                            <button
                              type="button"
                              className="project-menu-item"
                              onClick={() => {
                                onInsert(scene.id)
                                setOpenMenuSceneId(null)
                              }}
                            >
                              {copy.insertScene}
                            </button>
                            <button
                              type="button"
                              className="project-menu-item"
                              onClick={() => {
                                onOmit(scene.id, !scene.omitted)
                                setOpenMenuSceneId(null)
                              }}
                            >
                              {scene.omitted ? copy.restoreScene : copy.omitScene}
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </li>
              )
            })}
          </ol>
        </aside>
        <div className="breakdown-main-stage">
          {selected ? (
            <ScriptTagger
              project={project}
              scene={selected}
              selectedElementId={selectedElementId}
              onCommand={onCommand}
            />
          ) : null}
        </div>
        {selected ? <ScenePanel project={project} scene={selected} onCommand={onCommand} /> : null}
      </div>
    </div>
  )
}

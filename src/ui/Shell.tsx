import { useCallback, useEffect, useRef, useState } from 'react'
import type { ImportedScript } from '../import/script'
import { saveBundleFile } from '../export/save-bundle'
import { supported } from '../files/save'
import { writeOpenProject } from '../files/session'
import { newId, type Project } from '../model'
import { insertNumber, insertedScene } from '../numbering/insert'
import { listenForAppUpdate, reloadReadyUpdate } from '../pwa'
import { copy } from './copy'
import { densitySentence, readDensityMode, readNavMode, subscribeChrome, type DensityMode } from './density'
import { CallSheets } from './CallSheets'
import { Categories } from './Categories'
import { Contacts } from './Contacts'
import { Locations } from './Locations'
import { ExportScript } from './ExportScript'
import { Reports } from './Reports'
import { Sides } from './Sides'
import { Breakdown, ImportScreen, ScriptSettings } from './ImportScreen'
import { Stripboard } from './Stripboard'
import { Home } from './Home'
import { navItems } from './modules'
import { useProjectLibrary } from './project-library'
import { applyTheme, readThemeChoice, subscribeSystemTheme, writeThemeChoice, type ThemeChoice } from './theme'
import { setExporting as markExporting, subscribeExporting } from './update'

type ViewId = 'home' | (typeof navItems)[number][0]

function viewFromHash(hash: string): ViewId {
  const id = hash.replace(/^#\/?/, '')
  if (id === '' || id === 'home') return 'home'
  const match = navItems.find(([key]) => key === id)
  return match ? match[0] : 'home'
}

function viewLabel(id: ViewId): string {
  if (id === 'home') return copy.homeHeading
  const match = navItems.find(([key]) => key === id)
  return match ? match[1] : copy.homeHeading
}

function firstSection(project: Project | undefined): (typeof navItems)[number][0] {
  const hidden = new Set<string>(project?.hiddenModules ?? [])
  const match = navItems.find(([id]) => id === 'settings' || !hidden.has(id))
  return match ? match[0] : 'settings'
}

export function Shell() {
  const [view, setView] = useState<ViewId>(() => viewFromHash(window.location.hash))
  const [openId, setOpenId] = useState<string | null>(null)
  const [themeChoice, setThemeChoice] = useState<ThemeChoice>(() => readThemeChoice())
  const [density, setDensity] = useState<DensityMode>('roomy')
  const [status, setStatus] = useState('')
  const [updateReady, setUpdateReady] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [pickedSceneId, setPickedSceneId] = useState<string | null>(null)
  const [profileElementId, setProfileElementId] = useState<string | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const densitySeen = useRef<DensityMode | null>(null)
  const savingFile = useRef(false)
  const pickRef = useRef<() => void>(() => {})
  const library = useProjectLibrary(setStatus)
  const { undo, redo } = library
  const openProject = library.records?.find((row) => row.project.id === openId)?.project
  const hidden = new Set<string>(openProject?.hiddenModules ?? [])
  const visibleNav = navItems.filter(([id]) => id === 'settings' || !hidden.has(id))

  useEffect(() => {
    applyTheme(themeChoice)
    return subscribeSystemTheme(() => {
      const applied = applyTheme('system')
      setStatus(applied === 'light' ? copy.themeLight : copy.themeDark)
    })
  }, [themeChoice])

  useEffect(() => {
    const apply = () => {
      const mode = readDensityMode()
      document.documentElement.dataset.nav = readNavMode()
      document.documentElement.dataset.density = mode
      setDensity(mode)
      if (densitySeen.current && densitySeen.current !== mode) setStatus(densitySentence(mode))
      densitySeen.current = mode
    }
    apply()
    return subscribeChrome(apply)
  }, [])

  useEffect(() => {
    const onHash = () => setView(viewFromHash(window.location.hash))
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    document.documentElement.dataset.buildId = __BUILD_ID__
    return subscribeExporting(setExporting)
  }, [])

  useEffect(() => {
    listenForAppUpdate(() => {
      setUpdateReady(true)
      setStatus(copy.updateReady)
    })
  }, [])

  useEffect(() => {
    headingRef.current?.focus()
  }, [view])

  const saveFile = useCallback(async () => {
    if (!openProject || savingFile.current) return
    savingFile.current = true
    setStatus(copy.saving)
    try {
      const result = await writeOpenProject(openProject)
      setStatus(result === 'saved' ? copy.projectFileSaved : '')
    } catch {
      setStatus('')
    } finally {
      savingFile.current = false
    }
  }, [openProject])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target
      const inField = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
      if ((event.ctrlKey || event.metaKey) && !inField) {
        const key = event.key.toLowerCase()
        if (key === 'z' && !event.shiftKey) {
          event.preventDefault()
          void undo()
          return
        }
        if (key === 'y' || (key === 'z' && event.shiftKey)) {
          event.preventDefault()
          void redo()
          return
        }
      }
      if ((!event.ctrlKey && !event.metaKey) || event.key.toLowerCase() !== 's') return
      event.preventDefault()
      if (event.repeat) return
      void saveFile()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [redo, saveFile, undo])

  function chooseTheme(choice: ThemeChoice) {
    setThemeChoice(choice)
    const applied = writeThemeChoice(choice)
    setStatus(applied === 'light' ? copy.themeLight : copy.themeDark)
  }

  const registerPick = useCallback((pick: () => void) => {
    pickRef.current = pick
  }, [])

  function pickScript() {
    const hash = '#/script'
    if (window.location.hash === hash) setView('script')
    else window.location.hash = hash
    pickRef.current()
  }

  async function acceptImport(result: ImportedScript, title: string) {
    const id = await library.acceptImport(result, title)
    if (!id) return
    setOpenId(id)
    const hash = '#/breakdown'
    if (window.location.hash === hash) setView('breakdown')
    else window.location.hash = hash
  }

  function open(id: string) {
    const project = library.projectById(id)
    setOpenId(id)
    const next = firstSection(project)
    const hash = `#/${next}`
    if (window.location.hash === hash) setView(next)
    else window.location.hash = hash
  }

  return (
    <div className="app">
      {updateReady && !exporting ? (
        <div className="update-banner">
          <p>{copy.updateReady}</p>
          <button type="button" className="primary" onClick={() => void reloadReadyUpdate()}>
            {copy.reload}
          </button>
        </div>
      ) : null}
      <div className={view === 'home' ? 'shell home-shell' : 'shell'}>
        <header className="topbar">
          <a className="brand" href="#/home">
            {copy.appName}
          </a>
          {view !== 'home' && openProject ? <p className="project-title">{openProject.title}</p> : null}
          <div className="spacer" />
          <p className="status" role="status">
            {status}
          </p>
          <button type="button" className="primary" disabled={!openProject} onClick={() => void saveFile()}>
            {supported ? copy.saveProjectFile : copy.downloadProjectFile}
          </button>
        </header>
        {view === 'home' ? null : (
          <nav className="nav" aria-label={copy.appName}>
            {visibleNav.map(([id, label]) => (
              <a key={id} href={`#/${id}`} aria-current={view === id ? 'page' : undefined}>
                {label}
              </a>
            ))}
          </nav>
        )}
        <main className="screen">
          <h1 ref={headingRef} tabIndex={-1}>
            {viewLabel(view)}
          </h1>
          {view === 'home' ? (
            <Home
              library={library}
              onOpen={open}
              onImport={pickScript}
              focusHeading={() => headingRef.current?.focus()}
            />
          ) : null}
          <ImportScreen visible={view === 'script'} registerPick={registerPick} onAccept={acceptImport} />
          {view === 'script' && openProject?.script ? (
            <ScriptSettings
              locked={openProject.script.locked}
              onLock={(locked) => {
                if (!openProject) return
                void library.change(openProject.id, { type: 'set-script-locked', locked })
              }}
            >
              <ExportScript project={openProject} />
            </ScriptSettings>
          ) : null}
          {view === 'breakdown' ? (
            <Breakdown
              project={openProject}
              onInsert={(sceneId) => {
                if (!openProject?.script) return
                const previous = openProject.scenes.find((scene) => scene.id === sceneId)?.number
                const number = insertNumber(
                  previous,
                  openProject.scenes.map((scene) => scene.number),
                  openProject.script.locked,
                )
                void library.change(openProject.id, {
                  type: 'add-scene',
                  scene: insertedScene(newId(), number),
                  afterSceneId: sceneId,
                })
              }}
              onOmit={(sceneId, omitted) => {
                if (!openProject) return
                void library.change(openProject.id, { type: 'omit-scene', sceneId, omitted })
              }}
              onNumber={(sceneId, number) => {
                if (!openProject) return
                void library.change(openProject.id, { type: 'update-scene', sceneId, patch: { number } })
              }}
              onCommand={(command) => {
                if (!openProject) return
                void library.change(openProject.id, command)
              }}
              sceneId={pickedSceneId}
              onSelectScene={setPickedSceneId}
              onOpenElement={setProfileElementId}
              onFocusHeading={() => headingRef.current?.focus()}
            />
          ) : null}
          {view === 'breakdown' && openProject ? (
            <Categories
              project={openProject}
              profileElementId={profileElementId}
              onProfile={setProfileElementId}
              onSelectScene={setPickedSceneId}
              onUndo={() => void undo()}
              onCommand={(command) => {
                void library.change(openProject.id, command)
              }}
            />
          ) : null}
          {view === 'stripboard' ? (
            <Stripboard
              project={openProject}
              onUndo={() => void undo()}
              onCommand={(command) => {
                if (!openProject) return
                void library.change(openProject.id, command)
              }}
            />
          ) : null}
          {view === 'reports' ? <Reports project={openProject} /> : null}
          {view === 'call-sheets' ? (
            <CallSheets
              project={openProject}
              onCommand={(command) => {
                if (!openProject) return
                void library.change(openProject.id, command)
              }}
            />
          ) : null}
          {view === 'sides' ? <Sides project={openProject} /> : null}
          {view === 'contacts' ? (
            <Contacts
              project={openProject}
              projects={library.records ? library.records.map((row) => row.project) : null}
              onCommand={(projectId, command) => library.change(projectId, command)}
            />
          ) : null}
          {view === 'locations' ? (
            <Locations
              project={openProject}
              onCommand={(command) => {
                if (!openProject) return
                void library.change(openProject.id, command)
              }}
            />
          ) : null}
          {view === 'settings' ? (
            <>
              <Appearance
                choice={themeChoice}
                density={density}
                onChoice={chooseTheme}
                persistenceDenied={library.persistenceDenied}
              />
              <ExportProject project={openProject} />
            </>
          ) : null}
        </main>
      </div>
    </div>
  )
}

function Appearance({
  choice,
  density,
  onChoice,
  persistenceDenied,
}: {
  choice: ThemeChoice
  density: DensityMode
  onChoice: (choice: ThemeChoice) => void
  persistenceDenied: boolean
}) {
  const options: { value: ThemeChoice; label: string }[] = [
    { value: 'system', label: copy.themeSystem },
    { value: 'light', label: copy.themeLight },
    { value: 'dark', label: copy.themeDark },
  ]
  return (
    <section>
      <h2>{copy.appearance}</h2>
      <fieldset>
        <legend>{copy.theme}</legend>
        {options.map((option) => (
          <label key={option.value} className="choice">
            <input
              type="radio"
              name="theme"
              value={option.value}
              checked={choice === option.value}
              onChange={() => onChoice(option.value)}
            />
            {option.label}
          </label>
        ))}
      </fieldset>
      <p className="help">{copy.themeHelp}</p>
      {persistenceDenied ? <p className="help">{copy.storageMayClear}</p> : null}
      <p className="layout-line" data-testid="layout-line">
        {densitySentence(density)}
      </p>
    </section>
  )
}

function ExportProject({ project }: { project: Project | undefined }) {
  const busy = useRef(false)
  const [holding, setHolding] = useState(false)
  async function onExport() {
    if (!project || busy.current) return
    busy.current = true
    setHolding(true)
    markExporting(true)
    try {
      await saveBundleFile(project)
    } catch {
      // The project stays as it is. A failed save leaves the file unwritten.
    } finally {
      busy.current = false
      setHolding(false)
      markExporting(false)
    }
  }
  return (
    <section>
      <h2>{copy.exportHeading}</h2>
      <button type="button" disabled={!project || holding} onClick={() => void onExport()}>
        {copy.exportEverything}
      </button>
    </section>
  )
}

import { lazy, Suspense, useCallback, useEffect, useId, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import type { ImportedScript } from '../import/script'
import { saveFullBundleZip } from '../export/full-bundle'
import { saveBundleFile } from '../export/save-bundle'
import { listContacts } from '../store/db'
import { supported } from '../files/save'
import { hasProjectHandle, writeOpenProject } from '../files/session'
import { shareProjectUpdate, unpackIncomingMerge } from '../files/sync'
import {
  DEFAULT_PRESET_ID,
  FILM_MODULE_KEYS,
  buildWorkspaceForPreset,
  moduleKeys,
  newId,
  presetById,
  type AtomicCommand,
  type Command,
  type Contact,
  type ModuleKey,
  type Project,
  type ProjectWorkspace,
} from '../model'
import { paginate } from '../paginate/paginate'
import { profileForPaper } from '../paginate/profiles'
import { insertNumber, insertedScene } from '../numbering/insert'
import { listenForAppUpdate, reloadReadyUpdate } from '../pwa'
import type { ProjectSearchHit } from '../search/project-search'
import { ContextMenuLayer } from './ContextMenu'
import { InlineInput, SegmentedControl, SegmentedRadioGroup, StepperInput, ToggleSwitch } from './controls'
import {
  consumeContextMenuContributions,
  contributeContextMenu,
  copyTextToClipboard,
  cutSelectionFromInput,
  dispatchOpenProjectSearch,
  insertTextIntoInput,
  inspectCursorTarget,
  mergeContextMenuGroups,
  readTextFromClipboard,
  truncateLabel,
  type ContextMenuGroup,
  type ContextMenuItem,
  type ResolvedContextMenu,
} from './context-menu'
import { copy, fill } from './copy'
import {
  densitySentence,
  readDensityMode,
  readDevicePosture,
  readNavMode,
  readOrientation,
  subscribeChrome,
  type DensityMode,
  type DevicePosture,
} from './density'
import {
  readSaveReminder,
  readScriptInk,
  writeSaveReminder,
  writeScriptInk,
  type SaveReminderMinutes,
  type ScriptInkMode,
} from './editor-prefs'
import { ImportScreen, Breakdown, ScriptSettings } from './ImportScreen'
import { feedbackAreaForView } from './feedback'
import { FeedbackDialog } from './FeedbackDialog'
import { HelpTooltipLayer } from './HelpTooltipLayer'
import { Home } from './Home'
import { navItemLabel, navItems, navPhases, type NavPhase } from './modules'
import {
  captureHorizontalScrollAncestors,
  didHorizontalScrollChange,
  resolvePhoneDrawerSwipe,
  shouldIgnorePhoneSwipeTarget,
  type HorizontalScrollSnapshot,
  type PhoneDrawerState,
} from './phone-swipe'
import { ProjectSearch } from './ProjectSearch'
import { ProjectToolkitDialog, ProjectToolkitPanel } from './ProjectToolkit'
import { useProjectLibrary } from './project-library'
import { applyTheme, readThemeChoice, subscribeSystemTheme, writeThemeChoice, type ThemeChoice } from './theme'
import { readTooltipsEnabled, writeTooltipsEnabled } from './tooltips'
import { setExporting as markExporting, subscribeExporting } from './update'

const Budget = lazy(() => import('./Budget').then((module) => ({ default: module.Budget })))
const Calendar = lazy(() => import('./Calendar').then((module) => ({ default: module.Calendar })))
const CallSheets = lazy(() => import('./CallSheets').then((module) => ({ default: module.CallSheets })))
const Casting = lazy(() => import('./Casting').then((module) => ({ default: module.Casting })))
const Categories = lazy(() => import('./Categories').then((module) => ({ default: module.Categories })))
const Contacts = lazy(() => import('./Contacts').then((module) => ({ default: module.Contacts })))
const DayOutOfDays = lazy(() => import('./DayOutOfDays').then((module) => ({ default: module.DayOutOfDays })))
const Episodes = lazy(() => import('./Episodes').then((module) => ({ default: module.Episodes })))
const FloorPlans = lazy(() => import('./FloorPlans').then((module) => ({ default: module.FloorPlans })))
const Locations = lazy(() => import('./Locations').then((module) => ({ default: module.Locations })))
const MoodBoards = lazy(() => import('./MoodBoards').then((module) => ({ default: module.MoodBoards })))
const ExportScript = lazy(() => import('./ExportScript').then((module) => ({ default: module.ExportScript })))
const FieldCapture = lazy(() => import('./FieldCapture').then((module) => ({ default: module.FieldCapture })))
const Pipeline = lazy(() => import('./Pipeline').then((module) => ({ default: module.Pipeline })))
const PrevisEditor = lazy(() => import('./PrevisEditor').then((module) => ({ default: module.PrevisEditor })))
const Reports = lazy(() => import('./Reports').then((module) => ({ default: module.Reports })))
const ScriptEditor = lazy(() => import('./ScriptEditor').then((module) => ({ default: module.ScriptEditor })))
const SetLog = lazy(() => import('./SetLog').then((module) => ({ default: module.SetLog })))
const ShotLists = lazy(() => import('./ShotLists').then((module) => ({ default: module.ShotLists })))
const Sides = lazy(() => import('./Sides').then((module) => ({ default: module.Sides })))
const Storyboards = lazy(() => import('./Storyboards').then((module) => ({ default: module.Storyboards })))
const Stripboard = lazy(() => import('./Stripboard').then((module) => ({ default: module.Stripboard })))
const TaskBoard = lazy(() => import('./TaskBoard').then((module) => ({ default: module.TaskBoard })))
const StudioBinderImport = lazy(() =>
  import('./StudioBinderImport').then((module) => ({ default: module.StudioBinderImport })),
)
const LiveSyncFeature = __LIVE_SYNC_ENABLED__ ? lazy(() => import('./LiveSyncFeature')) : null

type ViewId = 'home' | (typeof navItems)[number][0]

function viewFromHash(hash: string): ViewId {
  const id = hash.replace(/^#\/?/, '')
  if (id === '' || id === 'home') return 'home'
  const match = navItems.find(([key]) => key === id)
  return match ? match[0] : 'home'
}

function setLocationHash(hash: string) {
  window.location.hash = hash
}

function viewLabel(id: ViewId): string {
  if (id === 'home') return copy.homeHeading
  const match = navItems.find(([key]) => key === id)
  return match ? match[1] : copy.homeHeading
}

function visibleModuleSet(project: Project | undefined): Set<ModuleKey> {
  if (!project) return new Set<ModuleKey>(FILM_MODULE_KEYS)
  const ws = project.workspace
  if (!ws) {
    const hidden = new Set<ModuleKey>(project.hiddenModules)
    return new Set<ModuleKey>(FILM_MODULE_KEYS.filter((key) => !hidden.has(key)))
  }
  const visible = new Set<ModuleKey>(presetById(ws.preset).modules)
  for (const key of ws.show ?? []) visible.add(key)
  for (const key of ws.hide ?? []) visible.delete(key)
  return visible
}

function toggleModuleWorkspace(
  workspace: ProjectWorkspace | undefined,
  hiddenModules: readonly ModuleKey[],
  key: ModuleKey,
  visible: boolean,
): ProjectWorkspace {
  const preset = workspace?.preset ?? DEFAULT_PRESET_ID
  const format = key === 'episodes' && visible ? 'episodic' : (workspace?.format ?? 'film')
  const current = workspace
    ? (() => {
        const set = new Set<ModuleKey>(presetById(workspace.preset).modules)
        for (const item of workspace.show ?? []) set.add(item)
        for (const item of workspace.hide ?? []) set.delete(item)
        return set
      })()
    : new Set<ModuleKey>(FILM_MODULE_KEYS.filter((item) => !hiddenModules.includes(item)))
  if (visible) current.add(key)
  else current.delete(key)
  return buildWorkspaceForPreset(preset, { format, visibleModules: [...current] })
}

function firstSection(project: Project | undefined): (typeof navItems)[number][0] {
  const visible = visibleModuleSet(project)
  const match = navItems.find(([id]) => id === 'settings' || visible.has(id))
  return match ? match[0] : 'settings'
}

const relatedModulesByView: Partial<Record<ViewId, readonly (typeof navItems)[number][0][]>> = {
  ideas: ['script', 'episodes', 'mood-boards', 'location-scout'],
  episodes: ['script', 'stripboard', 'call-sheets', 'sides'],
  script: ['episodes', 'breakdown', 'storyboards', 'shot-lists', 'sides'],
  'mood-boards': ['storyboards', 'shot-lists', 'floor-plans', 'location-scout'],
  storyboards: ['shot-lists', 'previs', 'pipeline', 'mood-boards'],
  'shot-lists': ['storyboards', 'pipeline', 'floor-plans', 'previs'],
  'floor-plans': ['shot-lists', 'storyboards', 'locations'],
  'location-scout': ['locations', 'mood-boards', 'call-sheets'],
  previs: ['storyboards', 'pipeline', 'shot-lists', 'script'],
  breakdown: ['elements', 'pipeline', 'script', 'casting'],
  elements: ['breakdown', 'pipeline', 'casting', 'budget'],
  casting: ['elements', 'sides', 'contacts', 'dood'],
  pipeline: ['storyboards', 'previs', 'elements', 'budget'],
  stripboard: ['dood', 'calendar', 'call-sheets', 'budget'],
  dood: ['stripboard', 'calendar', 'casting', 'budget'],
  calendar: ['tasks', 'stripboard', 'call-sheets', 'dood', 'contacts'],
  tasks: ['calendar', 'contacts', 'stripboard', 'elements'],
  budget: ['stripboard', 'dood', 'reports', 'contacts'],
  contacts: ['call-sheets', 'casting', 'locations'],
  locations: ['location-scout', 'stripboard', 'call-sheets', 'floor-plans'],
  'call-sheets': ['stripboard', 'set-log', 'sides', 'contacts', 'locations'],
  'set-log': ['call-sheets', 'reports', 'stripboard'],
  sides: ['script', 'call-sheets', 'casting'],
  reports: ['stripboard', 'budget', 'dood', 'set-log'],
  settings: ['script', 'breakdown', 'stripboard'],
}

const OPEN_PROJECT_KEY = 'avps:open-project'

function readOpenProjectId(): string | null {
  try {
    return window.localStorage.getItem(OPEN_PROJECT_KEY)
  } catch {
    return null
  }
}

function writeOpenProjectId(id: string | null) {
  try {
    if (id) window.localStorage.setItem(OPEN_PROJECT_KEY, id)
    else window.localStorage.removeItem(OPEN_PROJECT_KEY)
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
}

const BETA_NOTICE_KEY = 'avps-beta-export-notice'

function hostedOpenBeta(): boolean {
  if (typeof window === 'undefined') return false
  const host = window.location.hostname
  return host !== 'localhost' && host !== '127.0.0.1' && host !== '[::1]'
}

function OpenBetaExportNotice() {
  const [open, setOpen] = useState(
    () => hostedOpenBeta() && window.localStorage.getItem(BETA_NOTICE_KEY) !== 'dismissed',
  )
  if (!open) return null
  return (
    <div className="update-banner" role="status">
      <p>{copy.openBetaExportNotice}</p>
      <button
        type="button"
        onClick={() => {
          window.localStorage.setItem(BETA_NOTICE_KEY, 'dismissed')
          setOpen(false)
        }}
      >
        {copy.dismissBetaNotice}
      </button>
    </div>
  )
}

export function Shell() {
  const [view, setView] = useState<ViewId>(() => viewFromHash(window.location.hash))
  const [openId, setOpenIdState] = useState<string | null>(() => readOpenProjectId())
  const setOpenId = useCallback((id: string | null) => {
    setOpenIdState(id)
    writeOpenProjectId(id)
  }, [])
  const [themeChoice, setThemeChoice] = useState<ThemeChoice>(() => readThemeChoice())
  const [tooltipsEnabled, setTooltipsEnabled] = useState<boolean>(() => readTooltipsEnabled())
  const [scriptInk, setScriptInk] = useState<ScriptInkMode>(() => readScriptInk())
  const [saveReminderMin, setSaveReminderMin] = useState<SaveReminderMinutes>(() => readSaveReminder())
  const [density, setDensity] = useState<DensityMode>('roomy')
  const [posture, setPosture] = useState<DevicePosture>('desktop')
  const [status, setStatus] = useState('')
  const [lastFileSavedAt, setLastFileSavedAt] = useState<Date | null>(null)
  const [editedSinceSave, setEditedSinceSave] = useState(false)
  const [handleProjectId, setHandleProjectId] = useState<string | null>(null)
  const [updateReady, setUpdateReady] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [pickedSceneId, setPickedSceneId] = useState<string | null>(null)
  const [profileElementId, setProfileElementId] = useState<string | null>(null)
  const [breakdownTab, setBreakdownTab] = useState<'scenes' | 'elements' | 'categories'>('scenes')
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [feedbackInitialArea, setFeedbackInitialArea] = useState<string | undefined>(undefined)
  const [toolkitOpen, setToolkitOpen] = useState(false)
  const [contextMenu, setContextMenu] = useState<ResolvedContextMenu | null>(null)
  const [openPhaseId, setOpenPhaseId] = useState<NavPhase['id'] | null>(() => {
    const initial = viewFromHash(window.location.hash)
    const found = navPhases.find((phase) => phase.items.includes(initial as (typeof navItems)[number][0]))
    return found ? found.id : 'write'
  })
  const [phoneDrawer, setPhoneDrawer] = useState<PhoneDrawerState>('none')
  const [allContacts, setAllContacts] = useState<Contact[]>([])
  const touchStartRef = useRef<{ x: number; y: number; scrollSnapshots: HorizontalScrollSnapshot[] } | null>(null)
  const mergeFileRef = useRef<HTMLInputElement>(null)
  const shortcutsTrigger = useRef<HTMLElement | null>(null)
  const feedbackTrigger = useRef<HTMLElement | null>(null)
  const toolkitTrigger = useRef<HTMLElement | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const densitySeen = useRef<DensityMode | null>(null)
  const savingFile = useRef(false)
  const pickRef = useRef<() => void>(() => {})
  const expandImportRef = useRef<() => void>(() => {})
  const library = useProjectLibrary(setStatus)
  const { undo, redo } = library
  const explicitProject = library.records?.find((row) => row.project.id === openId)?.project
  const fallbackProject =
    !explicitProject && view !== 'home'
      ? library.records?.find((row) => !row.project.archived)?.project
      : undefined
  const openProject = explicitProject ?? fallbackProject
  const hasFileHandle = Boolean(openProject && handleProjectId === openProject.id)
  const visibleModules = (() => {
    const ws = openProject?.workspace
    if (!ws) {
      const hidden = new Set<ModuleKey>(openProject?.hiddenModules ?? [])
      return new Set<ModuleKey>(FILM_MODULE_KEYS.filter((key) => !hidden.has(key)))
    }
    const visible = new Set<ModuleKey>(presetById(ws.preset).modules)
    for (const key of ws.show ?? []) visible.add(key)
    for (const key of ws.hide ?? []) visible.delete(key)
    return visible
  })()
  const hiddenCount = openProject ? moduleKeys.length - visibleModules.size : 0
  const visiblePhases = navPhases
    .map((phase) => ({
      ...phase,
      items: phase.items.filter((id) => id === 'settings' || visibleModules.has(id)),
    }))
    .filter((phase) => phase.items.length > 0)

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
      const nextPosture = readDevicePosture()
      document.documentElement.dataset.nav = readNavMode()
      document.documentElement.dataset.density = mode
      document.documentElement.dataset.posture = nextPosture
      document.documentElement.dataset.orientation = readOrientation()
      setDensity(mode)
      setPosture(nextPosture)
      if (densitySeen.current && densitySeen.current !== mode) setStatus(densitySentence(mode))
      densitySeen.current = mode
    }
    apply()
    return subscribeChrome(apply)
  }, [])

  useEffect(() => {
    let cancel = false
    listContacts()
      .then((rows) => {
        if (!cancel) setAllContacts(rows)
      })
      .catch(() => {})
    return () => {
      cancel = true
    }
  }, [view, openId])

  useEffect(() => {
    const onHash = () => {
      const next = viewFromHash(window.location.hash)
      setView(next)
      setPhoneDrawer('none')
      if (next !== 'home') {
        const activePhase = navPhases.find((phase) => phase.items.includes(next))
        if (activePhase) setOpenPhaseId(activePhase.id)
      }
    }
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
    if (!openProject) return
    let cancel = false
    const targetId = openProject.id
    hasProjectHandle(targetId)
      .then((present) => {
        if (!cancel) setHandleProjectId(present ? targetId : null)
      })
      .catch(() => {
        if (!cancel) setHandleProjectId(null)
      })
    return () => {
      cancel = true
    }
  }, [openProject, lastFileSavedAt])

  useEffect(() => {
    if (fallbackProject && fallbackProject.id !== openId) {
      writeOpenProjectId(fallbackProject.id)
    }
  }, [fallbackProject, openId])

  useEffect(() => {
    headingRef.current?.focus()
  }, [view])

  const saveFile = useCallback(async () => {
    if (!openProject || savingFile.current) return
    savingFile.current = true
    setStatus(copy.saving)
    try {
      const result = await writeOpenProject(openProject)
      if (result === 'saved') {
        setLastFileSavedAt(new Date())
        setEditedSinceSave(false)
        setStatus(copy.projectFileSaved)
      } else {
        setStatus('')
      }
    } catch {
      setStatus('')
    } finally {
      savingFile.current = false
    }
  }, [openProject])

  const liveSyncPushRef = useRef<((projectId: string, command: Command) => void) | null>(null)
  const [liveSyncTopbarSlot, setLiveSyncTopbarSlot] = useState<HTMLSpanElement | null>(null)
  const [liveSyncSettingsSlot, setLiveSyncSettingsSlot] = useState<HTMLDivElement | null>(null)

  const handleLoadRemoteProject = useCallback(
    async (remoteProject: Project) => {
      const savedId = await library.upsertRemoteProject(remoteProject)
      if (savedId) {
        setOpenId(savedId)
        writeOpenProjectId(savedId)
        setStatus(copy.liveSyncJoined)
        if (window.location.hash.includes('sync=')) {
          setLocationHash('#/script')
          setView('script')
        }
      }
    },
    [library, setOpenId],
  )

  const changeOpenProject = useCallback(
    (projectId: string, command: Command) => {
      setEditedSinceSave(true)
      const result = library.change(projectId, command)
      liveSyncPushRef.current?.(projectId, command)
      return result
    },
    [library],
  )

  useEffect(() => {
    if (!openProject || !editedSinceSave || saveReminderMin === 0) return
    const timer = window.setTimeout(() => {
      const stamp = lastFileSavedAt ?? new Date()
      const formatted = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(stamp)
      setStatus(fill(copy.saveReminderStatus, { time: formatted }))
    }, saveReminderMin * 60_000)
    return () => window.clearTimeout(timer)
  }, [editedSinceSave, lastFileSavedAt, openProject, saveReminderMin])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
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
      if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key === '?' && !inField) {
        const isEditable =
          target instanceof HTMLElement && (target.tagName === 'SELECT' || target.isContentEditable)
        if (!isEditable) {
          event.preventDefault()
          shortcutsTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
          setShortcutsOpen(true)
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

  function toggleTooltips(next: boolean) {
    setTooltipsEnabled(writeTooltipsEnabled(next))
    setStatus(next ? copy.helpTipsOn : copy.helpTipsOff)
  }

  const registerPick = useCallback((pick: () => void) => {
    pickRef.current = pick
  }, [])

  const registerExpandImport = useCallback((expand: () => void) => {
    expandImportRef.current = expand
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
    setBreakdownTab('scenes')
    const hash = '#/breakdown'
    if (window.location.hash === hash) setView('breakdown')
    else window.location.hash = hash
  }

  async function mergeImport(result: ImportedScript) {
    if (!openProject?.script) return
    const merged = await library.mergeScript(openProject.id, result)
    if (!merged) return
    setEditedSinceSave(true)
  }

  async function replaceImport(result: ImportedScript, title: string) {
    const isEpisodic =
      openProject?.workspace?.format === 'episodic' || (openProject?.episodes?.length ?? 0) > 0
    if (!openProject || (!openProject.script && !isEpisodic)) {
      await acceptImport(result, title)
      return
    }
    const replaced = await library.replaceScript(openProject.id, result)
    if (!replaced) return
    setEditedSinceSave(true)
    const hash = '#/breakdown'
    if (window.location.hash === hash) setView('breakdown')
    else setLocationHash(hash)
  }

  function open(id: string) {
    const project = library.projectById(id)
    setOpenId(id)
    const next = firstSection(project)
    const hash = `#/${next}`
    if (window.location.hash === hash) setView(next)
    else window.location.hash = hash
  }

  function handleSearchSelect(hit: ProjectSearchHit) {
    if (hit.hiddenTool && openProject && hit.moduleId !== 'settings') {
      const workspace = toggleModuleWorkspace(
        openProject.workspace,
        openProject.hiddenModules,
        hit.moduleId,
        true,
      )
      void changeOpenProject(openProject.id, { type: 'set-workspace', workspace })
      setStatus(fill(copy.workspaceEnabledStatus, { name: navItemLabel(hit.moduleId) }))
    }
    if (hit.sceneId) setPickedSceneId(hit.sceneId)
    if (hit.elementId) setProfileElementId(hit.elementId)
    const phase = navPhases.find((entry) => entry.items.includes(hit.moduleId))
    if (phase) setOpenPhaseId(phase.id)
    setPhoneDrawer('none')
    const hash = `#/${hit.moduleId}`
    if (window.location.hash === hash) setView(hit.moduleId)
    else window.location.hash = hash
  }

  async function sendSyncUpdate() {
    if (!openProject) return
    try {
      await shareProjectUpdate(openProject)
      setStatus(copy.syncSharedStatus)
    } catch {
      // User cancelled share sheet
    }
  }

  async function mergeIncomingFile(file: File | undefined) {
    if (!openProject || !file) return
    const result = await unpackIncomingMerge(openProject, file)
    if (!result.ok) {
      setStatus(result.reason === 'mismatch' ? copy.syncMismatchError : copy.syncInvalidFile)
      return
    }
    if (result.plan.commands.length === 0) {
      setStatus(copy.syncNothingNew)
      return
    }
    await changeOpenProject(
      openProject.id,
      result.plan.commands.length === 1
        ? result.plan.commands[0]!
        : { type: 'batch', commands: result.plan.commands },
    )
    setStatus(fill(copy.syncMergedStatus, { changes: String(result.plan.summary.totalChanges) }))
  }

  const currentViewPhase =
    view === 'home' ? undefined : navPhases.find((phase) => phase.items.includes(view))
  const isScriptWorkspace = view === 'script' && Boolean(openProject?.script)
  const isMoodBoardWorkspace = view === 'mood-boards' && Boolean(openProject)
  const isIdeasWorkspace = view === 'ideas' && Boolean(openProject)

  function navigateTo(target: ViewId) {
    const hash = target === 'home' ? '#/home' : `#/${target}`
    if (target !== 'home') {
      const targetPhase = navPhases.find((phase) => phase.items.includes(target))
      if (targetPhase) setOpenPhaseId(targetPhase.id)
    }
    setPhoneDrawer('none')
    if (window.location.hash === hash) setView(target)
    else setLocationHash(hash)
  }

  function handleRootContextMenu(event: ReactMouseEvent<HTMLDivElement>) {
    // Allow Shift+Right-click to open the native browser context menu
    if (event.shiftKey) {
      setContextMenu(null)
      return
    }

    event.preventDefault()
    const contributions = consumeContextMenuContributions(event)
    const inspection = inspectCursorTarget(event.target)
    const suppressDefaults = contributions.some((item) => item.suppressSectionDefaults)

    const primaryContribution = contributions.find((item) => item.contextLabel)
    const phaseOverride = contributions.find((item) => item.phase)?.phase
    const surfaceOverride = contributions.find((item) => item.surface)?.surface

    let contextLabel = primaryContribution?.contextLabel ?? viewLabel(view)
    let contextDetail = primaryContribution?.contextDetail ?? currentViewPhase?.label

    if (!primaryContribution) {
      if (inspection.selectedText) {
        contextLabel = `“${truncateLabel(inspection.selectedText, 24)}”`
        contextDetail = 'Selection'
      } else if (inspection.editableEl) {
        contextLabel = 'Text field'
        contextDetail = viewLabel(view)
      } else if (inspection.linkEl) {
        contextLabel = truncateLabel(inspection.linkEl.textContent || 'Link', 26)
        contextDetail = 'Link'
      }
    }

    const groupLists: ContextMenuGroup[][] = []

    // 1. Innermost item & workspace contributions
    for (const contrib of contributions) {
      if (contrib.groups.length > 0) groupLists.push([...contrib.groups])
    }

    // 2. Cursor-level editing, selection, and link actions
    const cursorItems: ContextMenuItem[] = []
    if (inspection.editableEl && inspection.isTextInput) {
      const inputEl = inspection.editableEl as HTMLInputElement | HTMLTextAreaElement
      if (!inspection.isReadOnly) {
        cursorItems.push({
          id: 'cursor-cut',
          label: 'Cut',
          icon: 'cut',
          shortcut: 'Ctrl+X',
          disabled: !inspection.hasEditableSelection,
          onSelect: () => {
            cutSelectionFromInput(inputEl)
          },
        })
      }
      cursorItems.push({
        id: 'cursor-copy',
        label: 'Copy',
        icon: 'copy',
        shortcut: 'Ctrl+C',
        disabled: !inspection.hasEditableSelection,
        onSelect: () => {
          if (inspection.selectedText) {
            void copyTextToClipboard(inspection.selectedText)
            setStatus('Copied to clipboard.')
          }
        },
      })
      if (!inspection.isReadOnly) {
        cursorItems.push({
          id: 'cursor-paste',
          label: 'Paste',
          icon: 'paste',
          shortcut: 'Ctrl+V',
          onSelect: () => {
            void readTextFromClipboard().then((text) => {
              if (text !== null) insertTextIntoInput(inputEl, text)
            })
          },
        })
      }
      cursorItems.push({
        id: 'cursor-select-all',
        label: 'Select all',
        icon: 'select-all',
        shortcut: 'Ctrl+A',
        disabled: inputEl.value.length === 0,
        onSelect: () => {
          inputEl.focus()
          inputEl.select()
        },
      })
    } else if (inspection.selectedText) {
      const snippet = inspection.selectedText
      cursorItems.push({
        id: 'cursor-copy-selection',
        label: `Copy “${truncateLabel(snippet, 20)}”`,
        icon: 'copy',
        shortcut: 'Ctrl+C',
        onSelect: () => {
          void copyTextToClipboard(snippet)
          setStatus('Copied selection.')
        },
      })
      if (view !== 'home' && openProject) {
        cursorItems.push({
          id: 'cursor-search-selection',
          label: `Search project for “${truncateLabel(snippet, 18)}”`,
          icon: 'search',
          onSelect: () => dispatchOpenProjectSearch(snippet),
        })
      }
    }

    if (inspection.linkEl && !primaryContribution) {
      const href = inspection.linkEl.getAttribute('href') ?? ''
      const absHref = inspection.linkEl.href
      if (href.startsWith('#/')) {
        const targetView = viewFromHash(href)
        if (targetView !== view) {
          cursorItems.push({
            id: 'cursor-open-link',
            label: `Go to ${viewLabel(targetView)}`,
            icon: 'open',
            onSelect: () => navigateTo(targetView),
          })
        }
      }
      if (absHref) {
        cursorItems.push({
          id: 'cursor-copy-link',
          label: 'Copy link',
          icon: 'link',
          onSelect: () => {
            void copyTextToClipboard(absHref)
            setStatus('Link copied.')
          },
        })
      }
    }

    if (cursorItems.length > 0) {
      groupLists.push([{ id: 'cursor-actions', label: inspection.editableEl ? 'Edit' : 'Selection', items: cursorItems }])
    }

    // 3. Section-specific actions & related jumps
    if (!suppressDefaults && !inspection.anchorDialog) {
      const sectionItems: ContextMenuItem[] = []

      if (view === 'breakdown' && openProject) {
        sectionItems.push(
          {
            id: 'sec-bd-scenes',
            label: copy.breakdownTabScenes,
            icon: 'film',
            checked: breakdownTab === 'scenes',
            onSelect: () => setBreakdownTab('scenes'),
          },
          {
            id: 'sec-bd-elements',
            label: copy.breakdownTabElements,
            icon: 'tag',
            checked: breakdownTab === 'elements',
            onSelect: () => setBreakdownTab('elements'),
          },
          {
            id: 'sec-bd-categories',
            label: copy.breakdownTabCategories,
            icon: 'grid',
            checked: breakdownTab === 'categories',
            onSelect: () => setBreakdownTab('categories'),
          },
        )
      }

      if (view === 'script' && openProject?.script) {
        sectionItems.push(
          {
            id: 'sec-script-lock',
            label: openProject.script.locked ? copy.unlockScript : copy.lockScript,
            icon: openProject.script.locked ? 'unlock' : 'lock',
            onSelect: () => {
              void changeOpenProject(openProject.id, {
                type: 'set-script-locked',
                locked: !openProject.script!.locked,
              })
            },
          },
          {
            id: 'sec-script-import',
            label: copy.importReplaceScript,
            icon: 'export',
            onSelect: () => expandImportRef.current(),
          },
        )
      }

      if (view === 'settings' && openProject) {
        sectionItems.push(
          {
            id: 'sec-settings-sync-send',
            label: copy.syncSendFile,
            icon: 'export',
            onSelect: () => void sendSyncUpdate(),
          },
          {
            id: 'sec-settings-sync-merge',
            label: copy.syncMergeFile,
            icon: 'open',
            onSelect: () => mergeFileRef.current?.click(),
          },
        )
      }

      const related = (relatedModulesByView[view] ?? []).filter(
        (id) => id === 'settings' || visibleModules.has(id),
      )
      if (related.length > 0 && view !== 'home' && openProject) {
        sectionItems.push({
          id: 'sec-jump-related',
          label: 'Jump to section',
          icon: 'nav',
          submenu: related.map((targetId) => ({
            id: `jump-${targetId}`,
            label: navItemLabel(targetId),
            icon: 'open',
            onSelect: () => navigateTo(targetId),
          })),
        })
      }

      if (sectionItems.length > 0) {
        groupLists.push([{ id: 'section-actions', label: viewLabel(view), items: sectionItems }])
      }
    }

    // 4. Global workspace utilities
    const globalItems: ContextMenuItem[] = []
    if (view !== 'home') {
      globalItems.push(
        {
          id: 'global-undo',
          label: copy.undo,
          icon: 'undo',
          shortcut: 'Ctrl+Z',
          disabled: !library.canUndo(),
          onSelect: () => void undo(),
        },
        {
          id: 'global-redo',
          label: copy.redo,
          icon: 'redo',
          shortcut: 'Ctrl+Y',
          disabled: !library.canRedo(),
          onSelect: () => void redo(),
        },
      )
      if (openProject) {
        globalItems.push(
          {
            id: 'global-search',
            label: 'Search project',
            icon: 'search',
            shortcut: 'Ctrl+K',
            onSelect: () => dispatchOpenProjectSearch(),
          },
          {
            id: 'global-save',
            label: supported ? copy.saveProjectFile : copy.downloadProjectFile,
            icon: 'save',
            shortcut: 'Ctrl+S',
            onSelect: () => void saveFile(),
          },
        )
      }
    }

    globalItems.push({
      id: 'global-theme',
      label: copy.theme,
      icon: 'theme',
      submenu: [
        {
          id: 'theme-system',
          label: copy.themeSystem,
          icon: 'system',
          checked: themeChoice === 'system',
          onSelect: () => chooseTheme('system'),
        },
        {
          id: 'theme-light',
          label: copy.themeLight,
          icon: 'sun',
          checked: themeChoice === 'light',
          onSelect: () => chooseTheme('light'),
        },
        {
          id: 'theme-dark',
          label: copy.themeDark,
          icon: 'moon',
          checked: themeChoice === 'dark',
          onSelect: () => chooseTheme('dark'),
        },
      ],
    })

    globalItems.push(
      {
        id: 'global-tooltips',
        label: copy.helpTipsLabel,
        icon: 'info',
        checked: tooltipsEnabled,
        onSelect: () => toggleTooltips(!tooltipsEnabled),
      },
      {
        id: 'global-shortcuts',
        label: copy.shortcutsHeading,
        icon: 'shortcuts',
        shortcut: '?',
        onSelect: () => {
          shortcutsTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
          setShortcutsOpen(true)
        },
      },
    )

    const hasBrandHome = contributions.some((item) => item.groups.some((group) => group.id === 'brand-actions'))
    if (view !== 'home' && !hasBrandHome) {
      globalItems.push({
        id: 'global-home',
        label: copy.openProjectsHome,
        icon: 'home',
        onSelect: () => navigateTo('home'),
      })
    }

    groupLists.push([{ id: 'global-workspace', label: 'Workspace', items: globalItems }])

    const mergedGroups = mergeContextMenuGroups(groupLists)
    if (mergedGroups.length === 0) return

    const feedbackSectionFromContribution = contributions.find((item) => item.feedbackSection)?.feedbackSection
    const feedbackSectionFromLink =
      !primaryContribution && inspection.linkEl
        ? (() => {
            const href = inspection.linkEl.getAttribute('href') ?? ''
            return href.startsWith('#/') ? viewFromHash(href) : undefined
          })()
        : undefined
    const feedbackSection: ViewId = feedbackSectionFromContribution ?? feedbackSectionFromLink ?? view

    setContextMenu({
      x: event.clientX,
      y: event.clientY,
      contextLabel,
      contextDetail,
      phase: phaseOverride ?? currentViewPhase?.id ?? (view === 'home' ? 'project' : undefined),
      surface: surfaceOverride ?? (isMoodBoardWorkspace ? 'whiteboard' : 'default'),
      groups: mergedGroups,
      pinnedAction: feedbackOpen
        ? undefined
        : {
            id: 'global-feedback',
            label: copy.feedbackHeading,
            icon: 'feedback',
            badge: viewLabel(feedbackSection),
            prominent: true,
            onSelect: () => {
              feedbackTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
              setFeedbackInitialArea(feedbackAreaForView(feedbackSection))
              setFeedbackOpen(true)
            },
          },
      anchorDialog: inspection.anchorDialog,
    })
  }

  return (
    <div
      className={
        isScriptWorkspace
          ? 'app app-script'
          : isMoodBoardWorkspace
            ? 'app app-moodboard'
            : isIdeasWorkspace
              ? 'app app-ideas'
              : 'app'
      }
      onContextMenu={handleRootContextMenu}
      onTouchStart={(event) => {
        if (posture !== 'phone' || view === 'home') return
        if (event.touches.length !== 1) {
          touchStartRef.current = null
          return
        }
        const touch = event.touches[0]
        if (!touch) return
        if (phoneDrawer === 'none' && shouldIgnorePhoneSwipeTarget(event.target, event.currentTarget)) {
          touchStartRef.current = null
          return
        }
        const scrollSnapshots =
          phoneDrawer === 'none' ? captureHorizontalScrollAncestors(event.target, event.currentTarget) : []
        touchStartRef.current = { x: touch.clientX, y: touch.clientY, scrollSnapshots }
      }}
      onTouchEnd={(event) => {
        if (posture !== 'phone' || view === 'home' || !touchStartRef.current) return
        const touch = event.changedTouches[0]
        const start = touchStartRef.current
        touchStartRef.current = null
        if (!touch) return
        if (didHorizontalScrollChange(start.scrollSnapshots)) return
        if (phoneDrawer === 'none' && window.getSelection()?.toString()) return
        const nextDrawer = resolvePhoneDrawerSwipe({
          startX: start.x,
          startY: start.y,
          endX: touch.clientX,
          endY: touch.clientY,
          viewportWidth: window.innerWidth,
          currentDrawer: phoneDrawer,
        })
        if (nextDrawer !== null) setPhoneDrawer(nextDrawer)
      }}
      onTouchCancel={() => {
        touchStartRef.current = null
      }}
    >
      {view !== 'home' && openProject ? (
        <input
          ref={mergeFileRef}
          type="file"
          className="file-input"
          tabIndex={-1}
          aria-hidden="true"
          accept=".avps,application/zip"
          onChange={(event) => {
            void mergeIncomingFile(event.target.files?.[0])
            event.target.value = ''
          }}
        />
      ) : null}
      {updateReady && !exporting ? (
        <div className="update-banner">
          <p>{copy.updateReady}</p>
          <button type="button" className="primary" onClick={() => void reloadReadyUpdate()}>
            {copy.reload}
          </button>
        </div>
      ) : null}
      <OpenBetaExportNotice />
      <div className={view === 'home' ? 'shell home-shell' : 'shell'}>
        <header className="topbar">
          <div className="topbar-left">
            <a
              className="brand"
              href="#/home"
              onContextMenu={(event) => {
                contributeContextMenu(event, {
                  contextLabel: copy.appName,
                  contextDetail: 'Home',
                  phase: 'project',
                  feedbackSection: 'home',
                  suppressSectionDefaults: true,
                  groups: [
                    {
                      id: 'brand-actions',
                      items: [
                        {
                          id: 'brand-home',
                          label: copy.openProjectsHome,
                          icon: 'home',
                          disabled: view === 'home',
                          onSelect: () => navigateTo('home'),
                        },
                        {
                          id: 'brand-settings',
                          label: navItemLabel('settings'),
                          icon: 'open',
                          disabled: view === 'settings',
                          onSelect: () => navigateTo('settings'),
                        },
                      ],
                    },
                  ],
                })
              }}
            >
              <img className="brand-mark" src={`${import.meta.env.BASE_URL}icon.svg`} alt="" aria-hidden="true" />
              <span>{copy.appName}</span>
            </a>
            {view !== 'home' && openProject ? (
              <p
                className="project-title"
                onContextMenu={(event) => {
                  contributeContextMenu(event, {
                    contextLabel: openProject.title,
                    contextDetail: 'Project',
                    phase: 'project',
                    suppressSectionDefaults: true,
                    groups: [
                      {
                        id: 'project-title-actions',
                        items: [
                          {
                            id: 'project-copy-title',
                            label: 'Copy project title',
                            icon: 'copy',
                            onSelect: () => {
                              void copyTextToClipboard(openProject.title)
                              setStatus('Project title copied.')
                            },
                          },
                          {
                            id: 'project-settings-jump',
                            label: 'Project settings',
                            icon: 'open',
                            onSelect: () => navigateTo('settings'),
                          },
                          {
                            id: 'project-sync-share',
                            label: copy.syncSendFile,
                            icon: 'export',
                            onSelect: () => void sendSyncUpdate(),
                          },
                        ],
                      },
                    ],
                  })
                }}
              >
                {openProject.title}
              </p>
            ) : null}
          </div>
          <div className="topbar-center">
            {view !== 'home' ? (
              <ProjectSearch project={openProject} contacts={allContacts} onSelect={handleSearchSelect} />
            ) : null}
          </div>
          <div className="topbar-right">
            {LiveSyncFeature ? (
              <>
                <span ref={setLiveSyncTopbarSlot} className="sync-pill-slot" />
                <Suspense fallback={null}>
                  <LiveSyncFeature
                    openProject={openProject ?? null}
                    view={view}
                    sceneId={pickedSceneId ?? undefined}
                    topbarSlot={liveSyncTopbarSlot}
                    settingsSlot={liveSyncSettingsSlot}
                    pushCommandRef={liveSyncPushRef}
                    onApplyRemote={library.applyRemote}
                    onLoadRemoteProject={handleLoadRemoteProject}
                    onNavigateView={(target) => {
                      const match = navItems.find(([key]) => key === target)
                      if (match) navigateTo(match[0])
                    }}
                    onNavigateSettings={() => navigateTo('settings')}
                    onStatusMessage={setStatus}
                  />
                </Suspense>
              </>
            ) : null}
            <p className="status" role="status">
              {status}
            </p>
            {posture !== 'phone' ? (
              <button
                type="button"
                className="help-tips-toggle"
                aria-pressed={tooltipsEnabled}
                onClick={() => toggleTooltips(!tooltipsEnabled)}
              >
                {copy.helpTipsLabel}
              </button>
            ) : null}
            <button
              type="button"
              className="feedback-topbar-btn"
              onClick={(event) => {
                feedbackTrigger.current = event.currentTarget
                setFeedbackInitialArea(feedbackAreaForView(view))
                setFeedbackOpen(true)
              }}
            >
              {copy.feedbackLabel}
            </button>
            <button type="button" className="primary" disabled={!openProject} onClick={() => void saveFile()}>
              {supported ? copy.saveProjectFile : copy.downloadProjectFile}
            </button>
          </div>
        </header>
        {view === 'home' ? null : posture === 'phone' ? (
          <>
            {phoneDrawer !== 'none' ? (
              <div
                className="drawer-scrim"
                aria-hidden="true"
                onClick={() => setPhoneDrawer('none')}
              />
            ) : null}
            <aside
              className={phoneDrawer === 'nav' ? 'phone-drawer phone-drawer-left open' : 'phone-drawer phone-drawer-left'}
              aria-label={copy.navSectionsLabel}
              hidden={phoneDrawer !== 'nav'}
            >
              <div className="drawer-header">
                <strong>{copy.navSectionsLabel}</strong>
                <button type="button" onClick={() => setPhoneDrawer('none')}>
                  {copy.close}
                </button>
              </div>
              <div className="drawer-scroll">
                {visiblePhases.map((phase) => (
                  <div key={phase.id} className="nav-phase" data-phase={phase.id}>
                    <p className="drawer-phase-label">
                      <PhaseIcon id={phase.id} />
                      <span>{phase.label}</span>
                    </p>
                    <div className="nav-phase-items">
                      {phase.items.map((id) => (
                        <a
                          key={id}
                          href={`#/${id}`}
                          aria-current={view === id ? 'page' : undefined}
                          onClick={() => setPhoneDrawer('none')}
                        >
                          {navItemLabel(id)}
                        </a>
                      ))}
                    </div>
                  </div>
                ))}
                {openProject ? (
                  <div className="drawer-toolkit-footer">
                    <button
                      type="button"
                      className="nav-manage-tools-btn"
                      onClick={(event) => {
                        toolkitTrigger.current = event.currentTarget
                        setPhoneDrawer('none')
                        setToolkitOpen(true)
                      }}
                    >
                      {hiddenCount > 0
                        ? fill(copy.workspaceMoreToolsCount, { n: String(hiddenCount) })
                        : copy.workspaceManageTools}
                    </button>
                  </div>
                ) : null}
              </div>
            </aside>
            <aside
              className={
                phoneDrawer === 'details' ? 'phone-drawer phone-drawer-right open' : 'phone-drawer phone-drawer-right'
              }
              aria-label={copy.detailsDrawerToggle}
              hidden={phoneDrawer !== 'details'}
            >
              <div className="drawer-header">
                <strong>{copy.detailsDrawerToggle}</strong>
                <button type="button" onClick={() => setPhoneDrawer('none')}>
                  {copy.close}
                </button>
              </div>
              <div className="drawer-scroll">
                <div className="drawer-stack">
                  <button
                    type="button"
                    aria-pressed={tooltipsEnabled}
                    onClick={() => toggleTooltips(!tooltipsEnabled)}
                  >
                    {copy.helpTipsLabel}
                  </button>
                  <button type="button" disabled={!openProject} onClick={() => void sendSyncUpdate()}>
                    {copy.syncSendFile}
                  </button>
                  <button
                    type="button"
                    disabled={!openProject}
                    onClick={() => mergeFileRef.current?.click()}
                  >
                    {copy.syncMergeFile}
                  </button>
                  <a href="#/settings" onClick={() => setPhoneDrawer('none')}>
                    {navItemLabel('settings')}
                  </a>
                </div>
              </div>
            </aside>
            <nav className="nav phone-bottom-bar" aria-label={copy.appName}>
              <button
                type="button"
                aria-expanded={phoneDrawer === 'nav'}
                onClick={() => setPhoneDrawer((current) => (current === 'nav' ? 'none' : 'nav'))}
              >
                {copy.navSectionsLabel}
              </button>
              <a href="#/ideas" aria-current={view === 'ideas' ? 'page' : undefined}>
                {navItemLabel('ideas')}
              </a>
              <button
                type="button"
                aria-expanded={phoneDrawer === 'details'}
                onClick={() => setPhoneDrawer((current) => (current === 'details' ? 'none' : 'details'))}
              >
                {copy.detailsDrawerToggle}
              </button>
            </nav>
          </>
        ) : (
          <nav className="nav nav-unified" aria-label={copy.appName}>
            <div className="nav-rail" role="group" aria-label={copy.navSectionsLabel}>
              {visiblePhases.map((phase) => {
                const isOpen = openPhaseId === phase.id
                const hasCurrent = currentViewPhase?.id === phase.id
                return (
                  <div
                    key={phase.id}
                    className={isOpen ? 'nav-section-group open' : 'nav-section-group'}
                    data-phase={phase.id}
                  >
                    <button
                      type="button"
                      data-phase={phase.id}
                      className={
                        isOpen
                          ? 'nav-rail-btn active'
                          : hasCurrent
                            ? 'nav-rail-btn has-current'
                            : 'nav-rail-btn'
                      }
                      aria-pressed={isOpen}
                      aria-expanded={isOpen}
                      title={phase.label}
                      onClick={() => {
                        setOpenPhaseId((current) => (current === phase.id ? null : phase.id))
                      }}
                      onContextMenu={(event) => {
                        contributeContextMenu(event, {
                          contextLabel: `${phase.label} phase`,
                          contextDetail: `${phase.items.length} sections`,
                          phase: phase.id,
                          suppressSectionDefaults: true,
                          groups: [
                            {
                              id: `phase-jump-${phase.id}`,
                              label: phase.label,
                              items: phase.items.map((sectionId) => ({
                                id: `phase-open-${sectionId}`,
                                label: navItemLabel(sectionId),
                                icon: view === sectionId ? 'check' : 'open',
                                checked: view === sectionId,
                                onSelect: () => navigateTo(sectionId),
                              })),
                            },
                          ],
                        })
                      }}
                    >
                      <PhaseIcon id={phase.id} />
                      <span className="nav-rail-label">{phase.label}</span>
                      <svg className="nav-rail-chevron" viewBox="0 0 16 16" aria-hidden="true">
                        <path
                          d="M4.5 6.25 8 9.75l3.5-3.5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                    <div
                      className={isOpen ? 'nav-phase-collapse open' : 'nav-phase-collapse'}
                      aria-hidden={!isOpen}
                    >
                      <div className="nav-phase-collapse-inner">
                        <div className="nav-phase-items">
                          {phase.items.map((id) => (
                            <a
                              key={id}
                              href={`#/${id}`}
                              tabIndex={isOpen ? undefined : -1}
                              aria-current={view === id ? 'page' : undefined}
                              onContextMenu={(event) => {
                                const moduleLink = `${window.location.origin}${window.location.pathname}#/${id}`
                                const canHide = id !== 'settings' && Boolean(openProject)
                                contributeContextMenu(event, {
                                  contextLabel: navItemLabel(id),
                                  contextDetail: phase.label,
                                  phase: phase.id,
                                  feedbackSection: id,
                                  suppressSectionDefaults: true,
                                  groups: [
                                    {
                                      id: `nav-item-${id}`,
                                      items: [
                                        {
                                          id: `nav-open-${id}`,
                                          label: `Open ${navItemLabel(id)}`,
                                          icon: 'open',
                                          disabled: view === id,
                                          onSelect: () => navigateTo(id),
                                        },
                                        {
                                          id: `nav-copy-${id}`,
                                          label: 'Copy section link',
                                          icon: 'link',
                                          onSelect: () => {
                                            void copyTextToClipboard(moduleLink)
                                            setStatus('Section link copied.')
                                          },
                                        },
                                        ...(canHide && openProject
                                          ? [
                                              {
                                                id: `nav-hide-${id}`,
                                                label: `Hide ${navItemLabel(id)}`,
                                                icon: 'eye-off' as const,
                                                danger: true,
                                                onSelect: () => {
                                                  const workspace = toggleModuleWorkspace(
                                                    openProject.workspace,
                                                    openProject.hiddenModules,
                                                    id as ModuleKey,
                                                    false,
                                                  )
                                                  void changeOpenProject(openProject.id, {
                                                    type: 'set-workspace',
                                                    workspace,
                                                  })
                                                  if (view === id) navigateTo('settings')
                                                },
                                              },
                                            ]
                                          : []),
                                      ],
                                    },
                                  ],
                                })
                              }}
                            >
                              {navItemLabel(id)}
                            </a>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
            {openProject ? (
              <div className="nav-panel-footer">
                <button
                  type="button"
                  className="nav-manage-tools-btn"
                  onClick={(event) => {
                    toolkitTrigger.current = event.currentTarget
                    setToolkitOpen(true)
                  }}
                >
                  {hiddenCount > 0
                    ? fill(copy.workspaceMoreToolsCount, { n: String(hiddenCount) })
                    : copy.workspaceManageTools}
                </button>
              </div>
            ) : null}
          </nav>
        )}
        <main
          className={
            isScriptWorkspace
              ? 'screen screen-script'
              : isMoodBoardWorkspace
                ? 'screen screen-moodboard'
                : isIdeasWorkspace
                  ? 'screen screen-ideas'
                  : 'screen'
          }
        >
          {!isScriptWorkspace && !isMoodBoardWorkspace ? (
            <div className="screen-header">
              {currentViewPhase ? (
                <span className="phase-pill" data-phase={currentViewPhase.id}>
                  {currentViewPhase.label}
                </span>
              ) : null}
              <h1 ref={headingRef} tabIndex={-1}>
                {viewLabel(view)}
              </h1>
            </div>
          ) : null}
          {view === 'home' ? (
            <Home
              library={library}
              onOpen={open}
              onImport={pickScript}
              focusHeading={() => headingRef.current?.focus()}
            />
          ) : null}
          <ImportScreen
            visible={view === 'script'}
            hasScript={Boolean(openProject?.script)}
            externalTrigger={isScriptWorkspace}
            project={openProject}
            registerPick={registerPick}
            registerExpand={registerExpandImport}
            onAccept={acceptImport}
            onMerge={mergeImport}
            onReplace={replaceImport}
          />
          {view === 'script' && openProject ? (
            <Suspense fallback={null}>
              <ScriptEditor
                key={openProject.activeEpisodeId ?? 'single'}
                project={openProject}
                scriptInk={scriptInk}
                titleHeading={
                  isScriptWorkspace ? (
                    <h1 ref={headingRef} tabIndex={-1} className="script-page-title">
                      {viewLabel(view)}
                    </h1>
                  ) : undefined
                }
                onCommand={(command) => {
                  void changeOpenProject(openProject.id, command)
                }}
                settingsMenu={
                  openProject.script ? (
                    <ScriptSettings
                      locked={openProject.script.locked}
                      onLock={(locked) => {
                        void changeOpenProject(openProject.id, { type: 'set-script-locked', locked })
                      }}
                      onOpenImport={() => expandImportRef.current()}
                      moresAndContinueds={Boolean(openProject.settings.moresAndContinueds)}
                      sceneContinueds={Boolean(openProject.settings.sceneContinueds)}
                      onToggleMores={(enabled) => {
                        void changeOpenProject(openProject.id, {
                          type: 'set-settings',
                          settings: { moresAndContinueds: enabled },
                        })
                      }}
                      onToggleSceneContinueds={(enabled) => {
                        void changeOpenProject(openProject.id, {
                          type: 'set-settings',
                          settings: { sceneContinueds: enabled },
                        })
                      }}
                    >
                      <Suspense fallback={null}>
                        <ExportScript project={openProject} />
                      </Suspense>
                    </ScriptSettings>
                  ) : null
                }
              />
            </Suspense>
          ) : null}
          {view === 'episodes' ? (
            <Suspense fallback={null}>
              <Episodes
                project={openProject}
                onCommand={(command) => {
                  if (!openProject) return
                  void changeOpenProject(openProject.id, command)
                }}
                onOpenScript={() => navigateTo('script')}
              />
            </Suspense>
          ) : null}
          {view === 'ideas' || view === 'location-scout' ? (
            <Suspense fallback={null}>
              <FieldCapture
                key={view}
                project={openProject}
                mode={view === 'location-scout' ? 'scout' : 'ideas'}
                onCommand={(command) => {
                  if (!openProject) return
                  void changeOpenProject(openProject.id, command)
                }}
              />
            </Suspense>
          ) : null}
          {view === 'previs' ? (
            <Suspense fallback={null}>
              <PrevisEditor
                project={openProject}
                onCommand={(command) => {
                  if (!openProject) return
                  void changeOpenProject(openProject.id, command)
                }}
              />
            </Suspense>
          ) : null}
          {view === 'breakdown' ? (
            <div className="breakdown-shell">
              {openProject ? (
                <div className="subnav-tabs" role="tablist" aria-label={navItemLabel('breakdown')}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={breakdownTab === 'scenes'}
                    onClick={() => setBreakdownTab('scenes')}
                  >
                    {copy.breakdownTabScenes}
                    {openProject.scenes.length > 0 ? (
                      <span className="subnav-badge">{openProject.scenes.length}</span>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={breakdownTab === 'elements'}
                    onClick={() => setBreakdownTab('elements')}
                  >
                    {copy.breakdownTabElements}
                    {openProject.elements.length > 0 ? (
                      <span className="subnav-badge">{openProject.elements.length}</span>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={breakdownTab === 'categories'}
                    onClick={() => setBreakdownTab('categories')}
                  >
                    {copy.breakdownTabCategories}
                    <span className="subnav-badge">{openProject.categories.length}</span>
                  </button>
                </div>
              ) : null}
              {!openProject || breakdownTab === 'scenes' ? (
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
                    void changeOpenProject(openProject.id, {
                      type: 'add-scene',
                      scene: insertedScene(newId(), number),
                      afterSceneId: sceneId,
                    })
                  }}
                  onOmit={(sceneId, omitted) => {
                    if (!openProject) return
                    void changeOpenProject(openProject.id, { type: 'omit-scene', sceneId, omitted })
                  }}
                  onNumber={(sceneId, number) => {
                    if (!openProject) return
                    void changeOpenProject(openProject.id, { type: 'update-scene', sceneId, patch: { number } })
                  }}
                  onCommand={(command) => {
                    if (!openProject) return
                    void changeOpenProject(openProject.id, command)
                  }}
                  sceneId={pickedSceneId}
                  selectedElementId={profileElementId}
                  onSelectScene={setPickedSceneId}
                  onOpenElement={(elementId) => {
                    setProfileElementId(elementId)
                    setBreakdownTab('elements')
                  }}
                  onImportScript={pickScript}
                  onFocusHeading={() => headingRef.current?.focus()}
                />
              ) : null}
              <Suspense fallback={null}>
                {openProject && breakdownTab !== 'scenes' ? (
                  <Categories
                    project={openProject}
                    sectionMode={breakdownTab === 'categories' ? 'categories' : 'elements'}
                    profileElementId={profileElementId}
                    onProfile={setProfileElementId}
                    onSelectScene={(sceneId) => {
                      setPickedSceneId(sceneId)
                      setBreakdownTab('scenes')
                    }}
                    onUndo={() => void undo()}
                    onCommand={(command) => {
                      void changeOpenProject(openProject.id, command)
                    }}
                  />
                ) : null}
              </Suspense>
            </div>
          ) : null}
          <Suspense fallback={null}>
            {view === 'elements' ? (
              openProject ? (
                <Categories
                  project={openProject}
                  showPrepTabs
                  profileElementId={profileElementId}
                  onProfile={setProfileElementId}
                  onSelectScene={(sceneId) => {
                    setPickedSceneId(sceneId)
                    window.location.hash = '#/breakdown'
                  }}
                  onUndo={() => void undo()}
                  onCommand={(command) => {
                    void changeOpenProject(openProject.id, command)
                  }}
                />
              ) : (
                <p>{copy.elementsEmpty}</p>
              )
            ) : null}
            {view === 'casting' ? (
              <Casting
                project={openProject}
                onCommand={(command) => {
                  if (!openProject) return
                  void changeOpenProject(openProject.id, command)
                }}
                onOpenSides={() => {
                  window.location.hash = '#/sides'
                }}
              />
            ) : null}
            {view === 'pipeline' ? (
              <Pipeline
                project={openProject}
                onCommand={(command) => {
                  if (!openProject) return
                  void changeOpenProject(openProject.id, command)
                }}
              />
            ) : null}
            {view === 'stripboard' ? (
              <Stripboard
                project={openProject}
                onUndo={() => void undo()}
                onCommand={(command) => {
                  if (!openProject) return
                  void changeOpenProject(openProject.id, command)
                }}
              />
            ) : null}
            {view === 'dood' ? (
              <DayOutOfDays
                project={openProject}
                onCommand={(command) => {
                  if (!openProject) return
                  void changeOpenProject(openProject.id, command)
                }}
              />
            ) : null}
            {view === 'calendar' ? (
              <Calendar
                project={openProject}
                onCommand={(command) => {
                  if (!openProject) return
                  void changeOpenProject(openProject.id, command)
                }}
              />
            ) : null}
            {view === 'tasks' ? (
              <TaskBoard
                project={openProject}
                onCommand={(command) => {
                  if (!openProject) return
                  void changeOpenProject(openProject.id, command)
                }}
              />
            ) : null}
            {view === 'budget' ? (
              <Budget
                project={openProject}
                onCommand={(command) => {
                  if (!openProject) return
                  void changeOpenProject(openProject.id, command)
                }}
              />
            ) : null}
            {view === 'mood-boards' ? (
              <MoodBoards
                project={openProject}
                titleHeading={
                  isMoodBoardWorkspace ? (
                    <h1 ref={headingRef} tabIndex={-1}>
                      {viewLabel(view)}
                    </h1>
                  ) : undefined
                }
                onCommand={(command) => {
                  if (!openProject) return
                  void changeOpenProject(openProject.id, command)
                }}
              />
            ) : null}
            {view === 'shot-lists' ? (
              <ShotLists
                project={openProject}
                onCommand={(command) => {
                  if (!openProject) return
                  void changeOpenProject(openProject.id, command)
                }}
              />
            ) : null}
            {view === 'storyboards' ? (
              <Storyboards
                project={openProject}
                onCommand={(command) => {
                  if (!openProject) return
                  void changeOpenProject(openProject.id, command)
                }}
              />
            ) : null}
            {view === 'floor-plans' ? (
              <FloorPlans
                project={openProject}
                onCommand={(command) => {
                  if (!openProject) return
                  void changeOpenProject(openProject.id, command)
                }}
              />
            ) : null}
            {view === 'reports' ? <Reports project={openProject} /> : null}
            {view === 'call-sheets' ? (
              <CallSheets
                project={openProject}
                onCommand={(command) => {
                  if (!openProject) return
                  void changeOpenProject(openProject.id, command)
                }}
              />
            ) : null}
            {view === 'set-log' ? (
              <SetLog
                project={openProject}
                onCommand={(command) => {
                  if (!openProject) return
                  void changeOpenProject(openProject.id, command)
                }}
              />
            ) : null}
            {view === 'sides' ? <Sides project={openProject} /> : null}
            {view === 'contacts' ? (
              <Contacts
                project={openProject}
                projects={library.records ? library.records.map((row) => row.project) : null}
                onCommand={(projectId, command) => changeOpenProject(projectId, command)}
              />
            ) : null}
            {view === 'locations' ? (
              <Locations
                project={openProject}
                onCommand={(command) => {
                  if (!openProject) return
                  void changeOpenProject(openProject.id, command)
                }}
              />
            ) : null}
          </Suspense>
          {view === 'settings' ? (
            <>
              <Appearance
                choice={themeChoice}
                density={density}
                onChoice={chooseTheme}
                tooltipsEnabled={tooltipsEnabled}
                onTooltips={toggleTooltips}
                persistenceDenied={library.persistenceDenied}
              />
              <EditorPrefsPanel
                scriptInk={scriptInk}
                saveReminderMin={saveReminderMin}
                onInk={(mode) => setScriptInk(writeScriptInk(mode))}
                onReminder={(minutes) => setSaveReminderMin(writeSaveReminder(minutes))}
              />
              {openProject ? (
                <ProjectToolkitPanel
                  project={openProject}
                  onCommand={(command) => {
                    void changeOpenProject(openProject.id, command)
                  }}
                  onOpenModule={(moduleId) => navigateTo(moduleId)}
                  onStatus={setStatus}
                />
              ) : null}
              {openProject ? (
                <ProjectSettingsPanel
                  project={openProject}
                  onCommand={(command) => {
                    void changeOpenProject(openProject.id, command)
                  }}
                />
              ) : null}
              <ExportProject
                project={openProject}
                hasFileHandle={hasFileHandle}
                onReloadFromDisk={async () => {
                  if (!openProject) return
                  const result = await library.reloadFromDisk(openProject.id)
                  if (result.kind === 'reloaded') {
                    setEditedSinceSave(false)
                    if (result.id !== openProject.id) setOpenId(result.id)
                  }
                }}
                onStatus={setStatus}
              />
              {LiveSyncFeature ? <div ref={setLiveSyncSettingsSlot} /> : null}
              <section>
                <h2>{copy.syncHeading}</h2>
                <p className="help">{copy.syncHelp}</p>
                <div className="export-actions">
                  <button type="button" disabled={!openProject} onClick={() => void sendSyncUpdate()}>
                    {copy.syncSendFile}
                  </button>
                  <button
                    type="button"
                    disabled={!openProject}
                    onClick={() => mergeFileRef.current?.click()}
                  >
                    {copy.syncMergeFile}
                  </button>
                </div>
              </section>
              <Suspense fallback={null}>
                <StudioBinderImport
                  project={openProject}
                  onCommand={(command) => {
                    if (!openProject) return
                    return changeOpenProject(openProject.id, command)
                  }}
                />
              </Suspense>
              <section>
                <h2>{copy.shortcutsHeading}</h2>
                <button
                  type="button"
                  onClick={(event) => {
                    shortcutsTrigger.current = event.currentTarget
                    setShortcutsOpen(true)
                  }}
                >
                  {copy.openShortcuts}
                </button>
              </section>
            </>
          ) : null}
        </main>
      </div>
      {shortcutsOpen ? (
        <ShortcutsDialog
          onClose={() => {
            setShortcutsOpen(false)
            const trigger = shortcutsTrigger.current
            shortcutsTrigger.current = null
            trigger?.focus()
          }}
        />
      ) : null}
      {toolkitOpen && openProject ? (
        <ProjectToolkitDialog
          project={openProject}
          onCommand={(command) => {
            void changeOpenProject(openProject.id, command)
          }}
          onOpenModule={(moduleId) => navigateTo(moduleId)}
          onStatus={setStatus}
          onClose={() => {
            setToolkitOpen(false)
            const trigger = toolkitTrigger.current
            toolkitTrigger.current = null
            requestAnimationFrame(() => trigger?.focus())
          }}
        />
      ) : null}
      {feedbackOpen ? (
        <FeedbackDialog
          view={view}
          initialArea={feedbackInitialArea}
          posture={posture}
          density={density}
          theme={document.documentElement.dataset.theme ?? themeChoice}
          onClose={() => {
            setFeedbackOpen(false)
            setFeedbackInitialArea(undefined)
            const trigger = feedbackTrigger.current
            feedbackTrigger.current = null
            requestAnimationFrame(() => trigger?.focus())
          }}
        />
      ) : null}
      <HelpTooltipLayer enabled={tooltipsEnabled} />
      <ContextMenuLayer menu={contextMenu} onClose={() => setContextMenu(null)} />
    </div>
  )
}

function Appearance({
  choice,
  density,
  onChoice,
  tooltipsEnabled,
  onTooltips,
  persistenceDenied,
}: {
  choice: ThemeChoice
  density: DensityMode
  onChoice: (choice: ThemeChoice) => void
  tooltipsEnabled: boolean
  onTooltips: (enabled: boolean) => void
  persistenceDenied: boolean
}) {
  const options: { value: ThemeChoice; label: string }[] = [
    { value: 'system', label: copy.themeSystem },
    { value: 'light', label: copy.themeLight },
    { value: 'dark', label: copy.themeDark },
  ]
  return (
    <section className="settings-form">
      <h2>{copy.appearance}</h2>
      <SegmentedRadioGroup
        name="theme"
        legend={copy.theme}
        value={choice}
        options={options}
        onChange={onChoice}
      />
      <ToggleSwitch checked={tooltipsEnabled} onChange={onTooltips} label={copy.helpTipsSetting} />
      <p className="help">{copy.themeHelp}</p>
      {persistenceDenied ? <p className="help">{copy.storageMayClear}</p> : null}
      <p className="layout-line" data-testid="layout-line">
        {densitySentence(density)}
      </p>
    </section>
  )
}

function ExportProject({
  project,
  hasFileHandle,
  onReloadFromDisk,
  onStatus,
}: {
  project: Project | undefined
  hasFileHandle: boolean
  onReloadFromDisk: () => Promise<void>
  onStatus: (message: string) => void
}) {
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
  async function onExportZip() {
    if (!project || busy.current) return
    busy.current = true
    setHolding(true)
    markExporting(true)
    try {
      const contacts = await listContacts().catch(() => [])
      const result = await saveFullBundleZip(project, contacts)
      if (result === 'saved') onStatus(copy.fullArchiveSaved)
    } catch {
      // The project stays as it is. A failed save leaves the file unwritten.
    } finally {
      busy.current = false
      setHolding(false)
      markExporting(false)
    }
  }
  async function onReload() {
    if (!project || !hasFileHandle || busy.current) return
    busy.current = true
    setHolding(true)
    try {
      await onReloadFromDisk()
    } finally {
      busy.current = false
      setHolding(false)
    }
  }
  return (
    <section>
      <h2>{copy.exportHeading}</h2>
      <div className="export-actions">
        <button type="button" disabled={!project || holding} onClick={() => void onExport()}>
          {copy.exportEverything}
        </button>
        <button type="button" disabled={!project || holding} onClick={() => void onExportZip()}>
          {copy.exportFullArchive}
        </button>
        <button
          type="button"
          disabled={!project || !hasFileHandle || holding}
          onClick={() => void onReload()}
        >
          {copy.reloadFromDisk}
        </button>
      </div>
      {project ? <p className="help">{copy.reloadFromDiskHelp}</p> : null}
    </section>
  )
}

const commonTimeZones = [
  'America/Los_Angeles',
  'America/Denver',
  'America/Chicago',
  'America/New_York',
  'America/Toronto',
  'America/Vancouver',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Asia/Tokyo',
  'Australia/Sydney',
  'UTC',
] as const

function EditorPrefsPanel({
  scriptInk,
  saveReminderMin,
  onInk,
  onReminder,
}: {
  scriptInk: ScriptInkMode
  saveReminderMin: SaveReminderMinutes
  onInk: (mode: ScriptInkMode) => void
  onReminder: (minutes: SaveReminderMinutes) => void
}) {
  return (
    <section className="settings-form">
      <h2>{copy.editorHeading}</h2>
      <div className="ui-prop-item">
        <span className="ui-prop-label">{copy.scriptTextStyle}</span>
        <SegmentedControl
          value={scriptInk}
          ariaLabel={copy.scriptTextStyle}
          options={[
            { value: 'default', label: copy.scriptInkDefault },
            { value: 'accent-headings', label: copy.scriptInkAccentHeadings },
            { value: 'muted-action', label: copy.scriptInkMutedAction },
          ]}
          onChange={onInk}
        />
      </div>
      <div className="ui-prop-item">
        <span className="ui-prop-label">{copy.saveReminderLabel}</span>
        <SegmentedControl
          value={String(saveReminderMin) as '0' | '30' | '60'}
          ariaLabel={copy.saveReminderLabel}
          options={[
            { value: '0', label: copy.saveReminderOff },
            { value: '30', label: copy.saveReminder30 },
            { value: '60', label: copy.saveReminder60 },
          ]}
          onChange={(next) => onReminder(Number(next) as SaveReminderMinutes)}
        />
      </div>
    </section>
  )
}

function ProjectSettingsPanel({
  project,
  onCommand,
}: {
  project: Project
  onCommand: (command: Command) => void
}) {
  const paperId = useId()
  const companyId = useId()
  const hoursId = useId()
  const tzId = useId()
  const tzListId = useId()
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

  function changePaper(paper: 'letter' | 'a4') {
    if (paper === project.settings.paper) return
    const profile = profileForPaper(paper)
    const commands: AtomicCommand[] = [
      { type: 'set-settings', settings: { paper, linesPerPage: profile.linesPerPage } },
    ]
    const script = project.script
    if (script && script.source !== 'pdf' && script.fountain.trim()) {
      const map = paginate(script.fountain, profile)
      if (map.scenes.length === project.scenes.length) {
        const scenes = project.scenes.map((scene, index) => {
          const measured = map.scenes[index]
          return measured ? { ...scene, pageStart: measured.pageStart, eighths: measured.eighths } : scene
        })
        commands.push({
          type: 'set-script',
          script: {
            ...script,
            importReport: { ...script.importReport, pageCount: map.pageCount },
          },
          scenes,
        })
      }
    }
    onCommand(commands.length === 1 ? commands[0]! : { type: 'batch', commands })
  }

  return (
    <section className="settings-form">
      <h2>{copy.projectSettingsHeading}</h2>
      <div className="ui-prop-grid">
        <div className="ui-prop-item">
          <label className="ui-prop-label" htmlFor={paperId}>
            {copy.paperSize}
          </label>
          <select
            id={paperId}
            className="ui-select-pill"
            value={project.settings.paper}
            onChange={(event) => changePaper(event.target.value as 'letter' | 'a4')}
          >
            <option value="letter">{copy.paperLetter}</option>
            <option value="a4">{copy.paperA4}</option>
          </select>
        </div>
        <div className="ui-prop-item">
          <label className="ui-prop-label" htmlFor={companyId}>
            {copy.productionCompany}
          </label>
          <InlineInput
            id={companyId}
            key={`${project.id}:company:${project.company ?? ''}`}
            value={project.company ?? ''}
            placeholder={copy.productionCompany}
            onCommit={(raw) => {
              const next = raw.trim()
              if (next === (project.company ?? '')) return
              onCommand({ type: 'set-project-meta', company: next.length === 0 ? null : next })
            }}
          />
        </div>
        <div className="ui-prop-item">
          <label className="ui-prop-label" htmlFor={hoursId}>
            {copy.dayLengthHours}
          </label>
          <StepperInput
            id={hoursId}
            value={project.settings.dayLengthHours}
            min={1}
            max={24}
            step={0.5}
            unit="hrs"
            ariaLabel={copy.dayLengthHours}
            onChange={(hours) => {
              if (!Number.isFinite(hours) || hours <= 0 || hours === project.settings.dayLengthHours) return
              onCommand({ type: 'set-settings', settings: { dayLengthHours: hours } })
            }}
          />
        </div>
        <div className="ui-prop-item">
          <div className="ui-row-between">
            <label className="ui-prop-label" htmlFor={tzId}>
              {copy.timeZone}
            </label>
            <button
              type="button"
              className="ui-chip-btn"
              disabled={project.settings.timeZone === localZone}
              onClick={() => {
                if (localZone && localZone !== project.settings.timeZone) {
                  onCommand({ type: 'set-settings', settings: { timeZone: localZone } })
                }
              }}
            >
              Use local
            </button>
          </div>
          <InlineInput
            id={tzId}
            list={tzListId}
            key={`${project.id}:tz:${project.settings.timeZone}`}
            value={project.settings.timeZone}
            placeholder={localZone}
            onCommit={(raw) => {
              const next = raw.trim()
              if (!next || next === project.settings.timeZone) return
              onCommand({ type: 'set-settings', settings: { timeZone: next } })
            }}
          />
          <datalist id={tzListId}>
            {commonTimeZones.map((zone) => (
              <option key={zone} value={zone} />
            ))}
          </datalist>
        </div>
      </div>
    </section>
  )
}

const shortcutRows = [
  ['Ctrl+K / ⌘K', 'Search entire project'],
  ['Ctrl+Z / Ctrl+Y', 'Undo / redo'],
  ['Ctrl+S', 'Save project file'],
  ['Ctrl+F', 'Find scene or element (breakdown) / find in script (editor)'],
  ['Ctrl+B / I / U', 'Bold, italic, or underline selection (editor)'],
  ['Tab / Shift+Tab', 'Cycle screenplay element or toggle parenthetical (editor)'],
  ['J / K', 'Next / previous scene (breakdown)'],
  ['1 to 9', 'Tag selected text as category 1 to 9 (breakdown)'],
  ['Space / Arrows / Esc', 'Pick up, move, drop, or cancel strip'],
  ['Ctrl+= / Ctrl+-', 'Zoom stripboard'],
  ['D', 'Add day break after focused strip'],
  ['?', 'Open shortcuts list'],
] as const

function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    closeRef.current?.focus()
    const onCancel = (event: Event) => {
      event.preventDefault()
      onClose()
    }
    dialog.addEventListener('cancel', onCancel)
    return () => {
      dialog.removeEventListener('cancel', onCancel)
      if (dialog.open) dialog.close()
    }
  }, [onClose])

  return (
    <dialog ref={dialogRef} aria-labelledby="shortcuts-title">
      <h2 id="shortcuts-title">{copy.shortcutsHeading}</h2>
      <dl className="shortcuts-list">
        {shortcutRows.map(([keys, action]) => (
          <div key={keys} className="shortcut-row">
            <dt>
              <kbd>{keys}</kbd>
            </dt>
            <dd>{action}</dd>
          </div>
        ))}
      </dl>
      <div className="dialog-actions">
        <button ref={closeRef} type="button" onClick={onClose}>
          {copy.close}
        </button>
      </div>
    </dialog>
  )
}

function PhaseIcon({ id }: { id: NavPhase['id'] }) {
  if (id === 'write') {
    return (
      <svg className="phase-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M4 15.5L5 11.5L13.5 3L16.5 6L8 14.5L4 15.5Z" />
        <path d="M11.5 5L14.5 8" />
      </svg>
    )
  }
  if (id === 'visualize') {
    return (
      <svg className="phase-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <rect x="3" y="4" width="14" height="12" rx="1.5" />
        <circle cx="8" cy="9" r="1.5" />
        <path d="M4 14L8.5 10.5L12 13L14.5 11L16.5 14" />
      </svg>
    )
  }
  if (id === 'breakdown') {
    return (
      <svg className="phase-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M4 6H16M4 10H12M4 14H15" />
        <circle cx="15" cy="10" r="1.5" />
      </svg>
    )
  }
  if (id === 'plan') {
    return (
      <svg className="phase-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <rect x="3" y="4" width="14" height="12" rx="1.5" />
        <path d="M3 8H17M8 8V16" />
      </svg>
    )
  }
  if (id === 'shoot') {
    return (
      <svg className="phase-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <rect x="3" y="6" width="10" height="8" rx="1.5" />
        <path d="M13 8.5L17 6.5V13.5L13 11.5" />
      </svg>
    )
  }
  return (
    <svg className="phase-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <circle cx="10" cy="10" r="3" />
      <path d="M10 3V5M10 15V17M3 10H5M15 10H17M5.2 5.2L6.6 6.6M13.4 13.4L14.8 14.8M14.8 5.2L13.4 6.6M6.6 13.4L5.2 14.8" />
    </svg>
  )
}

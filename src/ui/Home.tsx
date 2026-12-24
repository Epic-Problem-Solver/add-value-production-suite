import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { pickLibraryFile, pickProjectFile } from '../files/save'
import {
  DEFAULT_PRESET_ID,
  SELECTABLE_PRESETS,
  buildWorkspaceForPreset,
  getProjectFormat,
  getProjectPreset,
  isModuleVisible,
  moduleKeys,
  presetById,
  resolveHiddenModules,
  type ModuleKey,
  type Project,
  type ProjectPresetId,
} from '../model'
import {
  buildLegalTemplate,
  isStudioInventoryKind,
  STUDIO_INVENTORY_KIND_LABELS,
  studioInventoryKindIds,
  type StudioInventoryKindId,
  type StudioSectionId,
} from '../studio'
import type { StoredProject } from '../store/db'
import { copy, deleteProjectConfirm, fill } from './copy'
import { contributeContextMenu, copyTextToClipboard } from './context-menu'
import { moduleLabels, navPhases } from './modules'
import type { useProjectLibrary } from './project-library'
import { ConfirmActionButton, QuietUndoToast } from './studio-primitives'
import { useStudioWorkspace } from './studio-store'
import { SegmentedControl } from './controls'
import { StudioCostumes, StudioProps, StudioStopMotion } from './studio/StudioInventory'
import { StudioGear } from './studio/StudioGear'
import { StudioIdentity } from './studio/StudioIdentity'
import { StudioLegal } from './studio/StudioLegal'
import { StudioPeople } from './studio/StudioPeople'

const StudioSyncFeature = __LIVE_SYNC_ENABLED__ ? lazy(() => import('./StudioSyncFeature')) : null

type Library = ReturnType<typeof useProjectLibrary>

export function Home({
  library,
  onOpen,
  onImport,
  focusHeading,
}: {
  library: Library
  onOpen: (id: string) => void
  onImport: () => void
  focusHeading: () => void
}) {
  const [archivedOpen, setArchivedOpen] = useState(false)
  const [studioSection, setStudioSection] = useState<StudioSectionId>('projects')
  const [selectedLegalDocId, setSelectedLegalDocId] = useState<string | null>(null)
  const studio = useStudioWorkspace()
  const [studioSyncSlot, setStudioSyncSlot] = useState<HTMLDivElement | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<StoredProject | null>(null)
  const [newProjectOpen, setNewProjectOpen] = useState(false)
  const [newProjectTitle, setNewProjectTitle] = useState('')
  const [newProjectPreset, setNewProjectPreset] = useState<ProjectPresetId>(DEFAULT_PRESET_ID)
  const [newProjectModules, setNewProjectModules] = useState<ModuleKey[]>(() => [
    ...presetById(DEFAULT_PRESET_ID).modules,
  ])
  const [creatingProject, setCreatingProject] = useState(false)
  const [openName, setOpenName] = useState('')
  const [libraryBusy, setLibraryBusy] = useState(false)
  const groupListId = useId()
  const openRef = useRef<HTMLInputElement>(null)
  const importAllRef = useRef<HTMLInputElement>(null)
  const deleteTrigger = useRef<HTMLButtonElement | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const keepRef = useRef<HTMLButtonElement>(null)
  const newProjectTrigger = useRef<HTMLButtonElement | null>(null)
  const newProjectDialogRef = useRef<HTMLDialogElement>(null)
  const newProjectInputRef = useRef<HTMLInputElement>(null)

  const closeDelete = useCallback(() => {
    setPendingDelete(null)
    const trigger = deleteTrigger.current
    deleteTrigger.current = null
    trigger?.focus()
  }, [])

  const closeNewProject = useCallback((restoreFocus = true) => {
    if (newProjectDialogRef.current?.open) newProjectDialogRef.current.close()
    setNewProjectOpen(false)
    setNewProjectTitle('')
    setNewProjectPreset(DEFAULT_PRESET_ID)
    setNewProjectModules([...presetById(DEFAULT_PRESET_ID).modules])
    setCreatingProject(false)
    const trigger = newProjectTrigger.current
    newProjectTrigger.current = null
    if (restoreFocus) trigger?.focus()
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!pendingDelete || !dialog) return
    if (!dialog.open) dialog.showModal()
    keepRef.current?.focus()
    const onCancel = (event: Event) => {
      event.preventDefault()
      closeDelete()
    }
    dialog.addEventListener('cancel', onCancel)
    return () => {
      dialog.removeEventListener('cancel', onCancel)
      if (dialog.open) dialog.close()
    }
  }, [closeDelete, pendingDelete])

  useEffect(() => {
    const dialog = newProjectDialogRef.current
    if (!newProjectOpen || !dialog) return
    if (!dialog.open) dialog.showModal()
    newProjectInputRef.current?.focus()
    const onCancel = (event: Event) => {
      event.preventDefault()
      closeNewProject()
    }
    dialog.addEventListener('cancel', onCancel)
    return () => {
      dialog.removeEventListener('cancel', onCancel)
      if (dialog.open) dialog.close()
    }
  }, [closeNewProject, newProjectOpen])

  function pickNewProjectPreset(presetId: ProjectPresetId) {
    setNewProjectPreset(presetId)
    setNewProjectModules([...presetById(presetId).modules])
  }

  function toggleNewProjectModule(key: ModuleKey, enabled: boolean) {
    setNewProjectModules((current) => {
      if (enabled) return current.includes(key) ? current : [...current, key]
      return current.filter((item) => item !== key)
    })
  }

  async function submitNewProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = newProjectTitle.trim()
    if (!trimmed || creatingProject) return
    setCreatingProject(true)
    const format =
      newProjectModules.includes('episodes') || presetById(newProjectPreset).format === 'episodic'
        ? 'episodic'
        : 'film'
    const workspace = buildWorkspaceForPreset(newProjectPreset, {
      format,
      visibleModules: newProjectModules,
    })
    const id = await library.create(trimmed, workspace)
    if (id) {
      closeNewProject(false)
      onOpen(id)
    } else {
      setCreatingProject(false)
    }
  }

  const records = library.records
  const active = records?.filter((row) => !row.project.archived) ?? []
  const archived = records?.filter((row) => row.project.archived) ?? []
  const shown = archivedOpen ? [...active, ...archived] : active
  const allProjects = useMemo(() => (records ?? []).map((row) => row.project), [records])

  const hiddenStudio = studio.workspace.profile.hiddenSections
  const visibleInventoryKinds = studioInventoryKindIds.filter(
    (kind) => !hiddenStudio.includes('inventory') && !hiddenStudio.includes(kind),
  )
  const inventoryCount =
    studio.workspace.gearItems.length +
    studio.workspace.propItems.length +
    studio.workspace.costumeItems.length +
    studio.workspace.stopMotionItems.length
  const inventoryKindCounts: Record<StudioInventoryKindId, number> = {
    gear: studio.workspace.gearItems.length,
    props: studio.workspace.propItems.length,
    costumes: studio.workspace.costumeItems.length,
    'stop-motion': studio.workspace.stopMotionItems.length,
  }
  const allStudioNav: readonly { id: StudioSectionId; label: string; count?: number }[] = [
    { id: 'projects', label: 'Projects', count: records !== null ? active.length : undefined },
    { id: 'inventory', label: 'Inventory', count: inventoryCount },
    {
      id: 'people',
      label: 'Crew & Clients',
      count: studio.contacts.length + studio.workspace.clients.length,
    },
    { id: 'legal', label: 'Legal & Contracts', count: studio.workspace.legalDocs.length },
    { id: 'identity', label: 'Studio Identity' },
  ]
  const visibleStudioNav = allStudioNav.filter((item) => {
    if (item.id === 'projects') return true
    if (item.id === 'inventory') return visibleInventoryKinds.length > 0
    return !hiddenStudio.includes(item.id)
  })

  const requestedSection: StudioSectionId = (() => {
    if (studioSection === 'inventory' || isStudioInventoryKind(studioSection)) {
      if (visibleInventoryKinds.length === 0) return 'projects'
      if (isStudioInventoryKind(studioSection) && visibleInventoryKinds.includes(studioSection)) {
        return studioSection
      }
      return visibleInventoryKinds[0]!
    }
    return studioSection
  })()
  const effectiveSection: StudioSectionId = visibleStudioNav.some(
    (item) => item.id === requestedSection || (item.id === 'inventory' && isStudioInventoryKind(requestedSection)),
  )
    ? requestedSection
    : 'projects'
  const inventorySectionActive = isStudioInventoryKind(effectiveSection)

  useEffect(() => {
    if (effectiveSection === 'projects') return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return
      }
      const key = event.key.toLowerCase()
      if (key === 'z' && !event.shiftKey) {
        if (studio.undo()) event.preventDefault()
      } else if ((key === 'z' && event.shiftKey) || key === 'y') {
        if (studio.redo()) event.preventDefault()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [effectiveSection, studio])

  function handleDraftLegal(prefill: {
    kind: 'deal-memo' | 'client-agreement' | 'location-release'
    partyName: string
    partyRole: string
    partyEmail: string
    partyPhone: string
    compensation?: string
  }) {
    const doc = buildLegalTemplate(prefill.kind, studio.workspace.profile, {
      partyName: prefill.partyName,
      partyRole: prefill.partyRole,
      partyEmail: prefill.partyEmail,
      partyPhone: prefill.partyPhone,
      compensation: prefill.compensation,
    })
    studio.dispatch({ type: 'add-legal-doc', doc }, `Drafted ${doc.title}`)
    setSelectedLegalDocId(doc.id)
    setStudioSection('legal')
  }

  const showOnboardingDoorway =
    studio.loaded &&
    !library.error &&
    !studio.workspace.profile.onboardingDismissed &&
    studio.workspace.gearItems.length === 0 &&
    studio.workspace.propItems.length === 0 &&
    studio.workspace.costumeItems.length === 0 &&
    studio.workspace.stopMotionItems.length === 0 &&
    studio.workspace.clients.length === 0 &&
    studio.workspace.legalDocs.length === 0

  async function chooseProjectFile() {
    try {
      const file = await pickProjectFile()
      if (!file) return
      setOpenName(file.name)
      const result = await library.openArchive(new Uint8Array(await file.arrayBuffer()), file.handle)
      if (result.kind === 'opened') onOpen(result.id)
    } catch {
      // A cancelled picker or a file the browser cannot read leaves the library unchanged.
    }
  }

  function onProjectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setOpenName(file.name)
    void file
      .arrayBuffer()
      .then(async (buffer) => {
        const result = await library.openArchive(new Uint8Array(buffer))
        if (result.kind === 'opened') onOpen(result.id)
      })
      .catch(() => undefined)
  }

  async function exportAllProjects() {
    const rows = library.records
    if (!rows || rows.length === 0 || libraryBusy) return
    setLibraryBusy(true)
    try {
      const result = await library.exportAll()
      if (result === 'saved') setOpenName('')
    } catch {
      // A cancelled picker or a file the browser cannot write leaves the library unchanged.
    } finally {
      setLibraryBusy(false)
    }
  }

  async function importLibraryBytes(bytes: Uint8Array, name: string) {
    setOpenName(name)
    setLibraryBusy(true)
    try {
      await library.importLibrary(bytes)
    } finally {
      setLibraryBusy(false)
    }
  }

  async function chooseLibraryFile() {
    try {
      const file = await pickLibraryFile()
      if (!file) return
      await importLibraryBytes(new Uint8Array(await file.arrayBuffer()), file.name)
    } catch {
      // A cancelled picker or a file the browser cannot read leaves the library unchanged.
    }
  }

  function onLibraryFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    void file
      .arrayBuffer()
      .then((buffer) => importLibraryBytes(new Uint8Array(buffer), file.name))
      .catch(() => undefined)
  }

  return (
    <div
      className="home"
      onContextMenu={(event) => {
        contributeContextMenu(event, {
          contextLabel: copy.homeHeading,
          contextDetail: `${active.length} active`,
          phase: 'project',
          groups: [
            {
              id: 'home-actions',
              label: 'Projects',
              items: [
                {
                  id: 'home-new-project',
                  label: copy.newProject,
                  icon: 'add',
                  onSelect: () => {
                    setNewProjectTitle('')
                    setNewProjectOpen(true)
                  },
                },
                {
                  id: 'home-import-script',
                  label: copy.importScript,
                  icon: 'export',
                  onSelect: onImport,
                },
                {
                  id: 'home-open-sample',
                  label: copy.openSample,
                  icon: 'sparkles',
                  onSelect: () => {
                    void library.ensureSample().then(() => onOpen(library.sampleId))
                  },
                },
                {
                  id: 'home-open-file',
                  label: copy.openProjectFile,
                  icon: 'open',
                  onSelect: () => void chooseProjectFile(),
                },
                {
                  id: 'home-export-all',
                  label: copy.exportAllProjects,
                  icon: 'export',
                  disabled: libraryBusy || !records || records.length === 0,
                  onSelect: () => void exportAllProjects(),
                },
                {
                  id: 'home-import-all',
                  label: copy.importAllProjects,
                  icon: 'open',
                  disabled: libraryBusy,
                  onSelect: () => void chooseLibraryFile(),
                },
                ...(archived.length > 0
                  ? [
                      {
                        id: 'home-toggle-archived',
                        label: fill(copy.showArchived, { n: String(archived.length) }),
                        icon: 'archive' as const,
                        checked: archivedOpen,
                        onSelect: () => setArchivedOpen((open) => !open),
                      },
                    ]
                  : []),
              ],
            },
          ],
        })
      }}
    >
      <div className="home-studio-shell">
        <nav className="studio-sidebar" aria-label="Studio tools">
          <div className="studio-sidebar-head">
            <span className="phase-pill" data-phase="studio">
              Studio
            </span>
            <button
              type="button"
              className="studio-sidebar-name"
              title="Edit studio identity"
              onClick={() => setStudioSection('identity')}
            >
              {studio.workspace.profile.name.trim() || 'Your Studio'}
            </button>
          </div>
          <ul className="studio-sidebar-list">
            {visibleStudioNav.map((item) => {
              const isCurrent = item.id === 'inventory' ? inventorySectionActive : effectiveSection === item.id
              return (
                <li key={item.id} className={item.id === 'inventory' ? 'studio-nav-group' : undefined}>
                  <button
                    type="button"
                    className={['studio-nav-btn', isCurrent ? 'is-active' : ''].filter(Boolean).join(' ')}
                    aria-current={item.id === 'inventory' ? undefined : isCurrent ? 'page' : undefined}
                    aria-expanded={item.id === 'inventory' ? true : undefined}
                    onClick={() =>
                      setStudioSection(item.id === 'inventory' ? (visibleInventoryKinds[0] ?? 'inventory') : item.id)
                    }
                  >
                    <span className="studio-nav-label">{item.label}</span>
                    {item.count !== undefined && item.count > 0 ? (
                      <span className="studio-nav-count">{item.count}</span>
                    ) : null}
                  </button>
                  {item.id === 'inventory' ? (
                    <ul className="studio-nav-sublist" aria-label="Inventory kinds">
                      {visibleInventoryKinds.map((kind) => {
                        const kindCurrent = effectiveSection === kind
                        return (
                          <li key={kind}>
                            <button
                              type="button"
                              className={['studio-nav-btn', 'studio-nav-sub-btn', kindCurrent ? 'is-active' : '']
                                .filter(Boolean)
                                .join(' ')}
                              aria-current={kindCurrent ? 'page' : undefined}
                              onClick={() => setStudioSection(kind)}
                            >
                              <span className="studio-nav-label">{STUDIO_INVENTORY_KIND_LABELS[kind]}</span>
                              {inventoryKindCounts[kind] > 0 ? (
                                <span className="studio-nav-count">{inventoryKindCounts[kind]}</span>
                              ) : null}
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  ) : null}
                </li>
              )
            })}
          </ul>
          <div className="studio-sidebar-foot">
            <span className="studio-sidebar-hint">Local-first · Auto-saved</span>
          </div>
        </nav>

        <div className="home-studio-main">
          {effectiveSection === 'projects' ? (
            <>
              <div className="home-hero ui-card">
                <div className="home-hero-copy">
                  <span className="meta-pill meta-pill-accent">{copy.homeEyebrow}</span>
                  <p className="home-hero-title">{copy.homeHeroTitle}</p>
                  <p className="home-lead">{copy.homeLead}</p>
                </div>
                <div className="home-actions">
                  <button
                    type="button"
                    className="primary studio-tactile-btn"
                    onClick={(event) => {
                      newProjectTrigger.current = event.currentTarget
                      setNewProjectTitle('')
                      setNewProjectOpen(true)
                    }}
                  >
                    {copy.newProject}
                  </button>
                  <button type="button" className="home-action-secondary studio-tactile-btn" onClick={onImport}>
                    {copy.importScript}
                  </button>
                  <button
                    type="button"
                    className="studio-tactile-btn"
                    onClick={() => {
                      void library.ensureSample().then(() => onOpen(library.sampleId))
                    }}
                  >
                    {copy.openSample}
                  </button>
                  <button type="button" className="studio-tactile-btn" onClick={() => void chooseProjectFile()}>
                    {copy.openProjectFile}
                  </button>
                  <button
                    type="button"
                    className="studio-tactile-btn"
                    disabled={libraryBusy || records === null || records.length === 0}
                    onClick={() => void exportAllProjects()}
                  >
                    {copy.exportAllProjects}
                  </button>
                  <button
                    type="button"
                    className="studio-tactile-btn"
                    disabled={libraryBusy}
                    onClick={() => void chooseLibraryFile()}
                  >
                    {copy.importAllProjects}
                  </button>
                </div>
              </div>
              <input
                ref={openRef}
                className="file-input"
                type="file"
                tabIndex={-1}
                aria-hidden="true"
                accept=".avps,application/zip"
                onChange={onProjectFile}
              />
              <input
                ref={importAllRef}
                className="file-input"
                type="file"
                tabIndex={-1}
                aria-hidden="true"
                accept=".zip,application/zip"
                onChange={onLibraryFile}
              />
              {openName ? <p className="file-name">{openName}</p> : null}
              {library.error ? <p className="error">{copy.projectsUnreadable}</p> : null}

              {showOnboardingDoorway ? (
                <section className="studio-doorway" aria-label="Studio quick start">
                  <div className="studio-doorway-copy">
                    <strong className="studio-doorway-title">Manage your studio alongside your films</strong>
                    <p className="studio-doorway-sub">
                      Keep gear, props, costumes, stop motion pieces, crew &amp; client dossiers, and printable agreements right here — offline, zero setup wizard.
                    </p>
                  </div>
                  <div className="studio-doorway-actions">
                    <ConfirmActionButton
                      label="Explore Sample Studio"
                      confirmedLabel="Sample Ready"
                      className="primary"
                      onAction={async () => {
                        await studio.loadSampleStudio()
                        setStudioSection('gear')
                      }}
                    />
                    <button
                      type="button"
                      className="studio-tactile-btn"
                      onClick={() => {
                        studio.dispatch({ type: 'update-profile', patch: { onboardingDismissed: true } })
                        setStudioSection('identity')
                      }}
                    >
                      Set Up My Studio
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() =>
                        studio.dispatch({ type: 'update-profile', patch: { onboardingDismissed: true } })
                      }
                    >
                      Not now
                    </button>
                  </div>
                </section>
              ) : null}

      <section className="home-projects-section" aria-labelledby="home-projects-heading">
        <div className="home-section-head">
          <div className="home-section-title-row">
            <h2 id="home-projects-heading">{copy.homeProjectsHeading}</h2>
            {records !== null ? <span className="meta-pill">{active.length}</span> : null}
          </div>
          {archived.length > 0 ? (
            <button
              type="button"
              className="btn-ghost"
              aria-pressed={archivedOpen}
              onClick={() => setArchivedOpen((open) => !open)}
            >
              {fill(copy.showArchived, { n: String(archived.length) })}
            </button>
          ) : null}
        </div>
        {records !== null && records.length === 0 && !library.error ? (
          <div className="guided-empty-card home-empty-card">
            <p>{copy.homeEmpty}</p>
            <p className="help">{copy.homeEmptyHint}</p>
          </div>
        ) : null}
        {shown.length > 0 ? (
          <>
            <datalist id={groupListId}>
              {[
                ...new Set(
                  (records ?? [])
                    .map((item) => item.project.group?.trim() ?? '')
                    .filter((group) => group.length > 0),
                ),
              ].map((group) => (
                <option key={group} value={group} />
              ))}
            </datalist>
            <ul className="project-list">
              {shown.map((row) => (
                <ProjectRow
                  key={row.project.id}
                  row={row}
                  groupListId={groupListId}
                  renaming={renamingId === row.project.id}
                menuOpen={openMenuId === row.project.id}
                onToggleMenu={() =>
                  setOpenMenuId((current) => (current === row.project.id ? null : row.project.id))
                }
                onCloseMenu={() => setOpenMenuId((current) => (current === row.project.id ? null : current))}
                onOpen={() => onOpen(row.project.id)}
                onRenameStart={() => {
                  setOpenMenuId(null)
                  setRenamingId(row.project.id)
                }}
                onRename={(title) => {
                  setRenamingId(null)
                  void library.change(row.project.id, { type: 'rename-project', title })
                }}
                onRenameCancel={() => setRenamingId(null)}
                onGroup={(group) => {
                  void library.change(row.project.id, {
                    type: 'set-project-meta',
                    group: group.trim() ? group : null,
                  })
                }}
                onArchive={(archivedNow) => {
                  setOpenMenuId(null)
                  void library.change(row.project.id, { type: 'set-archived', archived: archivedNow })
                }}
                onHidden={(hiddenModules) => {
                  void library.change(row.project.id, { type: 'set-hidden-modules', hiddenModules })
                }}
                onDelete={(button) => {
                  setOpenMenuId(null)
                  deleteTrigger.current = button
                  setPendingDelete(row)
                }}
              />
            ))}
          </ul>
          </>
        ) : null}
      </section>

      <section className="home-workflow" aria-labelledby="home-workflow-heading">
        <h2 id="home-workflow-heading" className="home-workflow-heading">
          {copy.homeWorkflowHeading}
        </h2>
        <ol className="home-workflow-grid">
          <li className="home-phase-card" data-phase="write">
            <span className="home-phase-num">01</span>
            <strong className="home-phase-name">Write</strong>
            <span className="home-phase-desc">{copy.homePhaseWriteDesc}</span>
          </li>
          <li className="home-phase-card" data-phase="visualize">
            <span className="home-phase-num">02</span>
            <strong className="home-phase-name">Visualize</strong>
            <span className="home-phase-desc">{copy.homePhaseVisualizeDesc}</span>
          </li>
          <li className="home-phase-card" data-phase="breakdown">
            <span className="home-phase-num">03</span>
            <strong className="home-phase-name">Breakdown</strong>
            <span className="home-phase-desc">{copy.homePhaseBreakdownDesc}</span>
          </li>
          <li className="home-phase-card" data-phase="plan">
            <span className="home-phase-num">04</span>
            <strong className="home-phase-name">Plan</strong>
            <span className="home-phase-desc">{copy.homePhasePlanDesc}</span>
          </li>
          <li className="home-phase-card" data-phase="shoot">
            <span className="home-phase-num">05</span>
            <strong className="home-phase-name">Shoot</strong>
            <span className="home-phase-desc">{copy.homePhaseShootDesc}</span>
          </li>
        </ol>
      </section>
            </>
          ) : null}

          {inventorySectionActive ? (
            <div className="studio-inventory-master">
              <div className="studio-inventory-switch">
                <div>
                  <h2 className="studio-section-heading">Inventory</h2>
                  <p className="studio-section-sub">
                    Gear, props, costumes, and stop motion pieces live here as separate inventories.
                  </p>
                </div>
                <SegmentedControl<StudioInventoryKindId>
                  value={effectiveSection as StudioInventoryKindId}
                  options={visibleInventoryKinds.map((kind) => ({
                    value: kind,
                    label: STUDIO_INVENTORY_KIND_LABELS[kind],
                  }))}
                  ariaLabel="Inventory kind"
                  size="sm"
                  onChange={(kind) => setStudioSection(kind)}
                />
              </div>
              {effectiveSection === 'gear' ? (
                <StudioGear studio={studio} projects={allProjects} onProjectCommand={library.change} />
              ) : null}
              {effectiveSection === 'props' ? <StudioProps studio={studio} /> : null}
              {effectiveSection === 'costumes' ? <StudioCostumes studio={studio} /> : null}
              {effectiveSection === 'stop-motion' ? <StudioStopMotion studio={studio} /> : null}
            </div>
          ) : null}
          {effectiveSection === 'people' ? (
            <StudioPeople
              studio={studio}
              projects={allProjects}
              onProjectCommand={library.change}
              onDraftLegal={handleDraftLegal}
            />
          ) : null}
          {effectiveSection === 'legal' ? (
            <StudioLegal studio={studio} projects={allProjects} initialDocId={selectedLegalDocId} />
          ) : null}
          {effectiveSection === 'identity' ? (
            <>
              <StudioIdentity studio={studio} />
              {StudioSyncFeature ? <div ref={setStudioSyncSlot} className="studio-sync-slot" /> : null}
            </>
          ) : null}
        </div>
      </div>

      {StudioSyncFeature ? (
        <Suspense fallback={null}>
          <StudioSyncFeature studio={studio} identitySlot={studioSyncSlot} />
        </Suspense>
      ) : null}

      <QuietUndoToast
        banner={studio.undoBanner}
        onUndo={studio.undo}
        onDismiss={studio.dismissBanner}
      />
      {newProjectOpen ? (
        <dialog
          ref={newProjectDialogRef}
          className="studio-dialog new-project-dialog"
          aria-labelledby="new-project-title"
        >
          <div className="dialog-header">
            <div className="dialog-title-group">
              <span className="phase-pill" data-phase="write">
                + {copy.appName}
              </span>
              <h2 id="new-project-title">{copy.newProject}</h2>
            </div>
            <button
              type="button"
              className="btn-ghost dialog-close-btn"
              aria-label={copy.close}
              disabled={creatingProject}
              onClick={() => closeNewProject()}
            >
              ×
            </button>
          </div>
          <p className="dialog-subtitle">{copy.newProjectSubtitle}</p>
          <form className="dialog-form" onSubmit={(event) => void submitNewProject(event)}>
            <label htmlFor="new-project-name">
              <span>{copy.projectTitle}</span>
              <input
                ref={newProjectInputRef}
                id="new-project-name"
                type="text"
                value={newProjectTitle}
                placeholder={copy.newProjectPlaceholder}
                onChange={(event) => setNewProjectTitle(event.target.value)}
                disabled={creatingProject}
              />
            </label>
            <fieldset className="preset-picker" disabled={creatingProject}>
              <legend>{copy.workspacePresetLabel}</legend>
              <p className="preset-picker-help">{copy.workspacePresetHelp}</p>
              <div className="preset-card-grid" role="radiogroup" aria-label={copy.workspacePresetLabel}>
                {SELECTABLE_PRESETS.map((preset) => {
                  const selected = newProjectPreset === preset.id
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={selected ? 'preset-card selected' : 'preset-card'}
                      onClick={() => pickNewProjectPreset(preset.id)}
                    >
                      <span className="preset-card-head">
                        <strong className="preset-card-name">{preset.name}</strong>
                        <span className="preset-card-meta">
                          {fill(copy.workspaceToolCount, { n: String(preset.modules.length) })}
                          {preset.format === 'episodic' ? ` · ${copy.workspaceFormatEpisodic}` : ''}
                        </span>
                      </span>
                      <span className="preset-card-tagline">{preset.tagline}</span>
                    </button>
                  )
                })}
              </div>
              <details className="preset-customize">
                <summary>
                  {fill(copy.workspaceCustomizeTools, {
                    shown: String(newProjectModules.length),
                    total: String(moduleKeys.length),
                  })}
                </summary>
                <div className="preset-customize-phases">
                  {navPhases
                    .filter((phase) => phase.id !== 'project')
                    .map((phase) => (
                      <div key={phase.id} className="preset-customize-phase">
                        <p className="preset-customize-phase-label">{phase.label}</p>
                        <div className="preset-customize-list">
                          {phase.items.map((item) => {
                            if (item === 'settings') return null
                            const checked = newProjectModules.includes(item)
                            return (
                              <label key={item} className="check">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(event) => toggleNewProjectModule(item, event.target.checked)}
                                />
                                {moduleLabels[item]}
                              </label>
                            )
                          })}
                        </div>
                      </div>
                    ))}
                </div>
              </details>
            </fieldset>
            <div className="dialog-actions">
              <button type="button" onClick={() => closeNewProject()} disabled={creatingProject}>
                {copy.cancel}
              </button>
              <button type="submit" className="primary" disabled={!newProjectTitle.trim() || creatingProject}>
                {copy.createProject}
              </button>
            </div>
          </form>
        </dialog>
      ) : null}
      {pendingDelete ? (
        <dialog ref={dialogRef} className="studio-dialog" aria-labelledby="delete-title">
          <div className="dialog-header">
            <h2 id="delete-title">{deleteProjectConfirm(pendingDelete.project.title)}</h2>
            <button
              type="button"
              className="btn-ghost dialog-close-btn"
              aria-label={copy.close}
              onClick={closeDelete}
            >
              ×
            </button>
          </div>
          <div className="dialog-actions">
            <button ref={keepRef} type="button" onClick={closeDelete}>
              {copy.keep}
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => {
                const id = pendingDelete.project.id
                setPendingDelete(null)
                focusHeading()
                void library.remove(id)
              }}
            >
              {copy.deleteProject}
            </button>
          </div>
        </dialog>
      ) : null}
    </div>
  )
}

function ProjectRow({
  row,
  groupListId,
  renaming,
  menuOpen,
  onToggleMenu,
  onCloseMenu,
  onOpen,
  onRenameStart,
  onRename,
  onRenameCancel,
  onGroup,
  onArchive,
  onHidden,
  onDelete,
}: {
  row: StoredProject
  groupListId: string
  renaming: boolean
  menuOpen: boolean
  onToggleMenu: () => void
  onCloseMenu: () => void
  onOpen: () => void
  onRenameStart: () => void
  onRename: (title: string) => void
  onRenameCancel: () => void
  onGroup: (group: string) => void
  onArchive: (archived: boolean) => void
  onHidden: (hidden: ModuleKey[]) => void
  onDelete: (button: HTMLButtonElement) => void
}) {
  const project = row.project
  const menuRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && event.target instanceof Node && !menuRef.current.contains(event.target)) {
        onCloseMenu()
      }
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseMenu()
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [menuOpen, onCloseMenu])

  return (
    <li
      className="project-row"
      onContextMenu={(event) => {
        contributeContextMenu(event, {
          contextLabel: project.title,
          contextDetail: project.archived ? 'Archived' : project.group || 'Project',
          phase: 'project',
          groups: [
            {
              id: `project-row-${project.id}`,
              items: [
                {
                  id: `proj-open-${project.id}`,
                  label: 'Open project',
                  icon: 'open',
                  onSelect: onOpen,
                },
                {
                  id: `proj-rename-${project.id}`,
                  label: copy.renameProject,
                  icon: 'edit',
                  disabled: renaming,
                  onSelect: onRenameStart,
                },
                {
                  id: `proj-copy-${project.id}`,
                  label: 'Copy project title',
                  icon: 'copy',
                  onSelect: () => void copyTextToClipboard(project.title),
                },
                {
                  id: `proj-archive-${project.id}`,
                  label: project.archived ? copy.restoreProject : copy.archiveProject,
                  icon: project.archived ? 'restore' : 'archive',
                  onSelect: () => onArchive(!project.archived),
                },
                {
                  id: `proj-delete-${project.id}`,
                  label: copy.deleteProject,
                  icon: 'trash',
                  danger: true,
                  onSelect: () => {
                    if (triggerRef.current) onDelete(triggerRef.current)
                  },
                },
              ],
            },
          ],
        })
      }}
    >
      <div className="project-card-top">
        <div className="project-row-main">
          {renaming ? (
            <TitleField
              id={`title-${project.id}`}
              title={project.title}
              onRename={onRename}
              onCancel={onRenameCancel}
            />
          ) : (
            <a
              className="project-open-btn"
              href="#/script"
              data-tip="Open this project to edit its script, breakdown, schedule, and call sheets."
              onClick={(event) => {
                event.preventDefault()
                onOpen()
              }}
            >
              {project.title}
            </a>
          )}
        </div>

        <div className="project-menu" ref={menuRef}>
          <button
            ref={triggerRef}
            type="button"
            className="project-menu-trigger btn-ghost"
            aria-label={fill(copy.projectActionsFor, { title: project.title })}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={onToggleMenu}
          >
            <span aria-hidden="true">⋯</span>
          </button>

          {menuOpen ? (
            <div className="project-menu-popover" role="region" aria-label={fill(copy.projectActionsFor, { title: project.title })}>
              <div className="project-menu-actions">
                {renaming ? null : (
                  <button type="button" className="project-menu-item" onClick={onRenameStart}>
                    {copy.renameProject}
                  </button>
                )}
                <button type="button" className="project-menu-item" onClick={() => onArchive(!project.archived)}>
                  {project.archived ? copy.restoreProject : copy.archiveProject}
                </button>
                <button
                  type="button"
                  className="project-menu-item"
                  onClick={() => {
                    if (triggerRef.current) onDelete(triggerRef.current)
                  }}
                >
                  {copy.deleteProject}
                </button>
              </div>

              <hr className="project-menu-divider" />

              <label className="project-menu-group" htmlFor={`group-${project.id}`}>
                <span className="ui-prop-label">{copy.group}</span>
                <input
                  id={`group-${project.id}`}
                  type="text"
                  className="ui-inline-input"
                  list={groupListId}
                  placeholder={copy.group}
                  defaultValue={project.group ?? ''}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur()
                  }}
                  onBlur={(event) => {
                    const next = event.target.value
                    if (next !== (project.group ?? '')) onGroup(next)
                  }}
                />
              </label>

              <details className="hide-modules">
                <summary>{copy.hideUnused}</summary>
                <fieldset>
                  <legend>{copy.hideUnused}</legend>
                  {moduleKeys.map((key) => (
                    <label key={key} className="check">
                      <input
                        type="checkbox"
                        checked={!isModuleVisible(project, key)}
                        onChange={(event) => onHidden(toggleHidden(project, key, event.target.checked))}
                      />
                      {moduleLabels[key]}
                    </label>
                  ))}
                </fieldset>
              </details>
            </div>
          ) : null}
        </div>
      </div>

      <p className="project-card-stats">{projectSummary(project)}</p>

      <div className="project-card-footer">
        <div className="project-card-badges">
          {project.workspace &&
          (project.workspace.preset !== DEFAULT_PRESET_ID || getProjectFormat(project) === 'episodic') ? (
            <span className="project-preset-badge">{getProjectPreset(project).shortLabel}</span>
          ) : null}
          {project.group ? <span className="project-group-badge">{project.group}</span> : null}
          {project.archived ? <span className="project-group-badge">{copy.homeArchivedBadge}</span> : null}
        </div>
        <div className="project-card-meta">
          <time dateTime={row.savedAt}>{formatSavedAt(row.savedAt, project.settings.timeZone)}</time>
          <span className="project-open-cue" aria-hidden="true">
            {copy.homeOpenCue}
          </span>
        </div>
      </div>
    </li>
  )
}

function TitleField({
  id,
  title,
  onRename,
  onCancel,
}: {
  id: string
  title: string
  onRename: (title: string) => void
  onCancel: () => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const done = useRef(false)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  function finish(value: string) {
    if (done.current) return
    done.current = true
    if (!value.trim() || value === title) onCancel()
    else onRename(value)
  }

  return (
    <label htmlFor={id}>
      <span className="sr-only">{copy.projectTitle}</span>
      <input
        ref={inputRef}
        id={id}
        type="text"
        className="ui-inline-input ui-inline-title"
        defaultValue={title}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            finish('')
          } else if (event.key === 'Enter') {
            event.preventDefault()
            finish(event.currentTarget.value)
          }
        }}
        onBlur={(event) => finish(event.target.value)}
      />
    </label>
  )
}

function toggleHidden(project: Project, key: ModuleKey, hidden: boolean): ModuleKey[] {
  const current = resolveHiddenModules(project)
  if (hidden) return current.includes(key) ? current : [...current, key]
  return current.filter((item) => item !== key)
}

function projectSummary(project: Project): string {
  const parts: string[] = []
  const activeScenes = project.scenes.filter((scene) => !scene.omitted).length
  if (activeScenes > 0) parts.push(`${activeScenes} ${activeScenes === 1 ? 'scene' : 'scenes'}`)
  const activeSchedule = project.schedules.find((sched) => sched.id === project.activeScheduleId) ?? project.schedules[0]
  const shootDayCount = activeSchedule
    ? activeSchedule.strips.filter((strip) => strip.kind === 'day').length
    : 0
  if (shootDayCount > 0) parts.push(`${shootDayCount} ${shootDayCount === 1 ? 'shoot day' : 'shoot days'}`)
  const ideaCount = project.ideas?.length ?? 0
  if (ideaCount > 0) parts.push(`${ideaCount} ${ideaCount === 1 ? 'idea' : 'ideas'}`)
  if (parts.length === 0) return copy.homeNoScriptYet
  return parts.join(' · ')
}

function formatSavedAt(iso: string, timeZone: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }
  try {
    return new Intl.DateTimeFormat(undefined, { ...options, timeZone }).format(date)
  } catch {
    return new Intl.DateTimeFormat(undefined, options).format(date)
  }
}

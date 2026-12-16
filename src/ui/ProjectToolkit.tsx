import { useEffect, useMemo, useRef, useState } from 'react'
import {
  MODULE_TOOL_META,
  SELECTABLE_PRESETS,
  buildWorkspaceForPreset,
  getProjectFormat,
  getProjectPreset,
  isWorkspaceCustomized,
  moduleKeys,
  resolveHiddenModules,
  resolveVisibleModuleSet,
  toggleWorkspaceModule,
  type Command,
  type ModuleKey,
  type Project,
  type ProjectPresetId,
} from '../model'
import { ToggleSwitch } from './controls'
import { copy, fill } from './copy'
import { moduleLabels, navPhases } from './modules'

function ToolkitBody({
  project,
  onCommand,
  onOpenModule,
  onStatus,
  showFilter = true,
  filterInputRef,
}: {
  project: Project
  onCommand: (command: Command) => void
  onOpenModule?: (moduleId: ModuleKey) => void
  onStatus?: (message: string) => void
  showFilter?: boolean
  filterInputRef?: React.RefObject<HTMLInputElement | null>
}) {
  const [filter, setFilter] = useState('')
  const visible = useMemo(() => resolveVisibleModuleSet(project), [project])
  const hiddenCount = resolveHiddenModules(project).length
  const currentPreset = getProjectPreset(project)
  const format = getProjectFormat(project)
  const customized = isWorkspaceCustomized(project)

  const trimmed = filter.trim().toLowerCase()

  const filteredPhases = useMemo(() => {
    return navPhases
      .filter((phase) => phase.id !== 'project')
      .map((phase) => {
        const items = phase.items.filter((item): item is ModuleKey => {
          if (item === 'settings') return false
          if (!trimmed) return true
          const label = moduleLabels[item].toLowerCase()
          const summary = MODULE_TOOL_META[item].summary.toLowerCase()
          return (
            label.includes(trimmed) ||
            summary.includes(trimmed) ||
            phase.label.toLowerCase().includes(trimmed) ||
            item.includes(trimmed)
          )
        })
        return { ...phase, items }
      })
      .filter((phase) => phase.items.length > 0)
  }, [trimmed])

  function applyPreset(presetId: ProjectPresetId) {
    const workspace = buildWorkspaceForPreset(presetId)
    onCommand({ type: 'set-workspace', workspace })
    const preset = SELECTABLE_PRESETS.find((item) => item.id === presetId)
    if (preset && onStatus) {
      onStatus(fill(copy.workspacePresetAppliedStatus, { name: preset.name }))
    }
  }

  function toggleTool(key: ModuleKey, nextVisible: boolean) {
    const workspace = toggleWorkspaceModule(project, key, nextVisible)
    onCommand({ type: 'set-workspace', workspace })
    if (nextVisible && onStatus) {
      onStatus(fill(copy.workspaceEnabledStatus, { name: moduleLabels[key] }))
    }
  }

  function enableAndOpen(key: ModuleKey) {
    if (!visible.has(key)) {
      const workspace = toggleWorkspaceModule(project, key, true)
      onCommand({ type: 'set-workspace', workspace })
      if (onStatus) onStatus(fill(copy.workspaceEnabledStatus, { name: moduleLabels[key] }))
    }
    onOpenModule?.(key)
  }

  function showAll() {
    const workspace = buildWorkspaceForPreset(currentPreset.id, {
      format,
      visibleModules: [...moduleKeys],
    })
    onCommand({ type: 'set-workspace', workspace })
  }

  return (
    <div className="toolkit-body">
      <div className="toolkit-summary-bar">
        <span className="toolkit-format-pill">
          {format === 'episodic' ? copy.workspaceFormatEpisodic : copy.workspaceFormatFilm}
        </span>
        <span className="toolkit-count-note">
          {currentPreset.shortLabel}
          {customized ? ' (customized)' : ''} · {visible.size} / {moduleKeys.length} tools active
        </span>
        {hiddenCount > 0 ? (
          <button type="button" className="btn-ghost toolkit-show-all-btn" onClick={showAll}>
            {copy.workspaceShowAllTools}
          </button>
        ) : null}
      </div>

      <div className="toolkit-presets" role="group" aria-label={copy.workspaceSwitchPresetLabel}>
        {SELECTABLE_PRESETS.map((preset) => {
          const active = currentPreset.id === preset.id && !customized
          return (
            <button
              key={preset.id}
              type="button"
              className={active ? 'toolkit-preset-btn active' : 'toolkit-preset-btn'}
              aria-pressed={active}
              onClick={() => applyPreset(preset.id)}
            >
              <span>{preset.shortLabel}</span>
              <span className="toolkit-preset-count">
                {fill(copy.workspaceToolCount, { n: String(preset.modules.length) })}
              </span>
            </button>
          )
        })}
      </div>

      {showFilter ? (
        <label className="toolkit-filter ui-search-pill">
          <span className="sr-only">{copy.workspaceFilterToolsPlaceholder}</span>
          <input
            ref={filterInputRef}
            type="search"
            value={filter}
            placeholder={copy.workspaceFilterToolsPlaceholder}
            onChange={(event) => setFilter(event.target.value)}
          />
          {filter ? (
            <button
              type="button"
              className="ui-ghost-cue"
              aria-label={copy.clearSearch}
              onClick={() => {
                setFilter('')
                filterInputRef?.current?.focus()
              }}
            >
              ×
            </button>
          ) : null}
        </label>
      ) : null}

      {filteredPhases.length === 0 ? (
        <p className="help">{copy.workspaceToolkitEmptyFilter}</p>
      ) : (
        <div className="toolkit-phases">
          {filteredPhases.map((phase) => (
            <div key={phase.id} className="toolkit-phase-group">
              <h3 className="toolkit-phase-heading">
                <span className="phase-pill" data-phase={phase.id}>
                  {phase.label}
                </span>
              </h3>
              <ul className="toolkit-tool-list">
                {phase.items.map((key) => {
                  const isShown = visible.has(key)
                  const meta = MODULE_TOOL_META[key]
                  const hasSavedData = !isShown && meta.hasData(project)
                  return (
                    <li key={key} className={isShown ? 'toolkit-tool-row active' : 'toolkit-tool-row'}>
                      <div className="toolkit-tool-toggle">
                        <ToggleSwitch
                          checked={isShown}
                          onChange={(next) => toggleTool(key, next)}
                          label={moduleLabels[key]}
                        />
                        <span className="toolkit-tool-info">
                          {hasSavedData ? (
                            <span className="toolkit-data-badge">{copy.workspaceHasDataBadge}</span>
                          ) : null}
                          <span className="toolkit-tool-summary">{meta.summary}</span>
                        </span>
                      </div>
                      {onOpenModule ? (
                        <button
                          type="button"
                          className="toolkit-open-btn"
                          onClick={() => enableAndOpen(key)}
                        >
                          {isShown ? 'Open' : copy.workspaceEnableAndOpen}
                        </button>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function ProjectToolkitDialog({
  project,
  onCommand,
  onOpenModule,
  onStatus,
  onClose,
}: {
  project: Project
  onCommand: (command: Command) => void
  onOpenModule: (moduleId: ModuleKey) => void
  onStatus: (message: string) => void
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const filterRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    filterRef.current?.focus()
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
    <dialog ref={dialogRef} className="studio-dialog toolkit-dialog" aria-labelledby="toolkit-dialog-title">
      <div className="dialog-header">
        <div className="dialog-title-group">
          <span className="phase-pill" data-phase="project">
            {project.title}
          </span>
          <h2 id="toolkit-dialog-title">{copy.workspaceToolkitHeading}</h2>
        </div>
        <button
          type="button"
          className="btn-ghost dialog-close-btn"
          aria-label={copy.close}
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <p className="dialog-subtitle">{copy.workspaceToolkitSubtitle}</p>
      <ToolkitBody
        project={project}
        onCommand={onCommand}
        onOpenModule={(moduleId) => {
          onClose()
          onOpenModule(moduleId)
        }}
        onStatus={onStatus}
        filterInputRef={filterRef}
      />
      <div className="dialog-actions">
        <button type="button" className="primary" onClick={onClose}>
          {copy.close}
        </button>
      </div>
    </dialog>
  )
}

export function ProjectToolkitPanel({
  project,
  onCommand,
  onOpenModule,
  onStatus,
}: {
  project: Project
  onCommand: (command: Command) => void
  onOpenModule: (moduleId: ModuleKey) => void
  onStatus: (message: string) => void
}) {
  return (
    <section className="settings-form toolkit-settings-section">
      <h2>{copy.workspaceToolkitHeading}</h2>
      <p className="help">{copy.workspaceToolkitSubtitle}</p>
      <ToolkitBody
        project={project}
        onCommand={onCommand}
        onOpenModule={onOpenModule}
        onStatus={onStatus}
        showFilter={false}
      />
    </section>
  )
}

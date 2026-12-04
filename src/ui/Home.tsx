import { useCallback, useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react'
import { pickProjectFile } from '../files/save'
import { moduleKeys, type ModuleKey, type Project } from '../model'
import type { StoredProject } from '../store/db'
import { copy, deleteProjectConfirm, fill } from './copy'
import { moduleLabels } from './modules'
import type { useProjectLibrary } from './project-library'

type Library = ReturnType<typeof useProjectLibrary>

export function Home({
  library,
  onOpen,
  focusHeading,
}: {
  library: Library
  onOpen: (id: string) => void
  focusHeading: () => void
}) {
  const [archivedOpen, setArchivedOpen] = useState(false)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<StoredProject | null>(null)
  const [importName, setImportName] = useState('')
  const [openName, setOpenName] = useState('')
  const importRef = useRef<HTMLInputElement>(null)
  const openRef = useRef<HTMLInputElement>(null)
  const deleteTrigger = useRef<HTMLButtonElement | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const keepRef = useRef<HTMLButtonElement>(null)

  const closeDelete = useCallback(() => {
    setPendingDelete(null)
    const trigger = deleteTrigger.current
    deleteTrigger.current = null
    trigger?.focus()
  }, [])

  const { undo, redo } = library
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      const target = event.target
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return
      if (!event.ctrlKey && !event.metaKey) return
      const key = event.key.toLowerCase()
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault()
        void undo()
      } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
        event.preventDefault()
        void redo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo])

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

  const records = library.records
  const active = records?.filter((row) => !row.project.archived) ?? []
  const archived = records?.filter((row) => row.project.archived) ?? []
  const shown = archivedOpen ? [...active, ...archived] : active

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

  return (
    <div className="home">
      <div className="home-actions">
        <button type="button" onClick={() => void library.create()}>
          {copy.newProject}
        </button>
        <button type="button" className="primary" onClick={() => importRef.current?.click()}>
          {copy.importScript}
        </button>
        <button
          type="button"
          onClick={() => {
            void library.ensureSample().then(() => onOpen(library.sampleId))
          }}
        >
          {copy.openSample}
        </button>
        <button type="button" onClick={() => void chooseProjectFile()}>
          {copy.openProjectFile}
        </button>
        {archived.length > 0 ? (
          <button
            type="button"
            aria-pressed={archivedOpen}
            onClick={() => setArchivedOpen((open) => !open)}
          >
            {fill(copy.showArchived, { n: String(archived.length) })}
          </button>
        ) : null}
      </div>
      <input
        ref={importRef}
        className="file-input"
        type="file"
        tabIndex={-1}
        aria-hidden="true"
        accept=".fountain,.fdx,.txt,.pdf,text/plain"
        onChange={(event) => takeFile(event, setImportName)}
      />
      <input
        ref={openRef}
        className="file-input"
        type="file"
        tabIndex={-1}
        aria-hidden="true"
        accept=".avps,application/zip"
        onChange={onProjectFile}
      />
      {importName ? <p className="file-name">{importName}</p> : null}
      {openName ? <p className="file-name">{openName}</p> : null}
      {library.error ? <p className="error">{copy.projectsUnreadable}</p> : null}
      {records !== null && records.length === 0 && !library.error ? <p>{copy.homeEmpty}</p> : null}
      {shown.length > 0 ? (
        <ul className="project-list">
          {shown.map((row) => (
            <ProjectRow
              key={row.project.id}
              row={row}
              renaming={renamingId === row.project.id}
              onOpen={() => onOpen(row.project.id)}
              onRenameStart={() => setRenamingId(row.project.id)}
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
                void library.change(row.project.id, { type: 'set-archived', archived: archivedNow })
              }}
              onHidden={(hiddenModules) => {
                void library.change(row.project.id, { type: 'set-hidden-modules', hiddenModules })
              }}
              onDelete={(button) => {
                deleteTrigger.current = button
                setPendingDelete(row)
              }}
            />
          ))}
        </ul>
      ) : null}
      {pendingDelete ? (
        <dialog ref={dialogRef} aria-labelledby="delete-title">
          <h2 id="delete-title">{deleteProjectConfirm(pendingDelete.project.title)}</h2>
          <div className="dialog-actions">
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
            <button ref={keepRef} type="button" onClick={closeDelete}>
              {copy.keep}
            </button>
          </div>
        </dialog>
      ) : null}
    </div>
  )
}

function ProjectRow({
  row,
  renaming,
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
  renaming: boolean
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
  return (
    <li className="project-row">
      {renaming ? (
        <TitleField
          id={`title-${project.id}`}
          title={project.title}
          onRename={onRename}
          onCancel={onRenameCancel}
        />
      ) : (
        <a
          href="#/script"
          onClick={(event) => {
            event.preventDefault()
            onOpen()
          }}
        >
          {project.title}
        </a>
      )}
      <time dateTime={row.savedAt}>{formatSavedAt(row.savedAt, project.settings.timeZone)}</time>
      <label htmlFor={`group-${project.id}`}>
        {copy.group}
        <input
          id={`group-${project.id}`}
          type="text"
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
      {renaming ? null : (
        <button type="button" onClick={onRenameStart}>
          {copy.renameProject}
        </button>
      )}
      <button type="button" onClick={() => onArchive(!project.archived)}>
        {project.archived ? copy.restoreProject : copy.archiveProject}
      </button>
      <button type="button" onClick={(event) => onDelete(event.currentTarget)}>
        {copy.deleteProject}
      </button>
      <details className="hide-modules">
        <summary>{copy.hideUnused}</summary>
        <fieldset>
          <legend>{copy.hideUnused}</legend>
          {moduleKeys.map((key) => (
            <label key={key} className="check">
              <input
                type="checkbox"
                checked={project.hiddenModules.includes(key)}
                onChange={(event) => onHidden(toggleHidden(project, key, event.target.checked))}
              />
              {moduleLabels[key]}
            </label>
          ))}
        </fieldset>
      </details>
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
  const done = useRef(false)
  function finish(value: string) {
    if (done.current) return
    done.current = true
    if (!value.trim() || value === title) onCancel()
    else onRename(value)
  }
  return (
    <label htmlFor={id}>
      {copy.projectTitle}
      <input
        id={id}
        type="text"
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
  if (hidden) return project.hiddenModules.includes(key) ? project.hiddenModules : [...project.hiddenModules, key]
  return project.hiddenModules.filter((item) => item !== key)
}

function takeFile(event: ChangeEvent<HTMLInputElement>, setName: (name: string) => void) {
  const file = event.target.files?.[0]
  setName(file?.name ?? '')
  event.target.value = ''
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

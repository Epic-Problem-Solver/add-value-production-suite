import { useCallback, useEffect, useRef, useState } from 'react'
import { unpackLibraryArchive } from '../files/library'
import { openArchiveBytes, type OpenedArchive } from '../files/open'
import { writeAllProjects } from '../files/session'
import { readOpenProjectFromHandle } from '../files/session'
import { mergeScriptRevision, type ScriptMergeOptions, type ScriptMergeResult } from '../import/merge-script'
import type { ImportedScript } from '../import/script'
import {
  adoptImported,
  apply,
  createProject,
  type AtomicCommand,
  type Command,
  type Project,
  type ProjectWorkspace,
} from '../model'
import { deepEqual } from '../model/equal'
import { harvestMoon, SAMPLE_PROJECT_ID } from '../sample/harvest-moon'
import {
  backupLegacyProject,
  deleteStoredProject,
  listStoredProjects,
  persistDeviceStorage,
  putStoredProject,
  saveMedia,
  saveOriginal,
  saveProjectHandle,
  saveStoredProject,
  sortStoredProjects,
  type StoredProject,
} from '../store/db'
import { bindProjectWriter, flushScheduledProject } from '../store/schedule'
import { registerAutosaveFlush } from './update'
import { copy, fill } from './copy'

type OpenArchiveOutcome = { kind: 'opened'; id: string } | { kind: 'newer' } | { kind: 'rejected' }
type ImportLibraryOutcome =
  | { kind: 'imported'; count: number; migrated: boolean }
  | { kind: 'newer' }
  | { kind: 'rejected' }
type ReloadFromDiskOutcome =
  | { kind: 'reloaded'; id: string }
  | { kind: 'no-handle' }
  | { kind: 'newer' }
  | { kind: 'unreadable' }

const HISTORY_LIMIT = 200

function homeReadFailed(): boolean {
  return import.meta.env.DEV && new URLSearchParams(window.location.search).get('home') === 'error'
}

function upsertRow(rows: readonly StoredProject[], saved: StoredProject): StoredProject[] {
  const without = rows.filter((row) => row.project.id !== saved.project.id)
  return sortStoredProjects([...without, saved])
}

async function syncProjectDiff(previous: readonly StoredProject[], target: readonly StoredProject[]): Promise<StoredProject[]> {
  const prevById = new Map(previous.map((row) => [row.project.id, row]))
  const targetIds = new Set(target.map((row) => row.project.id))
  for (const row of previous) {
    if (!targetIds.has(row.project.id)) await deleteStoredProject(row.project.id)
  }
  const nextRows: StoredProject[] = []
  for (const row of target) {
    const prior = prevById.get(row.project.id)
    if (prior && prior.project === row.project) {
      nextRows.push(prior)
    } else {
      nextRows.push(await putStoredProject(row.project))
    }
  }
  return sortStoredProjects(nextRows)
}

export function useProjectLibrary(setStatus: (value: string) => void) {
  const [records, setRecords] = useState<StoredProject[] | null>(() => (homeReadFailed() ? [] : null))
  const [error, setError] = useState(homeReadFailed)
  const [persistenceDenied, setPersistenceDenied] = useState(false)
  const recordsRef = useRef<StoredProject[] | null>(null)
  const readable = useRef(true)
  const revision = useRef(0)
  const past = useRef<StoredProject[][]>([])
  const future = useRef<StoredProject[][]>([])
  const queue = useRef(Promise.resolve())
  const waiters = useRef<Array<() => void>>([])

  const run = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const next = queue.current.then(task, task)
    queue.current = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }, [])

  const markReady = useCallback(() => {
    const pending = waiters.current
    waiters.current = []
    for (const resolve of pending) resolve()
  }, [])

  const whenLoaded = useCallback(() => {
    if (recordsRef.current) return Promise.resolve()
    return new Promise<void>((resolve) => {
      if (recordsRef.current) resolve()
      else waiters.current.push(resolve)
    })
  }, [])

  const refuse = useCallback(() => {
    setError(true)
    setStatus(copy.projectsUnreadable)
  }, [setStatus])

  useEffect(() => {
    bindProjectWriter(saveStoredProject)
    registerAutosaveFlush(flushScheduledProject)
  }, [])

  useEffect(() => {
    if (homeReadFailed()) {
      const showError = () => {
        readable.current = false
        recordsRef.current = []
        setStatus(copy.projectsUnreadable)
        markReady()
      }
      showError()
      return
    }
    let cancel = false
    listStoredProjects()
      .then((rows) => {
        if (cancel) return
        recordsRef.current = rows
        setRecords(rows)
        markReady()
      })
      .catch(() => {
        if (cancel) return
        readable.current = false
        recordsRef.current = []
        setRecords([])
        setError(true)
        setStatus(copy.projectsUnreadable)
        markReady()
      })
    return () => {
      cancel = true
    }
  }, [markReady, setStatus])

  const saveOne = useCallback(
    (previous: StoredProject[], updated: Project, rev: number) => {
      return run(async () => {
        if (!readable.current) {
          if (revision.current === rev) refuse()
          return
        }
        try {
          setStatus(copy.saving)
          const saved = await putStoredProject(updated)
          past.current = [...past.current, previous].slice(-HISTORY_LIMIT)
          future.current = []
          if (revision.current === rev) {
            const nextRows = upsertRow(recordsRef.current ?? previous, saved)
            recordsRef.current = nextRows
            setRecords(nextRows)
            setError(false)
            setStatus(copy.saved)
          }
          const granted = await persistDeviceStorage()
          if (revision.current === rev) setPersistenceDenied(granted === false)
        } catch {
          if (revision.current === rev) {
            recordsRef.current = previous
            setRecords(previous)
            refuse()
          }
        }
      })
    },
    [refuse, run, setStatus],
  )

  const change = useCallback(
    (id: string, command: Command) => {
      const current = recordsRef.current
      if (!current) {
        return run(async () => {
          await whenLoaded()
          const loaded = recordsRef.current
          if (!readable.current || !loaded) {
            if (!readable.current) refuse()
            return
          }
          const target = loaded.find((row) => row.project.id === id)
          if (!target) return
          let updated: Project
          try {
            updated = apply(target.project, command)
          } catch {
            return
          }
          if (deepEqual(updated, target.project)) return
          const rev = revision.current
          try {
            setStatus(copy.saving)
            const saved = await putStoredProject(updated)
            past.current = [...past.current, loaded].slice(-HISTORY_LIMIT)
            future.current = []
            if (revision.current === rev) {
              const nextRows = upsertRow(loaded, saved)
              recordsRef.current = nextRows
              setRecords(nextRows)
            }
            setError(false)
            setStatus(copy.saved)
            const granted = await persistDeviceStorage()
            setPersistenceDenied(granted === false)
          } catch {
            refuse()
          }
        })
      }
      const target = current.find((row) => row.project.id === id)
      if (!target) return Promise.resolve()
      let updated: Project
      try {
        updated = apply(target.project, command)
      } catch {
        return Promise.resolve()
      }
      if (deepEqual(updated, target.project)) return Promise.resolve()
      revision.current += 1
      const rev = revision.current
      recordsRef.current = current.map((row) =>
        row.project.id === id ? { project: updated, savedAt: row.savedAt } : row,
      )
      setRecords(recordsRef.current)
      return saveOne(current, updated, rev)
    },
    [refuse, run, saveOne, setStatus, whenLoaded],
  )

  const create = useCallback(
    (title?: string, workspace?: ProjectWorkspace) => {
      return run(async (): Promise<string | null> => {
        await whenLoaded()
        const current = recordsRef.current
        if (!readable.current || !current) {
          if (!readable.current) refuse()
          return null
        }
        const cleanTitle = title?.trim() || copy.newProject
        const created = createProject({ title: cleanTitle, ...(workspace ? { workspace } : {}) })
        const rev = revision.current
        try {
          setStatus(copy.saving)
          const saved = await putStoredProject(created)
          past.current = [...past.current, current].slice(-HISTORY_LIMIT)
          future.current = []
          if (revision.current === rev) {
            const nextRows = upsertRow(current, saved)
            recordsRef.current = nextRows
            setRecords(nextRows)
          }
          setError(false)
          setStatus(copy.saved)
          const granted = await persistDeviceStorage()
          setPersistenceDenied(granted === false)
          return created.id
        } catch {
          refuse()
          return null
        }
      })
    },
    [refuse, run, setStatus, whenLoaded],
  )

  const ensureSample = useCallback(() => {
    return run(async () => {
      await whenLoaded()
      const current = recordsRef.current
      if (!readable.current || !current) {
        if (!readable.current) refuse()
        return
      }
      const sample = harvestMoon()
      const existing = current.find((row) => row.project.id === sample.id)?.project
      if (existing && !existing.archived) return
      const updated = existing ? apply(existing, { type: 'set-archived', archived: false }) : sample
      const rev = revision.current
      try {
        setStatus(copy.saving)
        const saved = await putStoredProject(updated)
        past.current = [...past.current, current].slice(-HISTORY_LIMIT)
        future.current = []
        if (revision.current === rev) {
          const nextRows = upsertRow(current, saved)
          recordsRef.current = nextRows
          setRecords(nextRows)
        }
        setError(false)
        setStatus(copy.saved)
        const granted = await persistDeviceStorage()
        setPersistenceDenied(granted === false)
      } catch {
        refuse()
      }
    })
  }, [refuse, run, setStatus, whenLoaded])

  const remove = useCallback(
    (id: string) => {
      return run(async () => {
        await whenLoaded()
        const current = recordsRef.current
        if (!readable.current || !current) {
          if (!readable.current) refuse()
          return
        }
        if (!current.some((row) => row.project.id === id)) return
        const rev = revision.current
        try {
          setStatus(copy.saving)
          await deleteStoredProject(id)
          past.current = [...past.current, current].slice(-HISTORY_LIMIT)
          future.current = []
          if (revision.current === rev) {
            const nextRows = current.filter((row) => row.project.id !== id)
            recordsRef.current = nextRows
            setRecords(nextRows)
          }
          setError(false)
          setStatus(copy.saved)
          const granted = await persistDeviceStorage()
          setPersistenceDenied(granted === false)
        } catch {
          refuse()
        }
      })
    },
    [refuse, run, setStatus, whenLoaded],
  )

  const undo = useCallback(() => {
    return run(async () => {
      await whenLoaded()
      const previous = past.current.at(-1)
      const current = recordsRef.current
      if (!readable.current || !previous || !current) {
        if (!readable.current) refuse()
        return
      }
      const rev = revision.current
      try {
        setStatus(copy.saving)
        const saved = await syncProjectDiff(current, previous)
        past.current = past.current.slice(0, -1)
        future.current = [current, ...future.current]
        if (revision.current === rev) {
          recordsRef.current = saved
          setRecords(saved)
          setError(false)
          setStatus(copy.saved)
        }
      } catch {
        if (revision.current === rev) refuse()
      }
    })
  }, [refuse, run, setStatus, whenLoaded])

  const redo = useCallback(() => {
    return run(async () => {
      await whenLoaded()
      const next = future.current[0]
      const current = recordsRef.current
      if (!readable.current || !next || !current) {
        if (!readable.current) refuse()
        return
      }
      const rev = revision.current
      try {
        setStatus(copy.saving)
        const saved = await syncProjectDiff(current, next)
        future.current = future.current.slice(1)
        past.current = [...past.current, current].slice(-HISTORY_LIMIT)
        if (revision.current === rev) {
          recordsRef.current = saved
          setRecords(saved)
          setError(false)
          setStatus(copy.saved)
        }
      } catch {
        if (revision.current === rev) refuse()
      }
    })
  }, [refuse, run, setStatus, whenLoaded])

  const projectById = useCallback((id: string) => {
    return recordsRef.current?.find((row) => row.project.id === id)?.project
  }, [])

  const persistOpened = useCallback(
    async (
      opened: Extract<OpenedArchive, { kind: 'opened' }>,
      handle?: FileSystemFileHandle,
    ): Promise<StoredProject> => {
      if (opened.migrated && opened.legacy !== undefined) {
        await backupLegacyProject(opened.project.id, opened.legacy, opened.project)
      }
      for (const item of opened.media) {
        await saveMedia(item.hash, {
          mime: item.mime,
          name: item.name,
          data: bytesToArrayBuffer(item.bytes),
        })
      }
      for (const item of opened.originals) {
        await saveOriginal(opened.project.id, item.name, bytesToArrayBuffer(item.bytes))
      }
      const saved = await putStoredProject(opened.project)
      if (handle) {
        try {
          await saveProjectHandle(opened.project.id, handle)
        } catch {
          // The project is on this device. The next save can ask for a file again.
        }
      }
      return saved
    },
    [],
  )

  const openArchive = useCallback(
    (bytes: Uint8Array, handle?: FileSystemFileHandle): Promise<OpenArchiveOutcome> => {
      return run(async () => {
        await whenLoaded()
        const loaded = recordsRef.current
        if (!readable.current || !loaded) {
          if (!readable.current) refuse()
          return { kind: 'rejected' as const }
        }
        const opened = openArchiveBytes(bytes)
        if (opened.kind === 'newer') {
          setStatus(copy.newerFile)
          return { kind: 'newer' as const }
        }
        if (opened.kind === 'rejected') return { kind: 'rejected' as const }
        const rev = revision.current
        try {
          const base = recordsRef.current ?? loaded
          setStatus(copy.saving)
          const saved = await persistOpened(opened, handle)
          past.current = [...past.current, base].slice(-HISTORY_LIMIT)
          future.current = []
          if (revision.current === rev) {
            const nextRows = upsertRow(base, saved)
            recordsRef.current = nextRows
            setRecords(nextRows)
            setError(false)
            setStatus(opened.migrated ? copy.upgradedFile : copy.saved)
          }
          const granted = await persistDeviceStorage()
          if (revision.current === rev) setPersistenceDenied(granted === false)
          return { kind: 'opened' as const, id: opened.project.id }
        } catch {
          if (revision.current === rev) refuse()
          return { kind: 'rejected' as const }
        }
      })
    },
    [persistOpened, refuse, run, setStatus, whenLoaded],
  )

  const exportAll = useCallback((): Promise<'saved' | 'aborted' | 'empty'> => {
    return run(async () => {
      await whenLoaded()
      const current = recordsRef.current
      if (!readable.current || !current) {
        if (!readable.current) refuse()
        return 'aborted' as const
      }
      if (current.length === 0) return 'empty' as const
      try {
        const result = await writeAllProjects(current.map((row) => row.project))
        if (result === 'saved') setStatus(copy.allProjectsSaved)
        return result
      } catch {
        return 'aborted' as const
      }
    })
  }, [refuse, run, setStatus, whenLoaded])

  const importLibrary = useCallback(
    (bytes: Uint8Array): Promise<ImportLibraryOutcome> => {
      return run(async () => {
        await whenLoaded()
        const loaded = recordsRef.current
        if (!readable.current || !loaded) {
          if (!readable.current) refuse()
          return { kind: 'rejected' as const }
        }
        const unpacked = unpackLibraryArchive(bytes)
        if (unpacked.kind === 'newer') {
          setStatus(copy.newerLibrary)
          return { kind: 'newer' as const }
        }
        if (unpacked.kind === 'rejected') {
          setStatus(copy.libraryUnreadable)
          return { kind: 'rejected' as const }
        }
        const openedProjects: Extract<OpenedArchive, { kind: 'opened' }>[] = []
        for (const archive of unpacked.archives) {
          const opened = openArchiveBytes(archive)
          if (opened.kind === 'newer') {
            setStatus(copy.newerFile)
            return { kind: 'newer' as const }
          }
          if (opened.kind === 'opened') openedProjects.push(opened)
        }
        if (openedProjects.length === 0) {
          setStatus(copy.libraryUnreadable)
          return { kind: 'rejected' as const }
        }
        const rev = revision.current
        try {
          const base = recordsRef.current ?? loaded
          setStatus(copy.saving)
          let nextRows = base
          let migrated = false
          for (const opened of openedProjects) {
            const saved = await persistOpened(opened)
            nextRows = upsertRow(nextRows, saved)
            if (opened.migrated) migrated = true
          }
          past.current = [...past.current, base].slice(-HISTORY_LIMIT)
          future.current = []
          if (revision.current === rev) {
            recordsRef.current = nextRows
            setRecords(nextRows)
            setError(false)
            setStatus(
              migrated
                ? copy.upgradedFile
                : openedProjects.length === 1
                  ? copy.oneProjectImported
                  : fill(copy.projectsImported, { n: String(openedProjects.length) }),
            )
          }
          const granted = await persistDeviceStorage()
          if (revision.current === rev) setPersistenceDenied(granted === false)
          return { kind: 'imported' as const, count: openedProjects.length, migrated }
        } catch {
          if (revision.current === rev) refuse()
          return { kind: 'rejected' as const }
        }
      })
    },
    [persistOpened, refuse, run, setStatus, whenLoaded],
  )

  const acceptImport = useCallback(
    (result: ImportedScript, title: string): Promise<string | null> => {
      return run(async () => {
        await whenLoaded()
        const loaded = recordsRef.current
        if (!readable.current || !loaded) {
          if (!readable.current) refuse()
          return null
        }
        let project = createProject({ title })
        try {
          const adopted = adoptImported(project.categories, result.categories, result.elements)
          const commands: AtomicCommand[] = [
            { type: 'set-script', script: result.script, scenes: result.scenes },
            ...adopted.categories.map((category): AtomicCommand => ({ type: 'add-category', category })),
            ...adopted.elements.map((element): AtomicCommand => ({ type: 'add-element', element })),
            { type: 'renumber-cast' },
          ]
          project = apply(project, { type: 'batch', commands })
        } catch {
          return null
        }
        const rev = revision.current
        try {
          if (result.original) {
            await saveOriginal(project.id, result.original.name, bytesToArrayBuffer(result.original.bytes))
          }
          const base = recordsRef.current ?? loaded
          setStatus(copy.saving)
          const saved = await putStoredProject(project)
          past.current = [...past.current, base].slice(-HISTORY_LIMIT)
          future.current = []
          if (revision.current === rev) {
            const nextRows = upsertRow(base, saved)
            recordsRef.current = nextRows
            setRecords(nextRows)
            setError(false)
            setStatus(copy.saved)
          }
          const granted = await persistDeviceStorage()
          if (revision.current === rev) setPersistenceDenied(granted === false)
          return project.id
        } catch {
          if (revision.current === rev) refuse()
          return null
        }
      })
    },
    [refuse, run, setStatus, whenLoaded],
  )

  const mergeScript = useCallback(
    (id: string, result: ImportedScript, options?: ScriptMergeOptions): Promise<ScriptMergeResult | null> => {
      return run(async () => {
        await whenLoaded()
        const loaded = recordsRef.current
        if (!readable.current || !loaded) {
          if (!readable.current) refuse()
          return null
        }
        const target = loaded.find((row) => row.project.id === id)
        if (!target?.project.script) return null
        let merged: ScriptMergeResult
        let updated: Project
        try {
          merged = mergeScriptRevision(target.project, result, options)
          updated = apply(target.project, merged.command)
        } catch {
          return null
        }
        const rev = revision.current
        try {
          if (result.original) {
            await saveOriginal(updated.id, result.original.name, bytesToArrayBuffer(result.original.bytes))
          }
          const base = recordsRef.current ?? loaded
          setStatus(copy.saving)
          const saved = await putStoredProject(updated)
          past.current = [...past.current, base].slice(-HISTORY_LIMIT)
          future.current = []
          if (revision.current === rev) {
            const nextRows = upsertRow(base, saved)
            recordsRef.current = nextRows
            setRecords(nextRows)
            setError(false)
            setStatus(copy.scriptMerged)
          }
          const granted = await persistDeviceStorage()
          if (revision.current === rev) setPersistenceDenied(granted === false)
          return merged
        } catch {
          if (revision.current === rev) refuse()
          return null
        }
      })
    },
    [refuse, run, setStatus, whenLoaded],
  )

  const replaceScript = useCallback(
    (id: string, result: ImportedScript): Promise<boolean> => {
      return run(async () => {
        await whenLoaded()
        const loaded = recordsRef.current
        if (!readable.current || !loaded) {
          if (!readable.current) refuse()
          return false
        }
        const target = loaded.find((row) => row.project.id === id)
        if (!target) return false
        let updated: Project
        try {
          const adopted = adoptImported(target.project.categories, result.categories, result.elements)
          const commands: AtomicCommand[] = [
            { type: 'set-script', script: result.script, scenes: result.scenes },
            ...adopted.categories.map((category): AtomicCommand => ({ type: 'add-category', category })),
            ...adopted.elements.map((element): AtomicCommand => ({ type: 'add-element', element })),
            { type: 'renumber-cast' },
          ]
          updated = apply(target.project, { type: 'batch', commands })
        } catch {
          return false
        }
        const rev = revision.current
        try {
          if (result.original) {
            await saveOriginal(updated.id, result.original.name, bytesToArrayBuffer(result.original.bytes))
          }
          const base = recordsRef.current ?? loaded
          setStatus(copy.saving)
          const saved = await putStoredProject(updated)
          past.current = [...past.current, base].slice(-HISTORY_LIMIT)
          future.current = []
          if (revision.current === rev) {
            const nextRows = upsertRow(base, saved)
            recordsRef.current = nextRows
            setRecords(nextRows)
            setError(false)
            setStatus(copy.scriptReplaced)
          }
          const granted = await persistDeviceStorage()
          if (revision.current === rev) setPersistenceDenied(granted === false)
          return true
        } catch {
          if (revision.current === rev) refuse()
          return false
        }
      })
    },
    [refuse, run, setStatus, whenLoaded],
  )

  const reloadFromDisk = useCallback(
    (projectId: string): Promise<ReloadFromDiskOutcome> => {
      return run(async () => {
        await whenLoaded()
        const loaded = recordsRef.current
        if (!readable.current || !loaded) {
          if (!readable.current) refuse()
          return { kind: 'unreadable' as const }
        }
        const rev = revision.current
        try {
          await flushScheduledProject()
          const result = await readOpenProjectFromHandle(projectId)
          if (result.kind === 'newer') {
            setStatus(copy.newerFile)
            return { kind: 'newer' as const }
          }
          if (result.kind === 'no-handle' || result.kind === 'unreadable') {
            setStatus(copy.reloadFromDiskFailed)
            return { kind: result.kind }
          }
          const base = recordsRef.current ?? loaded
          past.current = [...past.current, base].slice(-HISTORY_LIMIT)
          future.current = []
          if (revision.current === rev) {
            const nextRows = upsertRow(base, result.saved)
            recordsRef.current = nextRows
            setRecords(nextRows)
            setError(false)
            setStatus(copy.reloadedFromDisk)
          }
          return { kind: 'reloaded' as const, id: result.saved.project.id }
        } catch {
          if (revision.current === rev) setStatus(copy.reloadFromDiskFailed)
          return { kind: 'unreadable' as const }
        }
      })
    },
    [refuse, run, setStatus, whenLoaded],
  )

  const applyRemote = useCallback(
    (id: string, transform: (project: Project) => Project) => {
      return run(async () => {
        await whenLoaded()
        const loaded = recordsRef.current
        if (!readable.current || !loaded) return
        const target = loaded.find((row) => row.project.id === id)
        if (!target) return
        const updated = transform(target.project)
        if (deepEqual(updated, target.project)) return
        const rev = revision.current
        try {
          const saved = await putStoredProject(updated)
          if (revision.current === rev) {
            const nextRows = upsertRow(recordsRef.current ?? loaded, saved)
            recordsRef.current = nextRows
            setRecords(nextRows)
            setError(false)
          }
        } catch {
          // Ignore transient write error; next sync tick will reconcile
        }
      })
    },
    [run, whenLoaded],
  )

  const upsertRemoteProject = useCallback(
    (project: Project) => {
      return run(async (): Promise<string | null> => {
        await whenLoaded()
        const loaded = recordsRef.current
        if (!readable.current || !loaded) return null
        const rev = revision.current
        try {
          const saved = await putStoredProject(project)
          if (revision.current === rev) {
            const nextRows = upsertRow(recordsRef.current ?? loaded, saved)
            recordsRef.current = nextRows
            setRecords(nextRows)
            setError(false)
          }
          return saved.project.id
        } catch {
          return null
        }
      })
    },
    [run, whenLoaded],
  )

  const canUndo = useCallback(() => past.current.length > 0, [])
  const canRedo = useCallback(() => future.current.length > 0, [])

  return {
    records,
    error,
    persistenceDenied,
    sampleId: SAMPLE_PROJECT_ID,
    projectById,
    change,
    applyRemote,
    upsertRemoteProject,
    create,
    ensureSample,
    remove,
    undo,
    redo,
    canUndo,
    canRedo,
    openArchive,
    exportAll,
    importLibrary,
    reloadFromDisk,
    acceptImport,
    mergeScript,
    replaceScript,
  }
}

function bytesToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(copy).set(bytes)
  return copy
}

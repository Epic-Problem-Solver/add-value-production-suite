import { useCallback, useEffect, useRef, useState } from 'react'
import { apply, createProject, type Command, type Project } from '../model'
import { harvestMoon, SAMPLE_PROJECT_ID } from '../sample/harvest-moon'
import {
  listStoredProjects,
  persistDeviceStorage,
  replaceProjects,
  saveStoredProject,
  type StoredProject,
} from '../store/db'
import { bindProjectWriter, flushScheduledProject } from '../store/schedule'
import { registerAutosaveFlush } from './update'
import { copy } from './copy'

const HISTORY_LIMIT = 200

function homeReadFailed(): boolean {
  return import.meta.env.DEV && new URLSearchParams(window.location.search).get('home') === 'error'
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

  const run = useCallback((task: () => Promise<void>) => {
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

  const commit = useCallback(
    (mutate: (projects: Project[]) => Project[]) => {
      return run(async () => {
        await whenLoaded()
        const current = recordsRef.current
        if (!readable.current || !current) {
          if (!readable.current) refuse()
          return
        }
        let next: Project[]
        try {
          next = mutate(current.map((row) => row.project))
        } catch {
          return
        }
        if (JSON.stringify(next) === JSON.stringify(current.map((row) => row.project))) return
        const rev = revision.current
        try {
          setStatus(copy.saving)
          const saved = await replaceProjects(next)
          past.current = [...past.current, current].slice(-HISTORY_LIMIT)
          future.current = []
          if (revision.current === rev) {
            recordsRef.current = saved
            setRecords(saved)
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

  const saveNext = useCallback(
    (previous: StoredProject[], next: Project[], rev: number) => {
      return run(async () => {
        if (!readable.current) {
          if (revision.current === rev) refuse()
          return
        }
        try {
          setStatus(copy.saving)
          const saved = await replaceProjects(next)
          past.current = [...past.current, previous].slice(-HISTORY_LIMIT)
          future.current = []
          if (revision.current === rev) {
            recordsRef.current = saved
            setRecords(saved)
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
        return commit((projects) =>
          projects.map((project) => (project.id === id ? apply(project, command) : project)),
        )
      }
      let next: Project[]
      try {
        next = current.map((row) => (row.project.id === id ? apply(row.project, command) : row.project))
      } catch {
        return Promise.resolve()
      }
      if (JSON.stringify(next) === JSON.stringify(current.map((row) => row.project))) return Promise.resolve()
      revision.current += 1
      const rev = revision.current
      recordsRef.current = next.map((project) => {
        const prior = current.find((row) => row.project.id === project.id)
        return { project, savedAt: prior?.savedAt ?? new Date().toISOString() }
      })
      setRecords(recordsRef.current)
      return saveNext(current, next, rev)
    },
    [commit, saveNext],
  )

  const create = useCallback(() => {
    return commit((projects) => [...projects, createProject({ title: copy.newProject })])
  }, [commit])

  const ensureSample = useCallback(() => {
    return commit((projects) => {
      const sample = harvestMoon()
      const existing = projects.find((project) => project.id === sample.id)
      if (!existing) return [...projects, sample]
      if (!existing.archived) return projects
      return projects.map((project) =>
        project.id === sample.id ? apply(project, { type: 'set-archived', archived: false }) : project,
      )
    })
  }, [commit])

  const remove = useCallback(
    (id: string) => commit((projects) => projects.filter((project) => project.id !== id)),
    [commit],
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
        const saved = await replaceProjects(previous.map((row) => row.project))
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
        const saved = await replaceProjects(next.map((row) => row.project))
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

  return {
    records,
    error,
    persistenceDenied,
    sampleId: SAMPLE_PROJECT_ID,
    projectById,
    change,
    create,
    ensureSample,
    remove,
    undo,
    redo,
  }
}

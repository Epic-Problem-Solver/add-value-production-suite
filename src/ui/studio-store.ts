import { useCallback, useEffect, useRef, useState } from 'react'
import {
  applyStudio,
  buildSampleStudioData,
  createStudioWorkspace,
  normalizeStudioWorkspace,
  type StudioCommand,
  type StudioWorkspace,
} from '../studio'
import {
  deleteContact,
  listContacts,
  loadStudioWorkspace,
  saveContact,
  saveStudioWorkspace,
} from '../store/db'
import type { Contact } from '../model'

const STUDIO_HISTORY_LIMIT = 100

export interface QuietUndoBanner {
  id: number
  message: string
  canUndo: boolean
}

export interface StudioSyncObserver {
  onCommand: (command: StudioCommand) => void
  onContactUpsert: (contact: Contact) => void
  onContactDelete: (contactId: string) => void
}

export function useStudioWorkspace() {
  const [workspace, setWorkspace] = useState<StudioWorkspace>(() => createStudioWorkspace())
  const [loaded, setLoaded] = useState(false)
  const [contacts, setContacts] = useState<Contact[]>([])
  const [undoBanner, setUndoBanner] = useState<QuietUndoBanner | null>(null)

  const workspaceRef = useRef<StudioWorkspace>(workspace)
  const contactsRef = useRef<Contact[]>(contacts)
  const syncObserverRef = useRef<StudioSyncObserver | null>(null)
  const pastRef = useRef<StudioWorkspace[]>([])
  const futureRef = useRef<StudioWorkspace[]>([])
  const bannerTimerRef = useRef<number | null>(null)
  const bannerSeqRef = useRef(0)

  const refreshContacts = useCallback(async () => {
    try {
      const list = await listContacts()
      list.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
      contactsRef.current = list
      setContacts(list)
    } catch {
      contactsRef.current = []
      setContacts([])
    }
  }, [])

  useEffect(() => {
    let cancel = false
    void Promise.all([loadStudioWorkspace(), listContacts()])
      .then(([saved, contactRows]) => {
        if (cancel) return
        if (saved) {
          const normalized = normalizeStudioWorkspace(saved)
          workspaceRef.current = normalized
          setWorkspace(normalized)
        }
        contactRows.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
        contactsRef.current = contactRows
        setContacts(contactRows)
        setLoaded(true)
      })
      .catch(() => {
        if (!cancel) setLoaded(true)
      })
    return () => {
      cancel = true
    }
  }, [])

  const notifyQuiet = useCallback((message: string, canUndo = true) => {
    if (bannerTimerRef.current !== null) window.clearTimeout(bannerTimerRef.current)
    bannerSeqRef.current += 1
    const seq = bannerSeqRef.current
    setUndoBanner({ id: seq, message, canUndo })
    bannerTimerRef.current = window.setTimeout(() => {
      setUndoBanner((curr) => (curr?.id === seq ? null : curr))
    }, 4500)
  }, [])

  const dismissBanner = useCallback(() => {
    if (bannerTimerRef.current !== null) window.clearTimeout(bannerTimerRef.current)
    setUndoBanner(null)
  }, [])

  const dispatch = useCallback(
    (command: StudioCommand, quietMessage?: string) => {
      const previous = workspaceRef.current
      const next = applyStudio(previous, command)
      pastRef.current = [...pastRef.current, previous].slice(-STUDIO_HISTORY_LIMIT)
      futureRef.current = []
      workspaceRef.current = next
      setWorkspace(next)
      void saveStudioWorkspace(next)
      syncObserverRef.current?.onCommand(command)
      if (quietMessage) notifyQuiet(quietMessage, true)
      return next
    },
    [notifyQuiet],
  )

  const applyRemoteCommand = useCallback((command: StudioCommand) => {
    const next = applyStudio(workspaceRef.current, command)
    workspaceRef.current = next
    setWorkspace(next)
    void saveStudioWorkspace(next)
  }, [])

  const applyRemoteSnapshot = useCallback(
    async (remoteWorkspace: StudioWorkspace, remoteContacts: Contact[]) => {
      const normalized = normalizeStudioWorkspace(remoteWorkspace)
      workspaceRef.current = normalized
      setWorkspace(normalized)
      await saveStudioWorkspace(normalized)
      for (const contact of remoteContacts) {
        await saveContact(contact)
      }
      await refreshContacts()
    },
    [refreshContacts],
  )

  const applyRemoteContactUpsert = useCallback(
    async (contact: Contact) => {
      await saveContact(contact)
      await refreshContacts()
    },
    [refreshContacts],
  )

  const applyRemoteContactDelete = useCallback(
    async (contactId: string) => {
      await deleteContact(contactId)
      await refreshContacts()
    },
    [refreshContacts],
  )

  const undo = useCallback(() => {
    const previous = pastRef.current.pop()
    if (!previous) return false
    futureRef.current.push(workspaceRef.current)
    workspaceRef.current = previous
    setWorkspace(previous)
    void saveStudioWorkspace(previous)
    dismissBanner()
    return true
  }, [dismissBanner])

  const redo = useCallback(() => {
    const next = futureRef.current.pop()
    if (!next) return false
    pastRef.current.push(workspaceRef.current)
    workspaceRef.current = next
    setWorkspace(next)
    void saveStudioWorkspace(next)
    return true
  }, [])

  const upsertContactRecord = useCallback(
    async (contact: Contact, quietMessage?: string) => {
      await saveContact(contact)
      await refreshContacts()
      syncObserverRef.current?.onContactUpsert(contact)
      if (quietMessage) notifyQuiet(quietMessage, false)
    },
    [notifyQuiet, refreshContacts],
  )

  const removeContactRecord = useCallback(
    async (contactId: string, quietMessage?: string) => {
      await deleteContact(contactId)
      dispatch({ type: 'remove-crew-meta', contactId })
      syncObserverRef.current?.onContactDelete(contactId)
      await refreshContacts()
      if (quietMessage) notifyQuiet(quietMessage, false)
    },
    [dispatch, notifyQuiet, refreshContacts],
  )

  const loadSampleStudio = useCallback(async () => {
    const { workspace: sample, contacts: sampleContacts } = buildSampleStudioData()
    for (const contact of sampleContacts) {
      await saveContact(contact)
    }
    dispatch({ type: 'replace-workspace', workspace: sample }, 'Sample Studio loaded')
    await refreshContacts()
  }, [dispatch, refreshContacts])

  const resetStudio = useCallback(async () => {
    const fresh = createStudioWorkspace()
    fresh.profile.onboardingDismissed = true
    dispatch({ type: 'replace-workspace', workspace: fresh }, 'Studio cleared')
  }, [dispatch])

  const canUndo = useCallback(() => pastRef.current.length > 0, [])

  return {
    workspace,
    loaded,
    contacts,
    undoBanner,
    syncObserverRef,
    workspaceRef,
    contactsRef,
    applyRemoteCommand,
    applyRemoteSnapshot,
    applyRemoteContactUpsert,
    applyRemoteContactDelete,
    dismissBanner,
    notifyQuiet,
    dispatch,
    undo,
    redo,
    canUndo,
    refreshContacts,
    upsertContactRecord,
    removeContactRecord,
    loadSampleStudio,
    resetStudio,
  }
}

export type StudioStoreHandle = ReturnType<typeof useStudioWorkspace>

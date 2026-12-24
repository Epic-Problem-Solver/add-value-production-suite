import { useCallback, useEffect, useRef, useState } from 'react'
import type { Command, Project } from '../model'
import { deleteSyncRoom, getSyncRoom, saveSyncRoom } from '../store/db'
import { ProjectSyncClient, type SyncStatusSnapshot } from './client'
import { generateRoomId, generateRoomKey } from './crypto'
import {
  readSyncClientId,
  readSyncDisplayName,
  readSyncRelayUrl,
  writeSyncDisplayName,
  writeSyncRelayUrl,
} from './prefs'
import {
  buildSyncInviteUrl,
  normalizeRelayUrl,
  parseSyncInvite,
  type SyncRoomConfig,
} from './protocol'

const DISCONNECTED_STATUS: SyncStatusSnapshot = {
  state: 'disconnected',
  roomId: null,
  relayUrl: null,
  peerCount: 0,
  queuedCount: 0,
  lastSyncedAt: null,
  lastError: null,
  peers: [],
  comments: [],
}

export interface UseLiveSyncOptions {
  openProject: Project | null
  view: string
  sceneId?: string
  onApplyRemoteCommands: (
    projectId: string,
    commands: readonly Command[],
    meta: { authorName?: string; conflictBackup?: boolean },
  ) => void
  onLoadRemoteSnapshot: (project: Project, room: SyncRoomConfig) => Promise<void>
  onStatusMessage: (message: string) => void
  conflictNoticeMessage: string
}

export function useLiveSync(options: UseLiveSyncOptions) {
  const [roomConfig, setRoomConfig] = useState<SyncRoomConfig | null>(null)
  const [status, setStatus] = useState<SyncStatusSnapshot>(DISCONNECTED_STATUS)
  const [displayName, setDisplayNameState] = useState<string>(() => readSyncDisplayName())
  const [relayUrl, setRelayUrlState] = useState<string>(() => readSyncRelayUrl())

  const clientRef = useRef<ProjectSyncClient | null>(null)
  const openProjectRef = useRef<Project | null>(options.openProject)
  const callbacksRef = useRef(options)

  useEffect(() => {
    openProjectRef.current = options.openProject
    callbacksRef.current = options
  }, [options])

  const stopClient = useCallback(() => {
    if (clientRef.current) {
      clientRef.current.stop()
      clientRef.current = null
    }
    setStatus(DISCONNECTED_STATUS)
  }, [])

  const connectRoom = useCallback(
    (config: SyncRoomConfig, isJoiningFresh = false) => {
      stopClient()
      setRoomConfig(config)
      const clientId = readSyncClientId()
      const client = new ProjectSyncClient(config, clientId, readSyncDisplayName(), {
        getProject: () => {
          const current = openProjectRef.current
          if (isJoiningFresh) return null
          return current && current.id === config.projectId ? current : null
        },
        applyRemoteCommands: (commands, meta) => {
          const targetProjectId =
            clientRef.current?.roomConfig.projectId && clientRef.current.roomConfig.projectId !== '__pending__'
              ? clientRef.current.roomConfig.projectId
              : (openProjectRef.current?.id ?? config.projectId)
          callbacksRef.current.onApplyRemoteCommands(targetProjectId, commands, meta)
          if (meta.conflictBackup) {
            callbacksRef.current.onStatusMessage(callbacksRef.current.conflictNoticeMessage)
          }
        },
        loadRemoteSnapshot: (project) => {
          const boundConfig: SyncRoomConfig = {
            ...config,
            projectId: project.id,
          }
          setRoomConfig(boundConfig)
          void saveSyncRoom(boundConfig)
          void callbacksRef.current.onLoadRemoteSnapshot(project, boundConfig)
        },
        onStatusChange: (nextStatus) => {
          setStatus(nextStatus)
        },
      })
      clientRef.current = client
      void client.start()
    },
    [stopClient],
  )

  // Auto-reconnect when opening a project that has a saved sync room
  const openProjectId = options.openProject?.id ?? null
  useEffect(() => {
    let cancelled = false
    void Promise.resolve().then(async () => {
      if (cancelled) return
      if (!openProjectId) {
        if (roomConfig && roomConfig.projectId !== '__pending__') {
          stopClient()
          setRoomConfig(null)
        }
        return
      }
      if (clientRef.current && clientRef.current.roomConfig.projectId === openProjectId) {
        return
      }
      const saved = await getSyncRoom(openProjectId)
      if (cancelled) return
      if (saved) {
        connectRoom(saved, false)
      } else if (roomConfig && roomConfig.projectId !== '__pending__') {
        stopClient()
        setRoomConfig(null)
      }
    })
    return () => {
      cancelled = true
    }
  }, [connectRoom, openProjectId, roomConfig, stopClient])

  // Cleanup on unmount
  useEffect(() => () => stopClient(), [stopClient])

  // Broadcast presence whenever view or scene changes
  useEffect(() => {
    const client = clientRef.current
    if (!client) return
    void client.sendPresence(options.view, options.sceneId, options.view === 'script')
  }, [options.view, options.sceneId])

  const setDisplayName = useCallback((nextName: string) => {
    const cleaned = writeSyncDisplayName(nextName)
    setDisplayNameState(cleaned)
    clientRef.current?.setDisplayName(cleaned)
  }, [])

  const setRelayUrl = useCallback((nextUrl: string) => {
    const normalized = writeSyncRelayUrl(nextUrl)
    setRelayUrlState(normalized)
  }, [])

  const startRoom = useCallback(
    async (project: Project, customRelayUrl?: string): Promise<SyncRoomConfig> => {
      const effectiveRelay = normalizeRelayUrl(customRelayUrl ?? relayUrl)
      writeSyncRelayUrl(effectiveRelay)
      setRelayUrlState(effectiveRelay)
      const config: SyncRoomConfig = {
        projectId: project.id,
        roomId: generateRoomId(),
        key: generateRoomKey(),
        relayUrl: effectiveRelay,
        lastSeq: 0,
        joinedAt: new Date().toISOString(),
        role: 'host',
      }
      await saveSyncRoom(config)
      connectRoom(config, false)
      return config
    },
    [connectRoom, relayUrl],
  )

  const joinInvite = useCallback(
    async (rawInput: string, fallbackRelayUrl?: string): Promise<boolean> => {
      const invite = parseSyncInvite(rawInput)
      if (!invite) return false
      const effectiveRelay = normalizeRelayUrl(invite.relayUrl ?? fallbackRelayUrl ?? relayUrl)
      writeSyncRelayUrl(effectiveRelay)
      setRelayUrlState(effectiveRelay)
      const config: SyncRoomConfig = {
        projectId: '__pending__',
        roomId: invite.roomId,
        key: invite.key,
        relayUrl: effectiveRelay,
        lastSeq: 0,
        joinedAt: new Date().toISOString(),
        role: 'guest',
      }
      connectRoom(config, true)
      return true
    },
    [connectRoom, relayUrl],
  )

  const disconnect = useCallback(async () => {
    const activeProjectId = roomConfig?.projectId ?? openProjectRef.current?.id
    stopClient()
    setRoomConfig(null)
    if (activeProjectId && activeProjectId !== '__pending__') {
      await deleteSyncRoom(activeProjectId)
    }
  }, [roomConfig, stopClient])

  const pushCommand = useCallback((projectId: string, command: Command) => {
    const client = clientRef.current
    if (!client) return
    if (client.roomConfig.projectId !== projectId) return
    void client.pushLocalCommand(command)
  }, [])

  const postComment = useCallback(
    async (body: string) => {
      const client = clientRef.current
      if (!client) return
      await client.postComment(body, options.view, options.sceneId)
    },
    [options.view, options.sceneId],
  )

  const setCommentResolved = useCallback(async (commentId: string, resolved: boolean) => {
    const client = clientRef.current
    if (!client) return
    await client.setCommentResolved(commentId, resolved)
  }, [])

  const inviteUrl = roomConfig
    ? buildSyncInviteUrl(window.location.href, {
        roomId: roomConfig.roomId,
        key: roomConfig.key,
        relayUrl: roomConfig.relayUrl,
      })
    : null

  return {
    roomConfig,
    status,
    displayName,
    relayUrl,
    inviteUrl,
    setDisplayName,
    setRelayUrl,
    startRoom,
    joinInvite,
    disconnect,
    pushCommand,
    postComment,
    setCommentResolved,
  }
}

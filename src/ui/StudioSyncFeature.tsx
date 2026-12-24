import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { deleteSyncRoom, getSyncRoom, saveSyncRoom } from '../store/db'
import { generateRoomId, generateRoomKey } from '../sync/crypto'
import { readSyncClientId, readSyncDisplayName, readSyncRelayUrl, writeSyncRelayUrl } from '../sync/prefs'
import {
  buildStudioSyncInviteUrl,
  normalizeRelayUrl,
  parseStudioSyncInvite,
  type SyncRoomConfig,
} from '../sync/protocol'
import {
  STUDIO_SYNC_ROOM_KEY,
  StudioSyncClient,
  type StudioSyncStatusSnapshot,
} from '../sync/studio-sync'
import { copyTextToClipboard } from './context-menu'
import { copy, fill } from './copy'
import type { useStudioWorkspace } from './studio-store'

type StudioStore = ReturnType<typeof useStudioWorkspace>

const DISCONNECTED: StudioSyncStatusSnapshot = {
  state: 'disconnected',
  roomId: null,
  relayUrl: null,
  peerCount: 0,
  lastSyncedAt: null,
  lastError: null,
}

export interface StudioSyncFeatureProps {
  studio: StudioStore
  identitySlot: HTMLElement | null
}

export default function StudioSyncFeature({ studio, identitySlot }: StudioSyncFeatureProps) {
  const [roomConfig, setRoomConfig] = useState<SyncRoomConfig | null>(null)
  const [status, setStatus] = useState<StudioSyncStatusSnapshot>(DISCONNECTED)
  const [relayUrl, setRelayUrl] = useState<string>(() => readSyncRelayUrl())
  const [joinInput, setJoinInput] = useState('')
  const [joinError, setJoinError] = useState('')
  const [notice, setNotice] = useState('')
  const [copied, setCopied] = useState(false)

  const clientRef = useRef<StudioSyncClient | null>(null)
  const studioRef = useRef(studio)
  useEffect(() => {
    studioRef.current = studio
  }, [studio])

  const stopClient = useCallback(() => {
    if (clientRef.current) {
      clientRef.current.stop()
      clientRef.current = null
    }
    setStatus(DISCONNECTED)
  }, [])

  const connect = useCallback(
    (config: SyncRoomConfig, isJoiningFresh = false) => {
      stopClient()
      setRoomConfig(config)
      const client = new StudioSyncClient(config, readSyncClientId(), readSyncDisplayName(), {
        getState: () =>
          isJoiningFresh
            ? null
            : {
                workspace: studioRef.current.workspaceRef.current,
                contacts: studioRef.current.contactsRef.current,
              },
        applyRemoteOps: async (ops) => {
          for (const op of ops) {
            if (op.kind === 'studio-command') {
              studioRef.current.applyRemoteCommand(op.command)
            } else if (op.kind === 'studio-contact-upsert') {
              await studioRef.current.applyRemoteContactUpsert(op.contact)
            } else if (op.kind === 'studio-contact-delete') {
              await studioRef.current.applyRemoteContactDelete(op.contactId)
            }
          }
        },
        loadRemoteSnapshot: async (workspace, contacts) => {
          await studioRef.current.applyRemoteSnapshot(workspace, contacts)
        },
        onStatusChange: setStatus,
      })
      clientRef.current = client
      void client.start()
    },
    [stopClient],
  )

  // Wire local studio mutations into active StudioSyncClient
  useEffect(() => {
    const observerRef = studio.syncObserverRef
    observerRef.current = {
      onCommand: (command) => {
        void clientRef.current?.pushStudioCommand(command)
      },
      onContactUpsert: (contact) => {
        void clientRef.current?.pushContactUpsert(contact)
      },
      onContactDelete: (contactId) => {
        void clientRef.current?.pushContactDelete(contactId)
      },
    }
    return () => {
      observerRef.current = null
    }
  }, [studio.syncObserverRef])

  // Auto-reconnect saved Studio Sync room once Studio finishes loading
  useEffect(() => {
    if (!studio.loaded) return
    let cancelled = false
    void getSyncRoom(STUDIO_SYNC_ROOM_KEY).then((saved) => {
      if (cancelled) return
      if (saved && !clientRef.current) {
        connect(saved, false)
      }
    })
    return () => {
      cancelled = true
    }
  }, [connect, studio.loaded])

  // Auto-join `#studio-sync=<roomId>.<key>&relay=...` links
  const joinFromText = useCallback(
    async (raw: string): Promise<boolean> => {
      const invite = parseStudioSyncInvite(raw)
      if (!invite) return false
      const effectiveRelay = normalizeRelayUrl(invite.relayUrl ?? relayUrl)
      writeSyncRelayUrl(effectiveRelay)
      setRelayUrl(effectiveRelay)
      const config: SyncRoomConfig = {
        projectId: STUDIO_SYNC_ROOM_KEY,
        roomId: invite.roomId,
        key: invite.key,
        relayUrl: effectiveRelay,
        lastSeq: 0,
        joinedAt: new Date().toISOString(),
        role: 'guest',
      }
      await saveSyncRoom(config)
      connect(config, true)
      return true
    },
    [connect, relayUrl],
  )

  useEffect(() => {
    const checkHash = () => {
      const hash = window.location.hash
      if (!hash.includes('studio-sync=')) return
      void joinFromText(hash).then((ok) => {
        if (ok) {
          setNotice(copy.studioSyncJoined)
          window.history.replaceState(null, '', '#/home')
        }
      })
    }
    checkHash()
    window.addEventListener('hashchange', checkHash)
    return () => window.removeEventListener('hashchange', checkHash)
  }, [joinFromText])

  useEffect(() => () => stopClient(), [stopClient])

  async function handleStart() {
    const effectiveRelay = normalizeRelayUrl(relayUrl)
    writeSyncRelayUrl(effectiveRelay)
    setRelayUrl(effectiveRelay)
    const config: SyncRoomConfig = {
      projectId: STUDIO_SYNC_ROOM_KEY,
      roomId: generateRoomId(),
      key: generateRoomKey(),
      relayUrl: effectiveRelay,
      lastSeq: 0,
      joinedAt: new Date().toISOString(),
      role: 'host',
    }
    await saveSyncRoom(config)
    connect(config, false)
    setNotice(copy.studioSyncStarted)
  }

  async function handleJoin() {
    setJoinError('')
    const ok = await joinFromText(joinInput)
    if (!ok) {
      setJoinError(copy.studioSyncInvalidInvite)
      return
    }
    setJoinInput('')
    setNotice(copy.studioSyncJoined)
  }

  async function handleDisconnect() {
    stopClient()
    setRoomConfig(null)
    await deleteSyncRoom(STUDIO_SYNC_ROOM_KEY)
    setNotice(copy.studioSyncDisconnected)
  }

  const inviteUrl = roomConfig
    ? buildStudioSyncInviteUrl(window.location.href, {
        roomId: roomConfig.roomId,
        key: roomConfig.key,
        relayUrl: roomConfig.relayUrl,
      })
    : null

  async function handleCopy() {
    if (!inviteUrl) return
    await copyTextToClipboard(inviteUrl)
    setCopied(true)
    setNotice(copy.studioSyncCopied)
    window.setTimeout(() => setCopied(false), 1600)
  }

  if (!identitySlot) return null

  return createPortal(
    <section className="ui-card live-sync-panel" aria-label={copy.studioSyncHeading}>
      <div className="live-sync-header">
        <h2>{copy.studioSyncHeading}</h2>
        <span className={`sync-badge sync-badge-${status.state}`}>
          {status.state === 'connected'
            ? fill(copy.liveSyncStateConnected, { n: String(Math.max(1, status.peerCount)) })
            : status.state === 'syncing' || status.state === 'connecting'
              ? copy.liveSyncStateSyncing
              : status.state === 'reconnecting'
                ? copy.liveSyncStateReconnectingClean
                : status.state === 'error'
                  ? copy.liveSyncStateError
                  : copy.liveSyncStateOff}
        </span>
      </div>
      <p className="help">{copy.studioSyncHelp}</p>

      <label className="live-sync-field">
        <span>{copy.liveSyncRelayUrlLabel}</span>
        <input
          type="text"
          value={relayUrl}
          disabled={Boolean(roomConfig)}
          onChange={(e) => setRelayUrl(e.target.value)}
        />
      </label>

      {status.lastError ? (
        <p className="live-sync-error" role="alert">
          {status.lastError}
        </p>
      ) : null}

      {notice ? (
        <p className="help" role="status">
          {notice}
        </p>
      ) : null}

      {roomConfig && inviteUrl ? (
        <div className="live-sync-room-box">
          <label className="live-sync-field">
            <span>{copy.studioSyncInviteLabel}</span>
            <input type="text" readOnly value={inviteUrl} onFocus={(e) => e.currentTarget.select()} />
          </label>
          <div className="export-actions">
            <button type="button" onClick={() => void handleCopy()}>
              {copied ? '✓ Copied' : copy.studioSyncCopyInvite}
            </button>
            <button type="button" onClick={() => void handleDisconnect()}>
              {copy.studioSyncDisconnect}
            </button>
          </div>
        </div>
      ) : (
        <div className="live-sync-actions">
          <div className="export-actions">
            <button type="button" className="primary" onClick={() => void handleStart()}>
              {copy.studioSyncStart}
            </button>
          </div>
          <div className="live-sync-join-row">
            <label className="live-sync-field">
              <span>{copy.studioSyncJoinLabel}</span>
              <input
                type="text"
                value={joinInput}
                placeholder={copy.studioSyncJoinPlaceholder}
                onChange={(e) => {
                  setJoinInput(e.target.value)
                  if (joinError) setJoinError('')
                }}
              />
            </label>
            <button type="button" disabled={!joinInput.trim()} onClick={() => void handleJoin()}>
              {copy.studioSyncJoinAction}
            </button>
          </div>
          {joinError ? (
            <p className="live-sync-error" role="alert">
              {joinError}
            </p>
          ) : null}
        </div>
      )}
    </section>,
    identitySlot,
  )
}

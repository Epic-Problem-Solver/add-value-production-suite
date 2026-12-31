import { useState } from 'react'
import type { Project } from '../model'
import type { SyncRoomConfig, SyncStatusSnapshot } from '../sync'
import { readSyncAuthKey, writeSyncAuthKey } from '../sync/prefs'
import { fetchSyncAccountStatus, type SyncAccountStatus } from '../sync/protocol'
import { copyTextToClipboard } from './context-menu'
import { copy, fill } from './copy'
import { navItemLabel } from './modules'

export interface LiveSyncPillProps {
  status: SyncStatusSnapshot
  onClick: () => void
}

export function LiveSyncPill({ status, onClick }: LiveSyncPillProps) {
  if (status.state === 'disconnected' && !status.roomId) return null

  let label: string
  let tone = 'sync-pill'
  if (status.state === 'connected') {
    label = fill(copy.liveSyncStateConnected, { n: String(Math.max(1, status.peerCount)) })
    tone = 'sync-pill sync-pill-live'
  } else if (status.state === 'connecting' || status.state === 'syncing') {
    label = copy.liveSyncStateSyncing
    tone = 'sync-pill sync-pill-syncing'
  } else if (status.state === 'reconnecting') {
    label =
      status.queuedCount > 0
        ? fill(copy.liveSyncStateReconnecting, { n: String(status.queuedCount) })
        : copy.liveSyncStateReconnectingClean
    tone = 'sync-pill sync-pill-offline'
  } else {
    label = copy.liveSyncStateError
    tone = 'sync-pill sync-pill-error'
  }

  return (
    <button type="button" className={tone} onClick={onClick} aria-label={`${copy.liveSyncHeading}: ${label}`}>
      <span className="sync-dot" aria-hidden="true" />
      <span>{label}</span>
    </button>
  )
}

export interface LiveSyncPanelProps {
  project: Project | null
  roomConfig: SyncRoomConfig | null
  status: SyncStatusSnapshot
  displayName: string
  relayUrl: string
  inviteUrl: string | null
  onDisplayNameChange: (name: string) => void
  onRelayUrlChange: (url: string) => void
  onStartRoom: () => Promise<void>
  onJoinInvite: (inviteText: string) => Promise<boolean>
  onDisconnect: () => Promise<void>
  onStatusMessage: (message: string) => void
}

export function LiveSyncPanel({
  project,
  roomConfig,
  status,
  displayName,
  relayUrl,
  inviteUrl,
  onDisplayNameChange,
  onRelayUrlChange,
  onStartRoom,
  onJoinInvite,
  onDisconnect,
  onStatusMessage,
}: LiveSyncPanelProps) {
  const [joinInput, setJoinInput] = useState('')
  const [joinError, setJoinError] = useState('')
  const [copied, setCopied] = useState(false)
  const [authKey, setAuthKey] = useState<string>(() => readSyncAuthKey())
  const [accountStatus, setAccountStatus] = useState<SyncAccountStatus | null>(null)
  const [accountError, setAccountError] = useState('')
  const [checkingAccount, setCheckingAccount] = useState(false)

  const isConnected = Boolean(roomConfig)

  async function handleCheckAccount() {
    setAccountError('')
    setCheckingAccount(true)
    try {
      const savedKey = writeSyncAuthKey(authKey)
      setAuthKey(savedKey)
      const result = await fetchSyncAccountStatus(relayUrl, savedKey)
      if (!result) {
        setAccountStatus(null)
        setAccountError(copy.liveSyncAccountError)
      } else {
        setAccountStatus(result)
      }
    } catch {
      setAccountStatus(null)
      setAccountError(copy.liveSyncAccountError)
    } finally {
      setCheckingAccount(false)
    }
  }

  async function handleJoin() {
    setJoinError('')
    const ok = await onJoinInvite(joinInput)
    if (!ok) {
      setJoinError(copy.liveSyncInvalidInvite)
      return
    }
    setJoinInput('')
    onStatusMessage(copy.liveSyncJoined)
  }

  async function handleCopyInvite() {
    if (!inviteUrl) return
    await copyTextToClipboard(inviteUrl)
    setCopied(true)
    onStatusMessage(copy.liveSyncInviteCopied)
    window.setTimeout(() => setCopied(false), 1600)
  }

  return (
    <section className="live-sync-panel" aria-label={copy.liveSyncHeading}>
      <div className="live-sync-header">
        <h2>{copy.liveSyncHeading}</h2>
        <span className={`sync-badge sync-badge-${status.state}`}>
          {status.state === 'connected'
            ? fill(copy.liveSyncStateConnected, { n: String(Math.max(1, status.peerCount)) })
            : status.state === 'syncing' || status.state === 'connecting'
              ? copy.liveSyncStateSyncing
              : status.state === 'reconnecting'
                ? status.queuedCount > 0
                  ? fill(copy.liveSyncStateReconnecting, { n: String(status.queuedCount) })
                  : copy.liveSyncStateReconnectingClean
                : status.state === 'error'
                  ? copy.liveSyncStateError
                  : copy.liveSyncStateOff}
        </span>
      </div>
      <p className="help">{copy.liveSyncHelp}</p>

      <div className="live-sync-fields">
        <label className="live-sync-field">
          <span>{copy.liveSyncDeviceNameLabel}</span>
          <input
            type="text"
            value={displayName}
            onChange={(event) => onDisplayNameChange(event.target.value)}
            maxLength={48}
          />
        </label>
        <label className="live-sync-field">
          <span>{copy.liveSyncRelayUrlLabel}</span>
          <input
            type="text"
            value={relayUrl}
            onChange={(event) => onRelayUrlChange(event.target.value)}
            disabled={isConnected}
          />
        </label>
        <label className="live-sync-field">
          <span>{copy.liveSyncAuthKeyLabel}</span>
          <input
            type="password"
            value={authKey}
            placeholder={copy.liveSyncAuthKeyPlaceholder}
            autoComplete="off"
            onChange={(event) => setAuthKey(event.target.value)}
            onBlur={() => setAuthKey(writeSyncAuthKey(authKey))}
          />
        </label>
      </div>
      <div className="export-actions">
        <button
          type="button"
          disabled={checkingAccount}
          onClick={() => void handleCheckAccount()}
        >
          {copy.liveSyncCheckAccount}
        </button>
        {accountStatus ? (
          <span className="meta-pill meta-pill-accent">
            {accountStatus.plan.toUpperCase()} ·{' '}
            {(accountStatus.storageBytes / (1024 * 1024 * 1024)).toFixed(2)} /{' '}
            {Math.round(accountStatus.storageLimitBytes / (1024 * 1024 * 1024))} GB ·{' '}
            {accountStatus.emailsSent}/{accountStatus.emailLimit} emails ·{' '}
            {accountStatus.backupRetentionDays}d backups
          </span>
        ) : null}
      </div>
      <p className="help">{copy.liveSyncAuthKeyHelp}</p>
      {accountError ? (
        <p className="live-sync-error" role="alert">
          {accountError}
        </p>
      ) : null}

      {status.lastError ? (
        <p className="live-sync-error" role="alert">
          {status.lastError}
        </p>
      ) : null}

      {status.queuedCount > 0 ? (
        <p className="help">{fill(copy.liveSyncQueuedNotice, { n: String(status.queuedCount) })}</p>
      ) : null}

      {isConnected && inviteUrl ? (
        <div className="live-sync-room-box">
          <label className="live-sync-field">
            <span>{copy.liveSyncInviteLabel}</span>
            <input type="text" readOnly value={inviteUrl} onFocus={(e) => e.currentTarget.select()} />
          </label>
          <div className="export-actions">
            <button type="button" onClick={() => void handleCopyInvite()}>
              {copied ? '✓ Copied' : copy.liveSyncCopyInvite}
            </button>
            <button type="button" onClick={() => void onDisconnect()}>
              {copy.liveSyncDisconnect}
            </button>
          </div>
          {status.peers.length > 0 ? (
            <div className="live-sync-peers">
              <strong>{copy.liveSyncPeersHeading}</strong>
              <ul className="live-sync-peer-list">
                {status.peers.map((peer) => (
                  <li key={peer.clientId} className="live-sync-peer-chip">
                    <span>{peer.name}</span>
                    <span className="live-sync-peer-view">
                      {navItemLabel(peer.view as Parameters<typeof navItemLabel>[0]) || peer.view}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="live-sync-actions">
          <div className="export-actions">
            <button
              type="button"
              disabled={!project}
              onClick={() => void onStartRoom()}
            >
              {copy.liveSyncStart}
            </button>
          </div>
          <div className="live-sync-join-row">
            <label className="live-sync-field">
              <span>{copy.liveSyncJoinLabel}</span>
              <input
                type="text"
                value={joinInput}
                placeholder={copy.liveSyncJoinPlaceholder}
                onChange={(event) => {
                  setJoinInput(event.target.value)
                  if (joinError) setJoinError('')
                }}
              />
            </label>
            <button
              type="button"
              disabled={!joinInput.trim()}
              onClick={() => void handleJoin()}
            >
              {copy.liveSyncJoinAction}
            </button>
          </div>
          {joinError ? (
            <p className="live-sync-error" role="alert">
              {joinError}
            </p>
          ) : null}
        </div>
      )}
    </section>
  )
}

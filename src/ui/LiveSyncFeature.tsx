import { useEffect, useState, type FormEvent, type MutableRefObject } from 'react'
import { createPortal } from 'react-dom'
import type { Command, Project } from '../model'
import { applyRemoteSyncCommands } from '../sync/client'
import { parseSyncInvite } from '../sync/protocol'
import { useLiveSync } from '../sync/use-live-sync'
import { copy } from './copy'
import { navItemLabel } from './modules'
import { LiveSyncPanel, LiveSyncPill } from './SyncPanel'

export interface LiveSyncFeatureProps {
  openProject: Project | null
  view: string
  sceneId?: string
  topbarSlot: HTMLElement | null
  settingsSlot: HTMLElement | null
  pushCommandRef: MutableRefObject<((projectId: string, command: Command) => void) | null>
  onApplyRemote: (projectId: string, transform: (project: Project) => Project) => Promise<void>
  onLoadRemoteProject: (project: Project) => Promise<void>
  onNavigateView: (targetView: string) => void
  onNavigateSettings: () => void
  onStatusMessage: (message: string) => void
}

export default function LiveSyncFeature({
  openProject,
  view,
  sceneId,
  topbarSlot,
  settingsSlot,
  pushCommandRef,
  onApplyRemote,
  onLoadRemoteProject,
  onNavigateView,
  onNavigateSettings,
  onStatusMessage,
}: LiveSyncFeatureProps) {
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [commentFilter, setCommentFilter] = useState<'all' | 'here'>('all')
  const [commentDraft, setCommentDraft] = useState('')

  const liveSync = useLiveSync({
    openProject,
    view,
    sceneId,
    onApplyRemoteCommands: (projectId, commands, meta) => {
      void onApplyRemote(projectId, (current) => applyRemoteSyncCommands(current, commands, meta))
    },
    onLoadRemoteSnapshot: async (remoteProject) => {
      await onLoadRemoteProject(remoteProject)
    },
    onStatusMessage,
    conflictNoticeMessage: copy.liveSyncScriptConflictNotice,
  })

  const { joinInvite, pushCommand } = liveSync

  useEffect(() => {
    pushCommandRef.current = pushCommand
    return () => {
      pushCommandRef.current = null
    }
  }, [pushCommand, pushCommandRef])

  useEffect(() => {
    const checkHashInvite = () => {
      const hash = window.location.hash
      if (!hash.includes('sync=') || hash.includes('studio-sync=')) return
      const invite = parseSyncInvite(hash)
      if (!invite) return
      void joinInvite(hash)
    }
    checkHashInvite()
    window.addEventListener('hashchange', checkHashInvite)
    return () => window.removeEventListener('hashchange', checkHashInvite)
  }, [joinInvite])

  const isRoomActive = Boolean(liveSync.roomConfig)
  const openCommentsCount = liveSync.status.comments.filter((c) => !c.resolved).length
  const visibleComments =
    commentFilter === 'here'
      ? liveSync.status.comments.filter((c) => c.view === view)
      : liveSync.status.comments

  async function handlePostComment(event: FormEvent) {
    event.preventDefault()
    const text = commentDraft.trim()
    if (!text) return
    setCommentDraft('')
    await liveSync.postComment(text)
  }

  return (
    <>
      {topbarSlot
        ? createPortal(
            <>
              {isRoomActive && liveSync.status.peers.length > 0 ? (
                <div className="sync-presence-strip" aria-label={copy.liveSyncPeersHeading}>
                  {liveSync.status.peers.slice(0, 3).map((peer) => {
                    const peerViewLabel =
                      navItemLabel(peer.view as Parameters<typeof navItemLabel>[0]) || peer.view
                    const isEditingHere = Boolean(peer.editingScript && view === 'script')
                    return (
                      <button
                        key={peer.clientId}
                        type="button"
                        className={
                          isEditingHere
                            ? 'sync-presence-chip sync-presence-chip-writing'
                            : 'sync-presence-chip'
                        }
                        title={`${peer.name} — ${peerViewLabel}`}
                        onClick={() => onNavigateView(peer.view)}
                      >
                        <span className="sync-presence-dot" aria-hidden="true" />
                        <span>{peer.name}</span>
                        <span className="sync-presence-loc">
                          {isEditingHere ? copy.teamPresenceEditingScript : peerViewLabel}
                        </span>
                      </button>
                    )
                  })}
                </div>
              ) : null}
              {isRoomActive ? (
                <button
                  type="button"
                  className="sync-comments-btn"
                  aria-expanded={commentsOpen}
                  onClick={() => setCommentsOpen((open) => !open)}
                >
                  {copy.teamCommentsToggle}
                  {openCommentsCount > 0 ? (
                    <span className="sync-comments-count">{openCommentsCount}</span>
                  ) : null}
                </button>
              ) : null}
              <LiveSyncPill status={liveSync.status} onClick={onNavigateSettings} />
            </>,
            topbarSlot,
          )
        : null}

      {isRoomActive && commentsOpen
        ? createPortal(
            <aside className="team-comments-drawer" aria-label={copy.teamCommentsHeading}>
              <div className="team-comments-head">
                <h2>{copy.teamCommentsHeading}</h2>
                <button type="button" onClick={() => setCommentsOpen(false)}>
                  {copy.close}
                </button>
              </div>
              <div className="team-comments-filters" role="group" aria-label={copy.teamCommentsHeading}>
                <button
                  type="button"
                  aria-pressed={commentFilter === 'all'}
                  onClick={() => setCommentFilter('all')}
                >
                  {copy.teamCommentsFilterAll} ({liveSync.status.comments.length})
                </button>
                <button
                  type="button"
                  aria-pressed={commentFilter === 'here'}
                  onClick={() => setCommentFilter('here')}
                >
                  {copy.teamCommentsFilterHere}
                </button>
              </div>

              <div className="team-comments-scroll">
                {visibleComments.length === 0 ? (
                  <p className="help">{copy.teamCommentsEmpty}</p>
                ) : (
                  <ul className="client-review-comment-list">
                    {visibleComments.map((comment) => {
                      const sectionLabel =
                        navItemLabel(comment.view as Parameters<typeof navItemLabel>[0]) ||
                        comment.view
                      return (
                        <li
                          key={comment.id}
                          className={
                            comment.resolved
                              ? 'client-review-comment client-review-comment-resolved'
                              : 'client-review-comment'
                          }
                        >
                          <div className="client-review-comment-head">
                            <strong>{comment.author}</strong>
                            <button
                              type="button"
                              className="team-comment-jump"
                              onClick={() => onNavigateView(comment.view)}
                            >
                              {sectionLabel}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void liveSync.setCommentResolved(comment.id, !comment.resolved)
                              }
                            >
                              {comment.resolved ? copy.clientReviewReopen : copy.clientReviewResolve}
                            </button>
                          </div>
                          <p>{comment.body}</p>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>

              <form className="team-comments-form" onSubmit={(e) => void handlePostComment(e)}>
                <input
                  type="text"
                  aria-label={copy.teamCommentsPlaceholder}
                  placeholder={copy.teamCommentsPlaceholder}
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                />
                <button type="submit" className="primary" disabled={!commentDraft.trim()}>
                  {copy.teamCommentsPost}
                </button>
              </form>
            </aside>,
            document.body,
          )
        : null}

      {settingsSlot
        ? createPortal(
            <LiveSyncPanel
              project={openProject}
              roomConfig={liveSync.roomConfig}
              status={liveSync.status}
              displayName={liveSync.displayName}
              relayUrl={liveSync.relayUrl}
              inviteUrl={liveSync.inviteUrl}
              onDisplayNameChange={liveSync.setDisplayName}
              onRelayUrlChange={liveSync.setRelayUrl}
              onStartRoom={async () => {
                if (!openProject) return
                await liveSync.startRoom(openProject)
                onStatusMessage(copy.liveSyncStarted)
              }}
              onJoinInvite={liveSync.joinInvite}
              onDisconnect={async () => {
                await liveSync.disconnect()
                setCommentsOpen(false)
                onStatusMessage(copy.liveSyncDisconnected)
              }}
              onStatusMessage={onStatusMessage}
            />,
            settingsSlot,
          )
        : null}
    </>
  )
}

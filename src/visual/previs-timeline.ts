import {
  newId,
  type AspectRatio,
  type PrevisClip,
  type PrevisClipKind,
  type PrevisClipVersion,
  type PrevisFramerate,
  type PrevisMarker,
  type PrevisResolution,
  type PrevisSequence,
  type PrevisTrack,
  type PrevisTrackKind,
  type Project,
  type Storyboard,
} from '../model'
import { frameDurationSec } from './animatic'

export const DEFAULT_PREVIS_FPS: PrevisFramerate = 24
export const DEFAULT_PREVIS_RESOLUTION: PrevisResolution = '1920x1080'
export const DEFAULT_PREVIS_ASPECT: AspectRatio = '16:9'
export const DEFAULT_PREVIS_START_TC_SEC = 3600 // 01:00:00:00 industry standard NLE sequence start
export const DEFAULT_STILL_DURATION_SEC = 3

const GENERIC_TEST_FOOTAGE_NOTE = 'Pre-vis test footage attached'

export interface RationalTimebase {
  fps: PrevisFramerate
  timebase: number
  ntsc: boolean
  frameDurationNum: number
  frameDurationDen: number
  exactFps: number
}

export interface ActiveVideoLayer {
  clip: PrevisClip
  track: PrevisTrack
  localSec: number
  sourceSec: number
  effectiveOpacity: number
  fadeBlackAlpha: number
  isTransitionOutgoing?: boolean
}

export interface ActiveAudioLayer {
  clip: PrevisClip
  track: PrevisTrack
  localSec: number
  sourceSec: number
  effectiveGain: number
  playbackRate: number
}

export interface SceneRuntimeEntry {
  sceneId: string
  sceneNumber: string
  heading: string
  cutDurationSec: number
  scriptEstimateSec: number
  firstStartSec: number
  clipCount: number
}

/** Return effective playback speed for a clip (0 when frozen, clamped 0.1..8 otherwise). */
export function clipPlaybackSpeed(clip: PrevisClip): number {
  if (clip.freezeFrame) return 0
  return Math.max(0.1, Math.min(8, clip.speed ?? 1))
}

/** Return whether a track participates in sync-locked ripple edits (defaults to true). */
export function isTrackSyncLocked(track: PrevisTrack): boolean {
  return track.syncLock !== false
}

/** Map a supported sequence frame rate to exact NLE rational timebase parameters. */
export function rationalTimebase(fps: PrevisFramerate): RationalTimebase {
  switch (fps) {
    case 12:
      return {
        fps,
        timebase: 12,
        ntsc: false,
        frameDurationNum: 1,
        frameDurationDen: 12,
        exactFps: 12,
      }
    case 23.976:
      return {
        fps,
        timebase: 24,
        ntsc: true,
        frameDurationNum: 1001,
        frameDurationDen: 24000,
        exactFps: 24000 / 1001,
      }
    case 25:
      return {
        fps,
        timebase: 25,
        ntsc: false,
        frameDurationNum: 1,
        frameDurationDen: 25,
        exactFps: 25,
      }
    case 29.97:
      return {
        fps,
        timebase: 30,
        ntsc: true,
        frameDurationNum: 1001,
        frameDurationDen: 30000,
        exactFps: 30000 / 1001,
      }
    case 30:
      return {
        fps,
        timebase: 30,
        ntsc: false,
        frameDurationNum: 1,
        frameDurationDen: 30,
        exactFps: 30,
      }
    case 24:
    default:
      return {
        fps: 24,
        timebase: 24,
        ntsc: false,
        frameDurationNum: 1,
        frameDurationDen: 24,
        exactFps: 24,
      }
  }
}

/** Convert timeline seconds to an integer frame count at the given sequence frame rate. */
export function secToFrames(seconds: number, fps: PrevisFramerate): number {
  const tb = rationalTimebase(fps)
  return Math.max(0, Math.round(Math.max(0, seconds) * tb.exactFps))
}

/** Convert an integer frame count back to seconds at the given sequence frame rate. */
export function framesToSec(frames: number, fps: PrevisFramerate): number {
  const tb = rationalTimebase(fps)
  const clamped = Math.max(0, Math.round(frames))
  return Number(((clamped * tb.frameDurationNum) / tb.frameDurationDen).toFixed(6))
}

/** Snap an arbitrary timestamp in seconds to the nearest exact frame boundary. */
export function snapToFrame(seconds: number, fps: PrevisFramerate): number {
  return framesToSec(secToFrames(seconds, fps), fps)
}

/** Minimum duration of one single frame in seconds. */
export function oneFrameSec(fps: PrevisFramerate): number {
  return framesToSec(1, fps)
}

/** Format seconds into SMPTE timecode (HH:MM:SS:FF) honoring start timecode offset. */
export function formatSmpteTimecode(
  seconds: number,
  fps: PrevisFramerate = DEFAULT_PREVIS_FPS,
  startOffsetSec = 0,
): string {
  const tb = rationalTimebase(fps)
  const baseFrames = Math.max(0, Math.round(Math.max(0, startOffsetSec) * tb.timebase))
  const offsetFrames = secToFrames(seconds, fps)
  const totalFrames = baseFrames + offsetFrames
  const ff = totalFrames % tb.timebase
  const totalSeconds = Math.floor(totalFrames / tb.timebase)
  const ss = totalSeconds % 60
  const totalMinutes = Math.floor(totalSeconds / 60)
  const mm = totalMinutes % 60
  const hh = Math.floor(totalMinutes / 60)
  return [hh, mm, ss, ff].map((part) => String(part).padStart(2, '0')).join(':')
}

/** Decode a resolution preset into numeric width and height. */
export function resolutionDimensions(resolution: PrevisResolution): { width: number; height: number } {
  switch (resolution) {
    case '1280x720':
      return { width: 1280, height: 720 }
    case '3840x2160':
      return { width: 3840, height: 2160 }
    case '1920x1080':
    default:
      return { width: 1920, height: 1080 }
  }
}

/** Return whether a clip kind can be placed on a given track kind. */
export function clipCompatibleWithTrack(clipKind: PrevisClipKind, trackKind: PrevisTrackKind): boolean {
  if (trackKind === 'audio') return clipKind === 'audio'
  return clipKind === 'video' || clipKind === 'image' || clipKind === 'slate'
}

/** Map a stored media MIME type onto a previs clip kind. */
export function clipKindFromMime(mime: string | undefined, hasMedia: boolean): PrevisClipKind {
  const normalized = mime?.toLowerCase() ?? ''
  if (normalized.startsWith('video/')) return 'video'
  if (normalized.startsWith('audio/')) return 'audio'
  if (hasMedia) return 'image'
  return 'slate'
}

/** Create a ready-to-edit multi-track nonlinear pre-vis sequence (V1, V2, A1, A2). */
export function createDefaultPrevisSequence(
  name: string,
  options: {
    id?: string
    fps?: PrevisFramerate
    resolution?: PrevisResolution
    aspectRatio?: AspectRatio
    startTimecodeSec?: number
    ids?: () => string
  } = {},
): PrevisSequence {
  const ids = options.ids ?? newId
  const trimmed = name.trim() || 'Pre-vis Sequence 1'
  return {
    id: options.id ?? ids(),
    name: trimmed,
    fps: options.fps ?? DEFAULT_PREVIS_FPS,
    resolution: options.resolution ?? DEFAULT_PREVIS_RESOLUTION,
    aspectRatio: options.aspectRatio ?? DEFAULT_PREVIS_ASPECT,
    startTimecodeSec: options.startTimecodeSec ?? DEFAULT_PREVIS_START_TC_SEC,
    tracks: [
      { id: ids(), name: 'V1', kind: 'video', muted: false, solo: false, locked: false, syncLock: true, volume: 1, opacity: 1 },
      { id: ids(), name: 'V2', kind: 'video', muted: false, solo: false, locked: false, syncLock: true, volume: 1, opacity: 1 },
      { id: ids(), name: 'A1', kind: 'audio', muted: false, solo: false, locked: false, syncLock: true, volume: 1, opacity: 1 },
      { id: ids(), name: 'A2', kind: 'audio', muted: false, solo: false, locked: false, syncLock: true, volume: 1, opacity: 1 },
    ],
    clips: [],
    markers: [],
  }
}

/** Convert an existing Storyboard (frames + animatic audio tracks) into a nonlinear PrevisSequence. */
export function importStoryboardToSequence(
  board: Storyboard,
  project: Project,
  ids: () => string = newId,
): PrevisSequence {
  const seq = createDefaultPrevisSequence(`${board.name} (Pre-vis)`, {
    fps: board.fps ?? DEFAULT_PREVIS_FPS,
    aspectRatio: board.aspectRatio ?? DEFAULT_PREVIS_ASPECT,
    ids,
  })
  const v1 = seq.tracks.find((track) => track.kind === 'video')!
  const audioTracks = seq.tracks.filter((track) => track.kind === 'audio')
  const a1 = audioTracks[0]!
  const a2 = audioTracks[1] ?? a1

  let cursor = 0
  const clips: PrevisClip[] = []
  const sceneById = new Map(project.scenes.map((scene) => [scene.id, scene]))

  for (const frame of board.frames) {
    const dur = snapToFrame(frameDurationSec(frame), seq.fps)
    const scene = frame.sceneId ? sceneById.get(frame.sceneId) : undefined
    const label = frame.title.trim() || `Frame ${frame.number}`
    clips.push({
      id: ids(),
      trackId: v1.id,
      name: label,
      kind: frame.image ? 'image' : 'slate',
      ...(frame.image ? { mediaHash: frame.image } : {}),
      sourceInSec: 0,
      startSec: snapToFrame(cursor, seq.fps),
      durationSec: Math.max(oneFrameSec(seq.fps), dur),
      ...(frame.sceneId ? { sceneId: frame.sceneId } : {}),
      ...(frame.number ? { shotNumber: frame.number } : {}),
      ...(frame.shotSize ? { shotSize: frame.shotSize } : {}),
      notes: frame.notes,
      ...(!frame.image
        ? {
            slateText: [
              scene ? `SC ${scene.number}` : '',
              frame.number ? `SHOT ${frame.number}` : '',
              label,
            ]
              .filter(Boolean)
              .join(' · '),
          }
        : {}),
      storyboardFrameId: frame.id,
    })
    cursor += dur
  }

  const totalBoardSec = Math.max(cursor, DEFAULT_STILL_DURATION_SEC)
  for (const track of board.audioTracks ?? []) {
    const targetTrack = track.kind === 'dialogue' ? a1 : a2
    const clipDuration = Math.max(1, totalBoardSec - track.startSec)
    clips.push({
      id: ids(),
      trackId: targetTrack.id,
      name: track.name,
      kind: 'audio',
      mediaHash: track.mediaHash,
      sourceInSec: 0,
      startSec: snapToFrame(Math.max(0, track.startSec), seq.fps),
      durationSec: snapToFrame(clipDuration, seq.fps),
      notes: track.kind.toUpperCase(),
      volume: track.volume,
      muted: track.muted,
    })
  }

  return { ...seq, clips }
}

/** Return total timeline duration in seconds (latest clip end or marker time). */
export function sequenceDurationSec(seq: PrevisSequence): number {
  let maxEnd = 0
  for (const clip of seq.clips) {
    const end = clip.startSec + clip.durationSec
    if (end > maxEnd) maxEnd = end
  }
  for (const marker of seq.markers) {
    if (marker.timeSec > maxEnd) maxEnd = marker.timeSec
  }
  return maxEnd
}

/** Return all tracks of a specific kind in timeline order (V1, V2... or A1, A2...). */
export function tracksOfKind(seq: PrevisSequence, kind: PrevisTrackKind): PrevisTrack[] {
  return seq.tracks.filter((track) => track.kind === kind)
}

/** Determine whether a track is active given Mute & Solo states among sibling tracks of the same kind. */
export function isTrackActive(seq: PrevisSequence, track: PrevisTrack): boolean {
  if (track.muted) return false
  const siblings = tracksOfKind(seq, track.kind)
  const anySolo = siblings.some((item) => item.solo)
  if (anySolo && !track.solo) return false
  return true
}

/** Compute transition envelope multipliers at `localSec` within a clip. */
export function clipTransitionEnvelope(
  clip: PrevisClip,
  localSec: number,
): { opacityFactor: number; fadeBlackAlpha: number } {
  let opacityFactor = 1
  let fadeBlackAlpha = 0

  if (clip.transitionIn && clip.transitionIn.type !== 'cut' && clip.transitionIn.durationSec > 0) {
    const dur = Math.min(clip.transitionIn.durationSec, clip.durationSec / 2)
    if (dur > 0 && localSec < dur) {
      const progress = Math.max(0, Math.min(1, localSec / dur))
      if (clip.transitionIn.type === 'dissolve') {
        opacityFactor = Math.min(opacityFactor, progress)
      } else if (clip.transitionIn.type === 'fade') {
        fadeBlackAlpha = Math.max(fadeBlackAlpha, 1 - progress)
      }
    }
  }

  if (clip.transitionOut && clip.transitionOut.type !== 'cut' && clip.transitionOut.durationSec > 0) {
    const dur = Math.min(clip.transitionOut.durationSec, clip.durationSec / 2)
    const remaining = clip.durationSec - localSec
    if (dur > 0 && remaining < dur) {
      const progress = Math.max(0, Math.min(1, remaining / dur))
      if (clip.transitionOut.type === 'dissolve') {
        opacityFactor = Math.min(opacityFactor, progress)
      } else if (clip.transitionOut.type === 'fade') {
        fadeBlackAlpha = Math.max(fadeBlackAlpha, 1 - progress)
      }
    }
  }

  return { opacityFactor, fadeBlackAlpha }
}

/**
 * Return all visible video layers at `timeSec`, ordered bottom-to-top (V1 first, V2 on top, etc.)
 * so a compositor can paint them sequentially with opacity & true cross-dissolve transitions.
 */
export function activeVideoClipsAt(seq: PrevisSequence, timeSec: number): ActiveVideoLayer[] {
  const videoTracks = tracksOfKind(seq, 'video')
  const layers: ActiveVideoLayer[] = []
  const touchEps = oneFrameSec(seq.fps) * 1.5

  for (const track of videoTracks) {
    if (!isTrackActive(seq, track)) continue
    const trackClips = seq.clips
      .filter((clip) => clip.trackId === track.id)
      .sort((a, b) => a.startSec - b.startSec || a.id.localeCompare(b.id))

    for (let i = 0; i < trackClips.length; i += 1) {
      const clip = trackClips[i]!
      if (timeSec < clip.startSec || timeSec >= clip.startSec + clip.durationSec) continue
      const localSec = Math.max(0, timeSec - clip.startSec)
      const env = clipTransitionEnvelope(clip, localSec)
      const baseOpacity = Math.max(0, Math.min(1, (clip.opacity ?? 1) * track.opacity))

      // True cross-dissolve: if this clip dissolves in and touches the preceding clip on the same track,
      // keep the outgoing clip visible underneath during the transition window.
      if (
        clip.transitionIn &&
        clip.transitionIn.type === 'dissolve' &&
        clip.transitionIn.durationSec > 0 &&
        i > 0
      ) {
        const transDur = Math.min(clip.transitionIn.durationSec, clip.durationSec / 2)
        const prev = trackClips[i - 1]!
        const prevEnd = prev.startSec + prev.durationSec
        if (localSec < transDur && Math.abs(prevEnd - clip.startSec) <= touchEps) {
          const prevSpeed = clipPlaybackSpeed(prev)
          const rawPrevSource = prev.sourceInSec + (prev.durationSec + localSec) * prevSpeed
          const clampedPrevSource =
            typeof prev.sourceDurationSec === 'number'
              ? Math.max(0, Math.min(prev.sourceDurationSec, rawPrevSource))
              : rawPrevSource
          const prevOpacity = Math.max(0, Math.min(1, (prev.opacity ?? 1) * track.opacity))
          layers.push({
            clip: prev,
            track,
            localSec: prev.durationSec + localSec,
            sourceSec: clampedPrevSource,
            effectiveOpacity: prevOpacity,
            fadeBlackAlpha: 0,
            isTransitionOutgoing: true,
          })
        }
      }

      const speed = clipPlaybackSpeed(clip)
      const rawSource = clip.sourceInSec + localSec * speed
      const clampedSource =
        typeof clip.sourceDurationSec === 'number'
          ? Math.max(0, Math.min(clip.sourceDurationSec, rawSource))
          : rawSource

      layers.push({
        clip,
        track,
        localSec,
        sourceSec: clampedSource,
        effectiveOpacity: baseOpacity * env.opacityFactor,
        fadeBlackAlpha: env.fadeBlackAlpha,
      })
    }
  }
  return layers
}

/** Return all audible clips (audio tracks + unmuted video clips with audio) active at `timeSec`. */
export function activeAudioClipsAt(seq: PrevisSequence, timeSec: number): ActiveAudioLayer[] {
  const trackById = new Map(seq.tracks.map((track) => [track.id, track]))
  const layers: ActiveAudioLayer[] = []
  for (const clip of seq.clips) {
    if (clip.muted || clip.freezeFrame || clip.hasAudio === false) continue
    if (clip.kind !== 'audio' && clip.kind !== 'video') continue
    const track = trackById.get(clip.trackId)
    if (!track || !isTrackActive(seq, track)) continue
    if (timeSec < clip.startSec || timeSec >= clip.startSec + clip.durationSec) continue
    const localSec = Math.max(0, timeSec - clip.startSec)
    const env = clipTransitionEnvelope(clip, localSec)
    const speed = clipPlaybackSpeed(clip)
    const gain = Math.max(0, Math.min(2, (clip.volume ?? 1) * track.volume)) * env.opacityFactor * (1 - env.fadeBlackAlpha)
    layers.push({
      clip,
      track,
      localSec,
      sourceSec: clip.sourceInSec + localSec * speed,
      effectiveGain: gain,
      playbackRate: speed,
    })
  }
  return layers
}

/** Collect snap points (0, playhead, all other clip starts/ends, markers) for magnetic timeline dragging. */
export function collectSnapTargets(
  seq: PrevisSequence,
  excludeClipId: string | null,
  playheadSec: number,
): number[] {
  const targets = new Set<number>([0, snapToFrame(playheadSec, seq.fps)])
  for (const clip of seq.clips) {
    if (clip.id === excludeClipId) continue
    targets.add(clip.startSec)
    targets.add(snapToFrame(clip.startSec + clip.durationSec, seq.fps))
  }
  for (const marker of seq.markers) {
    targets.add(marker.timeSec)
  }
  return [...targets].sort((a, b) => a - b)
}

function findNearestCollisionFreeStart(
  seq: PrevisSequence,
  trackId: string,
  excludeIds: ReadonlySet<string>,
  desiredStartSec: number,
  durationSec: number,
): number {
  const eps = 1e-4
  const others = seq.clips
    .filter((item) => item.trackId === trackId && !excludeIds.has(item.id))
    .sort((a, b) => a.startSec - b.startSec)

  const fits = (candidate: number): boolean => {
    if (candidate < -eps) return false
    const end = candidate + durationSec
    for (const other of others) {
      if (candidate < other.startSec + other.durationSec - eps && end > other.startSec + eps) {
        return false
      }
    }
    return true
  }

  const clampedDesired = Math.max(0, desiredStartSec)
  if (fits(clampedDesired)) return clampedDesired

  // Gather candidate collision-free slots directly before/after each clip on the track
  const candidates = new Set<number>([0])
  for (const other of others) {
    const before = other.startSec - durationSec
    if (before >= 0) candidates.add(before)
    candidates.add(other.startSec + other.durationSec)
  }

  let best = clampedDesired
  let bestDist = Number.POSITIVE_INFINITY
  for (const cand of candidates) {
    if (!fits(cand)) continue
    const dist = Math.abs(cand - clampedDesired)
    if (dist < bestDist) {
      bestDist = dist
      best = cand
    }
  }
  if (Number.isFinite(bestDist)) return best
  const last = others[others.length - 1]
  return last ? last.startSec + last.durationSec : clampedDesired
}

/** Move a clip to a new start time and/or compatible track, with optional magnetic snapping and overlap prevention. */
export function moveClip(
  seq: PrevisSequence,
  clipId: string,
  targetTrackId: string,
  rawStartSec: number,
  options: { snapThresholdSec?: number; snapTargets?: readonly number[]; allowOverlap?: boolean } = {},
): PrevisSequence {
  const clip = seq.clips.find((item) => item.id === clipId)
  if (!clip) return seq
  const sourceTrack = seq.tracks.find((track) => track.id === clip.trackId)
  const targetTrack = seq.tracks.find((track) => track.id === targetTrackId)
  if (!targetTrack || sourceTrack?.locked || targetTrack.locked) return seq
  if (!clipCompatibleWithTrack(clip.kind, targetTrack.kind)) return seq

  let start = Math.max(0, rawStartSec)
  const threshold = options.snapThresholdSec ?? 0
  if (threshold > 0 && options.snapTargets && options.snapTargets.length > 0) {
    let bestDelta = threshold
    let snapped = start
    for (const target of options.snapTargets) {
      const startDelta = Math.abs(start - target)
      if (startDelta < bestDelta) {
        bestDelta = startDelta
        snapped = target
      }
      const endDelta = Math.abs(start + clip.durationSec - target)
      if (endDelta < bestDelta) {
        bestDelta = endDelta
        snapped = Math.max(0, target - clip.durationSec)
      }
    }
    start = snapped
  }

  if (!options.allowOverlap) {
    start = findNearestCollisionFreeStart(seq, targetTrackId, new Set([clipId]), start, clip.durationSec)
  }

  start = snapToFrame(start, seq.fps)
  return {
    ...seq,
    clips: seq.clips.map((item) =>
      item.id === clipId ? { ...item, trackId: targetTrackId, startSec: start } : item,
    ),
  }
}

/** Non-destructively trim the left (in) edge of a clip while keeping its out point anchored in time and avoiding overlaps. */
export function trimClipStart(seq: PrevisSequence, clipId: string, newStartSec: number): PrevisSequence {
  const clip = seq.clips.find((item) => item.id === clipId)
  if (!clip) return seq
  const track = seq.tracks.find((item) => item.id === clip.trackId)
  if (track?.locked) return seq

  const minDur = oneFrameSec(seq.fps)
  const clipEnd = clip.startSec + clip.durationSec
  const isTimedMedia = clip.kind === 'video' || clip.kind === 'audio'
  const speed = clipPlaybackSpeed(clip)

  // Cannot overlap the previous clip on the same track
  let prevEnd = 0
  for (const other of seq.clips) {
    if (other.trackId !== clip.trackId || other.id === clip.id) continue
    const end = other.startSec + other.durationSec
    if (end <= clip.startSec + 1e-4 && end > prevEnd) prevEnd = end
  }

  // Earliest allowed startSec (cannot trim before timeline 0, previous clip, or before sourceInSec = 0 on timed media)
  const earliestBySource = isTimedMedia && speed > 0 ? clip.startSec - clip.sourceInSec / speed : 0
  const earliest = Math.max(0, earliestBySource, prevEnd)
  const latest = Math.max(earliest, clipEnd - minDur)
  const clampedStart = snapToFrame(Math.max(earliest, Math.min(latest, newStartSec)), seq.fps)
  const delta = clampedStart - clip.startSec
  const nextDuration = snapToFrame(Math.max(minDur, clipEnd - clampedStart), seq.fps)
  const nextSourceIn =
    isTimedMedia && speed > 0
      ? Math.max(0, snapToFrame(clip.sourceInSec + delta * speed, seq.fps))
      : clip.sourceInSec

  return {
    ...seq,
    clips: seq.clips.map((item) =>
      item.id === clipId
        ? {
            ...item,
            startSec: clampedStart,
            durationSec: nextDuration,
            sourceInSec: nextSourceIn,
          }
        : item,
    ),
  }
}

/** Non-destructively trim the right (out) edge of a clip without overlapping the next clip on the track. */
export function trimClipEnd(seq: PrevisSequence, clipId: string, newDurationSec: number): PrevisSequence {
  const clip = seq.clips.find((item) => item.id === clipId)
  if (!clip) return seq
  const track = seq.tracks.find((item) => item.id === clip.trackId)
  if (track?.locked) return seq

  const minDur = oneFrameSec(seq.fps)
  const isTimedMedia = clip.kind === 'video' || clip.kind === 'audio'
  const speed = clipPlaybackSpeed(clip)
  const maxBySource =
    isTimedMedia && speed > 0 && typeof clip.sourceDurationSec === 'number'
      ? Math.max(minDur, (clip.sourceDurationSec - clip.sourceInSec) / speed)
      : Number.POSITIVE_INFINITY

  let maxByNeighbor = Number.POSITIVE_INFINITY
  for (const other of seq.clips) {
    if (other.trackId !== clip.trackId || other.id === clip.id) continue
    if (other.startSec >= clip.startSec + clip.durationSec - 1e-4) {
      const limit = other.startSec - clip.startSec
      if (limit < maxByNeighbor) maxByNeighbor = limit
    }
  }

  const maxAllowed = Math.max(minDur, Math.min(maxBySource, maxByNeighbor))
  const clampedDur = snapToFrame(Math.max(minDur, Math.min(maxAllowed, newDurationSec)), seq.fps)

  return {
    ...seq,
    clips: seq.clips.map((item) => (item.id === clipId ? { ...item, durationSec: clampedDur } : item)),
  }
}

/** Trim the right edge of a clip and ripple downstream clips (and sync-locked tracks/markers) by the duration delta. */
export function rippleTrimClipEnd(
  seq: PrevisSequence,
  clipId: string,
  newDurationSec: number,
  options: { respectSyncLock?: boolean } = {},
): PrevisSequence {
  const clip = seq.clips.find((item) => item.id === clipId)
  if (!clip) return seq
  const track = seq.tracks.find((item) => item.id === clip.trackId)
  if (!track || track.locked) return seq

  const minDur = oneFrameSec(seq.fps)
  const isTimedMedia = clip.kind === 'video' || clip.kind === 'audio'
  const speed = clipPlaybackSpeed(clip)
  const maxBySource =
    isTimedMedia && speed > 0 && typeof clip.sourceDurationSec === 'number'
      ? Math.max(minDur, (clip.sourceDurationSec - clip.sourceInSec) / speed)
      : Number.POSITIVE_INFINITY

  const nextDur = snapToFrame(Math.max(minDur, Math.min(maxBySource, newDurationSec)), seq.fps)
  const delta = snapToFrame(nextDur - clip.durationSec, seq.fps)
  if (Math.abs(delta) < 1e-6) return seq

  const oldEnd = clip.startSec + clip.durationSec - 1e-4
  const trackById = new Map(seq.tracks.map((item) => [item.id, item]))
  const syncRipple = options.respectSyncLock === true && isTrackSyncLocked(track)

  return {
    ...seq,
    clips: seq.clips.map((item) => {
      if (item.id === clipId) return { ...item, durationSec: nextDur }
      const itemTrack = trackById.get(item.trackId)
      if (!itemTrack || itemTrack.locked) return item
      const affects = item.trackId === clip.trackId || (syncRipple && isTrackSyncLocked(itemTrack))
      if (affects && item.startSec >= oldEnd) {
        return { ...item, startSec: snapToFrame(Math.max(0, item.startSec + delta), seq.fps) }
      }
      return item
    }),
    markers: syncRipple
      ? seq.markers.map((marker) =>
          marker.timeSec >= oldEnd
            ? { ...marker, timeSec: snapToFrame(Math.max(0, marker.timeSec + delta), seq.fps) }
            : marker,
        )
      : seq.markers,
  }
}

/** Slip a timed clip's source window (`sourceInSec`) while keeping its timeline start and duration fixed. */
export function slipClip(seq: PrevisSequence, clipId: string, deltaSourceSec: number): PrevisSequence {
  const clip = seq.clips.find((item) => item.id === clipId)
  if (!clip) return seq
  const track = seq.tracks.find((item) => item.id === clip.trackId)
  if (track?.locked) return seq
  if (clip.kind !== 'video' && clip.kind !== 'audio') return seq

  const speed = clipPlaybackSpeed(clip)
  const usedSourceSpan = clip.freezeFrame ? 0 : clip.durationSec * speed
  const maxSourceIn =
    typeof clip.sourceDurationSec === 'number'
      ? Math.max(0, clip.sourceDurationSec - usedSourceSpan)
      : Number.POSITIVE_INFINITY
  const nextSourceIn = snapToFrame(Math.max(0, Math.min(maxSourceIn, clip.sourceInSec + deltaSourceSec)), seq.fps)
  if (Math.abs(nextSourceIn - clip.sourceInSec) < 1e-6) return seq

  return {
    ...seq,
    clips: seq.clips.map((item) => (item.id === clipId ? { ...item, sourceInSec: nextSourceIn } : item)),
  }
}

/** Razor-split a single clip at `splitSec`, preserving exact non-destructive `sourceInSec` on the right half. */
export function splitClipAtTime(
  seq: PrevisSequence,
  clipId: string,
  splitSec: number,
  ids: () => string = newId,
): { sequence: PrevisSequence; rightClipId: string | null } {
  const clip = seq.clips.find((item) => item.id === clipId)
  if (!clip) return { sequence: seq, rightClipId: null }
  const track = seq.tracks.find((item) => item.id === clip.trackId)
  if (track?.locked) return { sequence: seq, rightClipId: null }

  const minDur = oneFrameSec(seq.fps)
  const snapped = snapToFrame(splitSec, seq.fps)
  const leftDur = snapToFrame(snapped - clip.startSec, seq.fps)
  const rightDur = snapToFrame(clip.startSec + clip.durationSec - snapped, seq.fps)
  if (leftDur < minDur || rightDur < minDur) {
    return { sequence: seq, rightClipId: null }
  }

  const isTimedMedia = clip.kind === 'video' || clip.kind === 'audio'
  const speed = clipPlaybackSpeed(clip)
  const rightId = ids()
  const leftClip: PrevisClip = {
    ...clip,
    durationSec: leftDur,
    ...(clip.transitionOut ? { transitionOut: undefined } : {}),
  }
  delete leftClip.transitionOut

  const rightClip: PrevisClip = {
    ...clip,
    id: rightId,
    startSec: snapped,
    durationSec: rightDur,
    sourceInSec:
      isTimedMedia && speed > 0 ? snapToFrame(clip.sourceInSec + leftDur * speed, seq.fps) : clip.sourceInSec,
  }
  delete rightClip.transitionIn

  const nextClips: PrevisClip[] = []
  for (const item of seq.clips) {
    if (item.id === clipId) {
      nextClips.push(leftClip, rightClip)
    } else {
      nextClips.push(item)
    }
  }
  return { sequence: { ...seq, clips: nextClips }, rightClipId: rightId }
}

/** Razor-split the selected clip if it spans `playheadSec`, or all unlocked clips spanning `playheadSec`. */
export function razorAtPlayhead(
  seq: PrevisSequence,
  playheadSec: number,
  selectedClipId?: string | null,
  ids: () => string = newId,
): { sequence: PrevisSequence; splitCount: number; lastRightId: string | null } {
  const minDur = oneFrameSec(seq.fps)
  const snapped = snapToFrame(playheadSec, seq.fps)
  const lockedTracks = new Set(seq.tracks.filter((track) => track.locked).map((track) => track.id))

  const spansPlayhead = (clip: PrevisClip) =>
    !lockedTracks.has(clip.trackId) &&
    snapped - clip.startSec >= minDur &&
    clip.startSec + clip.durationSec - snapped >= minDur

  const targets =
    selectedClipId && seq.clips.some((clip) => clip.id === selectedClipId && spansPlayhead(clip))
      ? [selectedClipId]
      : seq.clips.filter(spansPlayhead).map((clip) => clip.id)

  let current = seq
  let splitCount = 0
  let lastRightId: string | null = null
  for (const id of targets) {
    const res = splitClipAtTime(current, id, snapped, ids)
    if (res.rightClipId) {
      current = res.sequence
      splitCount += 1
      lastRightId = res.rightClipId
    }
  }
  return { sequence: current, splitCount, lastRightId }
}

/** Delete a clip in either Lift mode (leaves a gap) or Ripple mode (pulls downstream clips earlier, honoring sync-lock). */
export function deleteClip(
  seq: PrevisSequence,
  clipId: string,
  mode: 'lift' | 'ripple',
  options: { respectSyncLock?: boolean } = {},
): PrevisSequence {
  const target = seq.clips.find((clip) => clip.id === clipId)
  if (!target) return seq
  const track = seq.tracks.find((item) => item.id === target.trackId)
  if (!track || track.locked) return seq

  const remaining = seq.clips.filter((clip) => clip.id !== clipId)
  if (mode === 'lift') {
    return { ...seq, clips: remaining }
  }
  const targetEnd = target.startSec + target.durationSec - 1e-6
  const trackById = new Map(seq.tracks.map((item) => [item.id, item]))
  const syncRipple = options.respectSyncLock === true && isTrackSyncLocked(track)

  return {
    ...seq,
    clips: remaining.map((clip) => {
      const clipTrack = trackById.get(clip.trackId)
      if (!clipTrack || clipTrack.locked) return clip
      const affects = clip.trackId === target.trackId || (syncRipple && isTrackSyncLocked(clipTrack))
      if (affects && clip.startSec >= targetEnd) {
        return { ...clip, startSec: snapToFrame(Math.max(0, clip.startSec - target.durationSec), seq.fps) }
      }
      return clip
    }),
    markers: syncRipple
      ? seq.markers.map((marker) =>
          marker.timeSec >= targetEnd
            ? { ...marker, timeSec: snapToFrame(Math.max(0, marker.timeSec - target.durationSec), seq.fps) }
            : marker,
        )
      : seq.markers,
  }
}

/** Close all gaps on a single track by packing clips back-to-back in chronological order. */
export function closeTrackGaps(seq: PrevisSequence, trackId: string): PrevisSequence {
  const track = seq.tracks.find((item) => item.id === trackId)
  if (!track || track.locked) return seq
  const onTrack = seq.clips
    .filter((clip) => clip.trackId === trackId)
    .sort((a, b) => a.startSec - b.startSec || a.id.localeCompare(b.id))
  const nextStarts = new Map<string, number>()
  let cursor = 0
  for (const clip of onTrack) {
    nextStarts.set(clip.id, snapToFrame(cursor, seq.fps))
    cursor += clip.durationSec
  }
  return {
    ...seq,
    clips: seq.clips.map((clip) =>
      nextStarts.has(clip.id) ? { ...clip, startSec: nextStarts.get(clip.id)! } : clip,
    ),
  }
}

export interface ClipMediaReplacement {
  name?: string
  kind: PrevisClipKind
  mediaHash?: string
  sourceDurationSec?: number
  sourceInSec?: number
  hasAudio?: boolean
  ideaId?: string
  notes?: string
  camera?: string
  lens?: string
  take?: string
  sourceFps?: number
  shortTakeMode?: 'shrink' | 'hold'
}

function snapshotClipToVersion(clip: PrevisClip, ids: () => string): PrevisClipVersion {
  return {
    id: clip.activeVersionId ?? ids(),
    name: clip.name,
    kind: clip.kind,
    ...(clip.mediaHash ? { mediaHash: clip.mediaHash } : {}),
    ...(typeof clip.sourceDurationSec === 'number' ? { sourceDurationSec: clip.sourceDurationSec } : {}),
    sourceInSec: clip.sourceInSec,
    ...(typeof clip.hasAudio === 'boolean' ? { hasAudio: clip.hasAudio } : {}),
    ...(clip.slateText ? { slateText: clip.slateText } : {}),
    ...(clip.storyboardFrameId ? { storyboardFrameId: clip.storyboardFrameId } : {}),
    ...(clip.ideaId ? { ideaId: clip.ideaId } : {}),
    ...(clip.camera ? { camera: clip.camera } : {}),
    ...(clip.lens ? { lens: clip.lens } : {}),
    ...(clip.take ? { take: clip.take } : {}),
    ...(typeof clip.sourceFps === 'number' ? { sourceFps: clip.sourceFps } : {}),
    ...(clip.notes ? { notes: clip.notes } : {}),
  }
}

/**
 * Swap a clip's media for test footage or a board still while keeping timeline
 * position, duration, scene/shot identity, editorial notes, transitions, and a
 * switchable Board <-> Test Footage version stack.
 */
export function replaceClipMedia(
  seq: PrevisSequence,
  clipId: string,
  replacement: ClipMediaReplacement,
  ids: () => string = newId,
): PrevisSequence {
  const clip = seq.clips.find((item) => item.id === clipId)
  if (!clip) return seq
  const track = seq.tracks.find((item) => item.id === clip.trackId)
  if (!track || track.locked) return seq
  if (!clipCompatibleWithTrack(replacement.kind, track.kind)) return seq

  const isTimedMedia = replacement.kind === 'video' || replacement.kind === 'audio'
  const sourceDurationSec =
    isTimedMedia && typeof replacement.sourceDurationSec === 'number' && replacement.sourceDurationSec > 0
      ? snapToFrame(replacement.sourceDurationSec, seq.fps)
      : undefined
  const rawSourceIn = Math.max(0, replacement.sourceInSec ?? 0)
  const sourceInSec = isTimedMedia
    ? snapToFrame(
        sourceDurationSec !== undefined
          ? Math.min(rawSourceIn, Math.max(0, sourceDurationSec - oneFrameSec(seq.fps)))
          : rawSourceIn,
        seq.fps,
      )
    : 0
  const availableFromIn =
    sourceDurationSec !== undefined ? Math.max(oneFrameSec(seq.fps), sourceDurationSec - sourceInSec) : Number.POSITIVE_INFINITY
  const shortTakeHold = replacement.shortTakeMode === 'hold' && availableFromIn < clip.durationSec
  const durationSec = shortTakeHold
    ? clip.durationSec
    : snapToFrame(Math.max(oneFrameSec(seq.fps), Math.min(clip.durationSec, availableFromIn)), seq.fps)

  return {
    ...seq,
    clips: seq.clips.map((item) => {
      if (item.id !== clipId) return item

      // Record current clip state in the version stack so directors can A/B toggle Board <-> Test Footage
      const existingVersions = item.versions ? item.versions.map((v) => ({ ...v })) : []
      if (existingVersions.length === 0) {
        existingVersions.push(snapshotClipToVersion(item, ids))
      }

      const incomingNotes = replacement.notes?.trim() ?? ''
      const shouldKeepExistingNotes =
        item.notes.trim().length > 0 &&
        (incomingNotes.length === 0 || incomingNotes === GENERIC_TEST_FOOTAGE_NOTE)
      const nextNotes = shouldKeepExistingNotes ? item.notes : incomingNotes || item.notes

      const newVerId = ids()
      const newName = replacement.name?.trim() || item.name
      const newVersion: PrevisClipVersion = {
        id: newVerId,
        name: newName,
        kind: replacement.kind,
        ...(replacement.mediaHash ? { mediaHash: replacement.mediaHash } : {}),
        ...(sourceDurationSec !== undefined ? { sourceDurationSec } : {}),
        sourceInSec,
        ...(typeof replacement.hasAudio === 'boolean' ? { hasAudio: replacement.hasAudio } : {}),
        ...(replacement.kind === 'slate' ? { slateText: newName } : {}),
        ...(replacement.ideaId ? { ideaId: replacement.ideaId } : {}),
        ...(replacement.camera ? { camera: replacement.camera } : {}),
        ...(replacement.lens ? { lens: replacement.lens } : {}),
        ...(replacement.take ? { take: replacement.take } : {}),
        ...(typeof replacement.sourceFps === 'number' ? { sourceFps: replacement.sourceFps } : {}),
        ...(incomingNotes && incomingNotes !== GENERIC_TEST_FOOTAGE_NOTE ? { notes: incomingNotes } : {}),
      }

      const next: PrevisClip = {
        ...item,
        name: newName,
        kind: replacement.kind,
        sourceInSec,
        durationSec,
        notes: nextNotes,
        versions: [...existingVersions, newVersion],
        activeVersionId: newVerId,
      }
      if (replacement.mediaHash) next.mediaHash = replacement.mediaHash
      else delete next.mediaHash
      if (sourceDurationSec !== undefined) next.sourceDurationSec = sourceDurationSec
      else delete next.sourceDurationSec
      if (typeof replacement.hasAudio === 'boolean') next.hasAudio = replacement.hasAudio
      else delete next.hasAudio
      if (replacement.ideaId) next.ideaId = replacement.ideaId
      if (replacement.camera) next.camera = replacement.camera
      if (replacement.lens) next.lens = replacement.lens
      if (replacement.take) next.take = replacement.take
      if (typeof replacement.sourceFps === 'number') next.sourceFps = replacement.sourceFps
      if (replacement.kind === 'slate') {
        next.slateText = newName || item.slateText || item.name
      } else {
        delete next.slateText
      }
      if (replacement.kind === 'audio' || replacement.kind === 'video') {
        next.volume = item.volume ?? 1
        next.muted = item.muted ?? false
      } else {
        delete next.volume
        delete next.muted
      }
      if (replacement.kind !== 'audio') {
        next.opacity = item.opacity ?? 1
        next.scale = item.scale ?? 1
      } else {
        delete next.opacity
        delete next.scale
        delete next.panX
        delete next.panY
      }
      return next
    }),
  }
}

/** Switch a clip to another stored version in its take stack (e.g., toggle Board <-> Test Footage). */
export function switchClipVersion(seq: PrevisSequence, clipId: string, versionId: string): PrevisSequence {
  const clip = seq.clips.find((item) => item.id === clipId)
  if (!clip || !clip.versions || clip.versions.length === 0) return seq
  const track = seq.tracks.find((item) => item.id === clip.trackId)
  if (!track || track.locked) return seq
  const target = clip.versions.find((ver) => ver.id === versionId)
  if (!target || !clipCompatibleWithTrack(target.kind, track.kind)) return seq

  return {
    ...seq,
    clips: seq.clips.map((item) => {
      if (item.id !== clipId) return item
      // Save any updated sourceInSec back to the previously active version before switching
      const updatedVersions = (item.versions ?? []).map((ver) =>
        ver.id === item.activeVersionId ? { ...ver, sourceInSec: item.sourceInSec } : ver,
      )
      const next: PrevisClip = {
        ...item,
        name: target.name,
        kind: target.kind,
        sourceInSec: target.sourceInSec,
        activeVersionId: target.id,
        versions: updatedVersions,
      }
      if (target.mediaHash) next.mediaHash = target.mediaHash
      else delete next.mediaHash
      if (typeof target.sourceDurationSec === 'number') next.sourceDurationSec = target.sourceDurationSec
      else delete next.sourceDurationSec
      if (typeof target.hasAudio === 'boolean') next.hasAudio = target.hasAudio
      else delete next.hasAudio
      if (target.slateText) next.slateText = target.slateText
      else delete next.slateText
      if (target.storyboardFrameId) next.storyboardFrameId = target.storyboardFrameId
      if (target.ideaId) next.ideaId = target.ideaId
      if (target.camera) next.camera = target.camera
      else delete next.camera
      if (target.lens) next.lens = target.lens
      else delete next.lens
      if (target.take) next.take = target.take
      else delete next.take
      if (typeof target.sourceFps === 'number') next.sourceFps = target.sourceFps
      else delete next.sourceFps
      if (target.kind === 'audio' || target.kind === 'video') {
        next.volume = item.volume ?? 1
        next.muted = item.muted ?? false
      } else {
        delete next.volume
        delete next.muted
      }
      return next
    }),
  }
}

/** Duplicate a clip immediately after its end point on the same track. */
export function duplicateClip(
  seq: PrevisSequence,
  clipId: string,
  ids: () => string = newId,
): { sequence: PrevisSequence; duplicateId: string | null } {
  const source = seq.clips.find((clip) => clip.id === clipId)
  if (!source) return { sequence: seq, duplicateId: null }
  const track = seq.tracks.find((item) => item.id === source.trackId)
  if (track?.locked) return { sequence: seq, duplicateId: null }
  const duplicateId = ids()
  const copyClip: PrevisClip = {
    ...source,
    id: duplicateId,
    name: `${source.name} (copy)`,
    startSec: snapToFrame(source.startSec + source.durationSec, seq.fps),
    ...(source.transitionIn ? { transitionIn: { ...source.transitionIn } } : {}),
    ...(source.transitionOut ? { transitionOut: { ...source.transitionOut } } : {}),
  }
  return {
    sequence: { ...seq, clips: [...seq.clips, copyClip] },
    duplicateId,
  }
}

/** Return the next or previous cut boundary (clip start/end or marker) relative to `currentSec`. */
export function nextCutPoint(seq: PrevisSequence, currentSec: number, direction: -1 | 1): number {
  const points = new Set<number>([0, sequenceDurationSec(seq)])
  for (const clip of seq.clips) {
    points.add(clip.startSec)
    points.add(snapToFrame(clip.startSec + clip.durationSec, seq.fps))
  }
  for (const marker of seq.markers) {
    points.add(marker.timeSec)
  }
  const sorted = [...points].sort((a, b) => a - b)
  const eps = oneFrameSec(seq.fps) * 0.5
  if (direction > 0) {
    return sorted.find((pt) => pt > currentSec + eps) ?? sorted[sorted.length - 1] ?? 0
  }
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    if (sorted[i]! < currentSec - eps) return sorted[i]!
  }
  return 0
}

/** Append a new video or audio track (auto-numbered V3, A3, etc.). */
export function addTrackToSequence(
  seq: PrevisSequence,
  kind: PrevisTrackKind,
  name?: string,
  ids: () => string = newId,
): PrevisSequence {
  const existing = tracksOfKind(seq, kind)
  const prefix = kind === 'video' ? 'V' : 'A'
  const track: PrevisTrack = {
    id: ids(),
    name: name?.trim() || `${prefix}${existing.length + 1}`,
    kind,
    muted: false,
    solo: false,
    locked: false,
    syncLock: true,
    volume: 1,
    opacity: 1,
  }
  // Keep video tracks grouped together before audio tracks
  const videoTracks = tracksOfKind(seq, 'video')
  const audioTracks = tracksOfKind(seq, 'audio')
  const nextTracks =
    kind === 'video' ? [...videoTracks, track, ...audioTracks] : [...videoTracks, ...audioTracks, track]
  return { ...seq, tracks: nextTracks }
}

/** Remove a track (and its clips) as long as at least one track remains in the sequence. */
export function removeTrackFromSequence(seq: PrevisSequence, trackId: string): PrevisSequence {
  if (seq.tracks.length <= 1) return seq
  const nextTracks = seq.tracks.filter((track) => track.id !== trackId)
  if (nextTracks.length === seq.tracks.length || nextTracks.length === 0) return seq
  return {
    ...seq,
    tracks: nextTracks,
    clips: seq.clips.filter((clip) => clip.trackId !== trackId),
  }
}

/** Return the recommended end-of-track timestamp to append a new clip cleanly. */
export function trackEndSec(seq: PrevisSequence, trackId: string): number {
  let end = 0
  for (const clip of seq.clips) {
    if (clip.trackId !== trackId) continue
    const clipEnd = clip.startSec + clip.durationSec
    if (clipEnd > end) end = clipEnd
  }
  return snapToFrame(end, seq.fps)
}

/** Add a marker snapped to the sequence frame rate. */
export function addMarkerToSequence(
  seq: PrevisSequence,
  timeSec: number,
  label: string,
  notes = '',
  color?: string,
  ids: () => string = newId,
): PrevisSequence {
  const marker: PrevisMarker = {
    id: ids(),
    timeSec: snapToFrame(Math.max(0, timeSec), seq.fps),
    label: label.trim() || 'Marker',
    notes,
    ...(color ? { color } : {}),
  }
  return {
    ...seq,
    markers: [...seq.markers, marker].sort((a, b) => a.timeSec - b.timeSec),
  }
}

/**
 * Detach embedded audio from a video clip onto an unlocked audio track (enabling J-cuts and L-cuts).
 * Mutes the video clip's embedded audio and links both clips via `linkedClipId`.
 */
export function detachAudioFromClip(
  seq: PrevisSequence,
  clipId: string,
  ids: () => string = newId,
): { sequence: PrevisSequence; audioClipId: string | null } {
  const clip = seq.clips.find((item) => item.id === clipId)
  if (!clip || clip.kind !== 'video' || !clip.mediaHash || clip.hasAudio === false) {
    return { sequence: seq, audioClipId: null }
  }
  const sourceTrack = seq.tracks.find((item) => item.id === clip.trackId)
  if (sourceTrack?.locked) return { sequence: seq, audioClipId: null }

  let working = seq
  const audioTracks = tracksOfKind(working, 'audio').filter((t) => !t.locked)
  // Pick the first unlocked audio track that has room at clip.startSec..clip.endSec, else add one
  const eps = 1e-4
  let targetTrack = audioTracks.find((t) => {
    const busy = working.clips.some(
      (c) =>
        c.trackId === t.id &&
        c.startSec < clip.startSec + clip.durationSec - eps &&
        c.startSec + c.durationSec > clip.startSec + eps,
    )
    return !busy
  })
  if (!targetTrack) {
    working = addTrackToSequence(working, 'audio', undefined, ids)
    targetTrack = tracksOfKind(working, 'audio').slice(-1)[0]!
  }

  const audioClipId = ids()
  const audioClip: PrevisClip = {
    id: audioClipId,
    trackId: targetTrack.id,
    name: `${clip.name} (Audio)`,
    kind: 'audio',
    mediaHash: clip.mediaHash,
    ...(typeof clip.sourceDurationSec === 'number' ? { sourceDurationSec: clip.sourceDurationSec } : {}),
    sourceInSec: clip.sourceInSec,
    startSec: clip.startSec,
    durationSec: clip.durationSec,
    ...(clip.sceneId ? { sceneId: clip.sceneId } : {}),
    ...(clip.shotNumber ? { shotNumber: clip.shotNumber } : {}),
    notes: clip.notes,
    volume: clip.volume ?? 1,
    muted: false,
    ...(typeof clip.speed === 'number' ? { speed: clip.speed } : {}),
    linkedClipId: clip.id,
  }

  return {
    sequence: {
      ...working,
      clips: [
        ...working.clips.map((item) =>
          item.id === clipId ? { ...item, muted: true, linkedClipId: audioClipId } : item,
        ),
        audioClip,
      ],
    },
    audioClipId,
  }
}

/**
 * Place a clip onto the timeline using 3-point placement verbs:
 * - 'append': places after the last clip on target track
 * - 'insert': splits overlapping clips at startSec and ripples downstream clips (honoring sync-lock)
 * - 'overwrite': trims/removes any clips on target track overlapped by the new clip
 */
export function insertClipAtTime(
  seq: PrevisSequence,
  newClip: PrevisClip,
  mode: 'insert' | 'overwrite' | 'append',
  options: { respectSyncLock?: boolean } = {},
  ids: () => string = newId,
): PrevisSequence {
  const track = seq.tracks.find((item) => item.id === newClip.trackId)
  if (!track || track.locked || !clipCompatibleWithTrack(newClip.kind, track.kind)) return seq

  if (mode === 'append') {
    const startSec = trackEndSec(seq, newClip.trackId)
    return {
      ...seq,
      clips: [...seq.clips, { ...newClip, startSec }],
    }
  }

  const atSec = snapToFrame(Math.max(0, newClip.startSec), seq.fps)
  const dur = snapToFrame(Math.max(oneFrameSec(seq.fps), newClip.durationSec), seq.fps)
  const placed: PrevisClip = { ...newClip, startSec: atSec, durationSec: dur }

  if (mode === 'insert') {
    const syncRipple = options.respectSyncLock === true && isTrackSyncLocked(track)
    const trackById = new Map(seq.tracks.map((item) => [item.id, item]))
    const affectedTrackIds = new Set<string>([track.id])
    if (syncRipple) {
      for (const t of seq.tracks) {
        if (!t.locked && isTrackSyncLocked(t)) affectedTrackIds.add(t.id)
      }
    }

    // First split any clip on affected tracks that spans `atSec`
    let working = seq
    const spanning = working.clips.filter(
      (c) =>
        affectedTrackIds.has(c.trackId) &&
        atSec - c.startSec >= oneFrameSec(seq.fps) &&
        c.startSec + c.durationSec - atSec >= oneFrameSec(seq.fps),
    )
    for (const c of spanning) {
      working = splitClipAtTime(working, c.id, atSec, ids).sequence
    }

    const eps = 1e-4
    return {
      ...working,
      clips: [
        ...working.clips.map((c) => {
          const ct = trackById.get(c.trackId)
          if (!ct || ct.locked || !affectedTrackIds.has(c.trackId)) return c
          if (c.startSec >= atSec - eps) {
            return { ...c, startSec: snapToFrame(c.startSec + dur, seq.fps) }
          }
          return c
        }),
        placed,
      ],
      markers: syncRipple
        ? working.markers.map((marker) =>
            marker.timeSec >= atSec - eps
              ? { ...marker, timeSec: snapToFrame(marker.timeSec + dur, seq.fps) }
              : marker,
          )
        : working.markers,
    }
  }

  // Overwrite mode: clear `[atSec, atSec + dur]` on the target track
  const endSec = snapToFrame(atSec + dur, seq.fps)
  const minDur = oneFrameSec(seq.fps)
  const eps = 1e-4
  const nextClips: PrevisClip[] = []
  for (const c of seq.clips) {
    if (c.trackId !== newClip.trackId) {
      nextClips.push(c)
      continue
    }
    const cEnd = c.startSec + c.durationSec
    if (cEnd <= atSec + eps || c.startSec >= endSec - eps) {
      // No overlap
      nextClips.push(c)
      continue
    }
    const isTimed = c.kind === 'video' || c.kind === 'audio'
    const speed = clipPlaybackSpeed(c)
    // Left remnant
    if (c.startSec < atSec - minDur * 0.5) {
      const leftDur = snapToFrame(atSec - c.startSec, seq.fps)
      if (leftDur >= minDur) {
        const left: PrevisClip = { ...c, durationSec: leftDur }
        delete left.transitionOut
        nextClips.push(left)
      }
    }
    // Right remnant
    if (cEnd > endSec + minDur * 0.5) {
      const rightDur = snapToFrame(cEnd - endSec, seq.fps)
      const trimDelta = endSec - c.startSec
      if (rightDur >= minDur) {
        const right: PrevisClip = {
          ...c,
          id: c.startSec < atSec - minDur * 0.5 ? ids() : c.id,
          startSec: endSec,
          durationSec: rightDur,
          sourceInSec: isTimed && speed > 0 ? snapToFrame(c.sourceInSec + trimDelta * speed, seq.fps) : c.sourceInSec,
        }
        delete right.transitionIn
        nextClips.push(right)
      }
    }
  }
  nextClips.push(placed)
  return { ...seq, clips: nextClips }
}

/** Heal a through-edit by merging a clip with an immediately touching adjacent clip from the same source. */
export function joinThroughEdit(
  seq: PrevisSequence,
  clipId: string,
): { sequence: PrevisSequence; joinedClipId: string | null } {
  const clip = seq.clips.find((item) => item.id === clipId)
  if (!clip) return { sequence: seq, joinedClipId: null }
  const track = seq.tracks.find((item) => item.id === clip.trackId)
  if (!track || track.locked) return { sequence: seq, joinedClipId: null }

  const onTrack = seq.clips
    .filter((item) => item.trackId === clip.trackId)
    .sort((a, b) => a.startSec - b.startSec)
  const idx = onTrack.findIndex((item) => item.id === clipId)
  if (idx < 0) return { sequence: seq, joinedClipId: null }

  const eps = oneFrameSec(seq.fps) * 1.5
  const canJoin = (left: PrevisClip, right: PrevisClip): boolean => {
    if (left.kind !== right.kind) return false
    if ((left.mediaHash ?? '') !== (right.mediaHash ?? '')) return false
    if ((left.speed ?? 1) !== (right.speed ?? 1)) return false
    if (Boolean(left.freezeFrame) !== Boolean(right.freezeFrame)) return false
    if (Math.abs(left.startSec + left.durationSec - right.startSec) > eps) return false
    if (left.kind === 'video' || left.kind === 'audio') {
      const speed = clipPlaybackSpeed(left)
      const expectedSourceIn = left.sourceInSec + left.durationSec * speed
      if (Math.abs(expectedSourceIn - right.sourceInSec) > eps * Math.max(1, speed)) return false
    }
    return true
  }

  let pair: [PrevisClip, PrevisClip] | null = null
  if (idx + 1 < onTrack.length && canJoin(clip, onTrack[idx + 1]!)) {
    pair = [clip, onTrack[idx + 1]!]
  } else if (idx > 0 && canJoin(onTrack[idx - 1]!, clip)) {
    pair = [onTrack[idx - 1]!, clip]
  }
  if (!pair) return { sequence: seq, joinedClipId: null }

  const [left, right] = pair
  const merged: PrevisClip = {
    ...left,
    durationSec: snapToFrame(left.durationSec + right.durationSec, seq.fps),
    ...(right.transitionOut ? { transitionOut: { ...right.transitionOut } } : {}),
  }
  if (!right.transitionOut) delete merged.transitionOut

  return {
    sequence: {
      ...seq,
      clips: seq.clips.filter((item) => item.id !== right.id).map((item) => (item.id === left.id ? merged : item)),
    },
    joinedClipId: left.id,
  }
}

/** Insert a freeze-frame hold clip at `playheadSec` from a video/image clip, rippling downstream clips. */
export function createFreezeFrameAtPlayhead(
  seq: PrevisSequence,
  clipId: string,
  playheadSec: number,
  holdDurationSec = 2,
  options: { respectSyncLock?: boolean } = {},
  ids: () => string = newId,
): { sequence: PrevisSequence; holdClipId: string | null } {
  const clip = seq.clips.find((item) => item.id === clipId)
  if (!clip || (clip.kind !== 'video' && clip.kind !== 'image')) {
    return { sequence: seq, holdClipId: null }
  }
  const track = seq.tracks.find((item) => item.id === clip.trackId)
  if (!track || track.locked) return { sequence: seq, holdClipId: null }

  const snapped = snapToFrame(playheadSec, seq.fps)
  const local = snapped - clip.startSec
  if (local < 0 || local > clip.durationSec) {
    return { sequence: seq, holdClipId: null }
  }

  const speed = clipPlaybackSpeed(clip)
  const frozenSourceIn =
    clip.kind === 'video' ? snapToFrame(clip.sourceInSec + local * speed, seq.fps) : clip.sourceInSec
  const holdDur = snapToFrame(Math.max(oneFrameSec(seq.fps), holdDurationSec), seq.fps)
  const holdId = ids()
  const holdClip: PrevisClip = {
    ...clip,
    id: holdId,
    name: `${clip.name} (Hold)`,
    startSec: snapped,
    durationSec: holdDur,
    sourceInSec: frozenSourceIn,
    freezeFrame: true,
    muted: true,
    hasAudio: false,
  }
  delete holdClip.transitionIn
  delete holdClip.transitionOut
  delete holdClip.linkedClipId

  const next = insertClipAtTime(seq, holdClip, 'insert', options, ids)
  return { sequence: next, holdClipId: holdId }
}

/** Lift or ripple-delete a marked `[inSec, outSec]` range across all unlocked tracks. */
export function deleteRange(
  seq: PrevisSequence,
  inSec: number,
  outSec: number,
  mode: 'lift' | 'ripple',
  ids: () => string = newId,
): PrevisSequence {
  const start = snapToFrame(Math.max(0, Math.min(inSec, outSec)), seq.fps)
  const end = snapToFrame(Math.max(inSec, outSec), seq.fps)
  const span = snapToFrame(end - start, seq.fps)
  const minDur = oneFrameSec(seq.fps)
  if (span < minDur) return seq

  const lockedTracks = new Set(seq.tracks.filter((t) => t.locked).map((t) => t.id))
  const eps = 1e-4
  const nextClips: PrevisClip[] = []

  for (const c of seq.clips) {
    if (lockedTracks.has(c.trackId)) {
      nextClips.push(c)
      continue
    }
    const cEnd = c.startSec + c.durationSec
    if (cEnd <= start + eps) {
      nextClips.push(c)
      continue
    }
    if (c.startSec >= end - eps) {
      nextClips.push(
        mode === 'ripple'
          ? { ...c, startSec: snapToFrame(Math.max(0, c.startSec - span), seq.fps) }
          : c,
      )
      continue
    }

    const isTimed = c.kind === 'video' || c.kind === 'audio'
    const speed = clipPlaybackSpeed(c)
    // Left part before `start`
    const hasLeft = c.startSec < start - minDur * 0.5
    if (hasLeft) {
      const leftDur = snapToFrame(start - c.startSec, seq.fps)
      if (leftDur >= minDur) {
        const left: PrevisClip = { ...c, durationSec: leftDur }
        delete left.transitionOut
        nextClips.push(left)
      }
    }
    // Right part after `end`
    if (cEnd > end + minDur * 0.5) {
      const rightDur = snapToFrame(cEnd - end, seq.fps)
      const trimDelta = end - c.startSec
      if (rightDur >= minDur) {
        const rightStart = mode === 'ripple' ? start : end
        const right: PrevisClip = {
          ...c,
          id: hasLeft ? ids() : c.id,
          startSec: snapToFrame(rightStart, seq.fps),
          durationSec: rightDur,
          sourceInSec: isTimed && speed > 0 ? snapToFrame(c.sourceInSec + trimDelta * speed, seq.fps) : c.sourceInSec,
        }
        delete right.transitionIn
        nextClips.push(right)
      }
    }
  }

  const nextMarkers = seq.markers
    .filter((m) => !(m.timeSec >= start - eps && m.timeSec < end - eps))
    .map((m) =>
      mode === 'ripple' && m.timeSec >= end - eps
        ? { ...m, timeSec: snapToFrame(Math.max(0, m.timeSec - span), seq.fps) }
        : m,
    )

  const cleared: PrevisSequence = {
    ...seq,
    clips: nextClips,
    markers: nextMarkers,
  }
  if (mode === 'ripple') {
    delete cleared.inSec
    delete cleared.outSec
  }
  return cleared
}

/** Move multiple selected clips together by `deltaSec`, keeping relative offsets intact. */
export function moveClipsBatch(
  seq: PrevisSequence,
  clipIds: readonly string[],
  rawDeltaSec: number,
): PrevisSequence {
  const idSet = new Set(clipIds)
  if (idSet.size === 0) return seq
  const lockedTracks = new Set(seq.tracks.filter((t) => t.locked).map((t) => t.id))
  const moving = seq.clips.filter((c) => idSet.has(c.id) && !lockedTracks.has(c.trackId))
  if (moving.length === 0) return seq

  const minStart = Math.min(...moving.map((c) => c.startSec))
  const clampedDelta = snapToFrame(Math.max(-minStart, rawDeltaSec), seq.fps)
  if (Math.abs(clampedDelta) < 1e-6) return seq

  // Reject move if any moving clip would collide with a non-moving clip on the same track
  const eps = 1e-4
  for (const c of moving) {
    const nextStart = c.startSec + clampedDelta
    const nextEnd = nextStart + c.durationSec
    const collides = seq.clips.some(
      (other) =>
        other.trackId === c.trackId &&
        !idSet.has(other.id) &&
        nextStart < other.startSec + other.durationSec - eps &&
        nextEnd > other.startSec + eps,
    )
    if (collides) return seq
  }

  return {
    ...seq,
    clips: seq.clips.map((c) =>
      idSet.has(c.id) && !lockedTracks.has(c.trackId)
        ? { ...c, startSec: snapToFrame(Math.max(0, c.startSec + clampedDelta), seq.fps) }
        : c,
    ),
  }
}

/** Delete multiple selected clips in Lift or Ripple mode. */
export function deleteClipsBatch(
  seq: PrevisSequence,
  clipIds: readonly string[],
  mode: 'lift' | 'ripple',
  options: { respectSyncLock?: boolean } = {},
): PrevisSequence {
  // Delete right-to-left so ripple offsets don't shift unvisited target IDs incorrectly
  const targets = seq.clips
    .filter((c) => clipIds.includes(c.id))
    .sort((a, b) => b.startSec - a.startSec)
  let current = seq
  for (const target of targets) {
    current = deleteClip(current, target.id, mode, options)
  }
  return current
}

/**
 * Slice a sequence to an `[inSec, outSec]` range (rebasing start to `0` and shifting `startTimecodeSec`),
 * ready for partial Screening Video export or partial NLE interchange export.
 */
export function sliceSequenceToRange(seq: PrevisSequence, inSec: number, outSec: number): PrevisSequence {
  const start = snapToFrame(Math.max(0, Math.min(inSec, outSec)), seq.fps)
  const end = snapToFrame(Math.max(inSec, outSec), seq.fps)
  const minDur = oneFrameSec(seq.fps)
  if (end - start < minDur) return seq

  const eps = 1e-4
  const slicedClips: PrevisClip[] = []

  for (const c of seq.clips) {
    const cStart = c.startSec
    const cEnd = c.startSec + c.durationSec
    const overlapStart = Math.max(cStart, start)
    const overlapEnd = Math.min(cEnd, end)
    const overlapDur = snapToFrame(overlapEnd - overlapStart, seq.fps)
    if (overlapDur < minDur - eps) continue

    const isTimed = c.kind === 'video' || c.kind === 'audio'
    const speed = clipPlaybackSpeed(c)
    const trimLeft = Math.max(0, overlapStart - cStart)
    const next: PrevisClip = {
      ...c,
      startSec: snapToFrame(overlapStart - start, seq.fps),
      durationSec: overlapDur,
      sourceInSec: isTimed && speed > 0 ? snapToFrame(c.sourceInSec + trimLeft * speed, seq.fps) : c.sourceInSec,
    }
    if (trimLeft > eps) delete next.transitionIn
    if (overlapEnd < cEnd - eps) delete next.transitionOut
    slicedClips.push(next)
  }

  const slicedMarkers: PrevisMarker[] = seq.markers
    .filter((m) => m.timeSec >= start - eps && m.timeSec <= end + eps)
    .map((m) => ({
      ...m,
      timeSec: snapToFrame(Math.max(0, m.timeSec - start), seq.fps),
    }))

  const sliced: PrevisSequence = {
    ...seq,
    startTimecodeSec: seq.startTimecodeSec + start,
    clips: slicedClips,
    markers: slicedMarkers,
  }
  delete sliced.inSec
  delete sliced.outSec
  return sliced
}

/** Summarize each scene's cut runtime on the timeline compared to its script page estimate (1 page = 60s). */
export function computeSceneRuntimeSummary(seq: PrevisSequence, project: Project): SceneRuntimeEntry[] {
  const sceneById = new Map(project.scenes.map((scene) => [scene.id, scene]))
  const v1 = tracksOfKind(seq, 'video')[0]
  const byScene = new Map<string, { cutDurationSec: number; firstStartSec: number; clipCount: number }>()

  for (const clip of seq.clips) {
    if (!clip.sceneId) continue
    if (v1 && clip.kind === 'audio') continue
    const prev = byScene.get(clip.sceneId)
    if (prev) {
      prev.cutDurationSec += clip.durationSec
      prev.firstStartSec = Math.min(prev.firstStartSec, clip.startSec)
      prev.clipCount += 1
    } else {
      byScene.set(clip.sceneId, {
        cutDurationSec: clip.durationSec,
        firstStartSec: clip.startSec,
        clipCount: 1,
      })
    }
  }

  const out: SceneRuntimeEntry[] = []
  for (const [sceneId, stats] of byScene.entries()) {
    const scene = sceneById.get(sceneId)
    if (!scene) continue
    const scriptEstimateSec = Math.max(5, Math.round((Math.max(1, scene.eighths) / 8) * 60))
    out.push({
      sceneId,
      sceneNumber: scene.number,
      heading: scene.heading,
      cutDurationSec: Number(stats.cutDurationSec.toFixed(2)),
      scriptEstimateSec,
      firstStartSec: stats.firstStartSec,
      clipCount: stats.clipCount,
    })
  }
  return out.sort((a, b) => a.firstStartSec - b.firstStartSec)
}

import {
  newId,
  type AspectRatio,
  type PrevisClip,
  type PrevisClipKind,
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
}

export interface ActiveAudioLayer {
  clip: PrevisClip
  track: PrevisTrack
  localSec: number
  sourceSec: number
  effectiveGain: number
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
      { id: ids(), name: 'V1', kind: 'video', muted: false, solo: false, locked: false, volume: 1, opacity: 1 },
      { id: ids(), name: 'V2', kind: 'video', muted: false, solo: false, locked: false, volume: 1, opacity: 1 },
      { id: ids(), name: 'A1', kind: 'audio', muted: false, solo: false, locked: false, volume: 1, opacity: 1 },
      { id: ids(), name: 'A2', kind: 'audio', muted: false, solo: false, locked: false, volume: 1, opacity: 1 },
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
 * so a compositor can paint them sequentially with opacity & transitions.
 */
export function activeVideoClipsAt(seq: PrevisSequence, timeSec: number): ActiveVideoLayer[] {
  const videoTracks = tracksOfKind(seq, 'video')
  const layers: ActiveVideoLayer[] = []
  for (const track of videoTracks) {
    if (!isTrackActive(seq, track)) continue
    const matching = seq.clips
      .filter((clip) => clip.trackId === track.id && timeSec >= clip.startSec && timeSec < clip.startSec + clip.durationSec)
      .sort((a, b) => a.startSec - b.startSec)
    for (const clip of matching) {
      const localSec = Math.max(0, timeSec - clip.startSec)
      const env = clipTransitionEnvelope(clip, localSec)
      const baseOpacity = Math.max(0, Math.min(1, (clip.opacity ?? 1) * track.opacity))
      layers.push({
        clip,
        track,
        localSec,
        sourceSec: clip.sourceInSec + localSec,
        effectiveOpacity: baseOpacity * env.opacityFactor,
        fadeBlackAlpha: env.fadeBlackAlpha,
      })
    }
  }
  return layers
}

/** Return all audible clips (audio tracks + unmuted video clips) active at `timeSec`. */
export function activeAudioClipsAt(seq: PrevisSequence, timeSec: number): ActiveAudioLayer[] {
  const trackById = new Map(seq.tracks.map((track) => [track.id, track]))
  const layers: ActiveAudioLayer[] = []
  for (const clip of seq.clips) {
    if (clip.muted) continue
    if (clip.kind !== 'audio' && clip.kind !== 'video') continue
    const track = trackById.get(clip.trackId)
    if (!track || !isTrackActive(seq, track)) continue
    if (timeSec < clip.startSec || timeSec >= clip.startSec + clip.durationSec) continue
    const localSec = Math.max(0, timeSec - clip.startSec)
    const env = clipTransitionEnvelope(clip, localSec)
    const gain = Math.max(0, Math.min(2, (clip.volume ?? 1) * track.volume)) * env.opacityFactor * (1 - env.fadeBlackAlpha)
    layers.push({
      clip,
      track,
      localSec,
      sourceSec: clip.sourceInSec + localSec,
      effectiveGain: gain,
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

/** Move a clip to a new start time and/or compatible track, with optional magnetic snapping. */
export function moveClip(
  seq: PrevisSequence,
  clipId: string,
  targetTrackId: string,
  rawStartSec: number,
  options: { snapThresholdSec?: number; snapTargets?: readonly number[] } = {},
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

  start = snapToFrame(start, seq.fps)
  return {
    ...seq,
    clips: seq.clips.map((item) =>
      item.id === clipId ? { ...item, trackId: targetTrackId, startSec: start } : item,
    ),
  }
}

/** Non-destructively trim the left (in) edge of a clip while keeping its out point anchored in time. */
export function trimClipStart(seq: PrevisSequence, clipId: string, newStartSec: number): PrevisSequence {
  const clip = seq.clips.find((item) => item.id === clipId)
  if (!clip) return seq
  const track = seq.tracks.find((item) => item.id === clip.trackId)
  if (track?.locked) return seq

  const minDur = oneFrameSec(seq.fps)
  const clipEnd = clip.startSec + clip.durationSec
  const isTimedMedia = clip.kind === 'video' || clip.kind === 'audio'

  // Earliest allowed startSec (cannot trim before timeline 0, or before sourceInSec = 0 on timed media)
  const earliestBySource = isTimedMedia ? clip.startSec - clip.sourceInSec : 0
  const earliest = Math.max(0, earliestBySource)
  const latest = Math.max(earliest, clipEnd - minDur)
  const clampedStart = snapToFrame(Math.max(earliest, Math.min(latest, newStartSec)), seq.fps)
  const delta = clampedStart - clip.startSec
  const nextDuration = snapToFrame(Math.max(minDur, clipEnd - clampedStart), seq.fps)
  const nextSourceIn = isTimedMedia ? Math.max(0, snapToFrame(clip.sourceInSec + delta, seq.fps)) : clip.sourceInSec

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

/** Non-destructively trim the right (out) edge of a clip. */
export function trimClipEnd(seq: PrevisSequence, clipId: string, newDurationSec: number): PrevisSequence {
  const clip = seq.clips.find((item) => item.id === clipId)
  if (!clip) return seq
  const track = seq.tracks.find((item) => item.id === clip.trackId)
  if (track?.locked) return seq

  const minDur = oneFrameSec(seq.fps)
  const isTimedMedia = clip.kind === 'video' || clip.kind === 'audio'
  const maxBySource =
    isTimedMedia && typeof clip.sourceDurationSec === 'number'
      ? Math.max(minDur, clip.sourceDurationSec - clip.sourceInSec)
      : Number.POSITIVE_INFINITY
  const clampedDur = snapToFrame(Math.max(minDur, Math.min(maxBySource, newDurationSec)), seq.fps)

  return {
    ...seq,
    clips: seq.clips.map((item) => (item.id === clipId ? { ...item, durationSec: clampedDur } : item)),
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
    sourceInSec: isTimedMedia ? snapToFrame(clip.sourceInSec + leftDur, seq.fps) : clip.sourceInSec,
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

/** Delete a clip in either Lift mode (leaves a gap) or Ripple mode (pulls downstream clips on the track earlier). */
export function deleteClip(seq: PrevisSequence, clipId: string, mode: 'lift' | 'ripple'): PrevisSequence {
  const target = seq.clips.find((clip) => clip.id === clipId)
  if (!target) return seq
  const track = seq.tracks.find((item) => item.id === target.trackId)
  if (track?.locked) return seq

  const remaining = seq.clips.filter((clip) => clip.id !== clipId)
  if (mode === 'lift') {
    return { ...seq, clips: remaining }
  }
  const targetEnd = target.startSec + target.durationSec - 1e-6
  return {
    ...seq,
    clips: remaining.map((clip) => {
      if (clip.trackId !== target.trackId) return clip
      if (clip.startSec >= targetEnd) {
        return { ...clip, startSec: snapToFrame(Math.max(0, clip.startSec - target.durationSec), seq.fps) }
      }
      return clip
    }),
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
  ideaId?: string
  notes?: string
}

/**
 * Swap a clip's media for test footage or a board still while keeping timeline
 * position, duration, scene/shot identity, and transitions.
 */
export function replaceClipMedia(
  seq: PrevisSequence,
  clipId: string,
  replacement: ClipMediaReplacement,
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
  const maxDur = sourceDurationSec ?? Number.POSITIVE_INFINITY
  const durationSec = snapToFrame(Math.max(oneFrameSec(seq.fps), Math.min(clip.durationSec, maxDur)), seq.fps)

  return {
    ...seq,
    clips: seq.clips.map((item) => {
      if (item.id !== clipId) return item
      const next: PrevisClip = {
        ...item,
        name: replacement.name?.trim() || item.name,
        kind: replacement.kind,
        sourceInSec: 0,
        durationSec,
        notes: replacement.notes ?? item.notes,
      }
      if (replacement.mediaHash) next.mediaHash = replacement.mediaHash
      else delete next.mediaHash
      if (sourceDurationSec !== undefined) next.sourceDurationSec = sourceDurationSec
      else delete next.sourceDurationSec
      if (replacement.ideaId) next.ideaId = replacement.ideaId
      if (replacement.kind === 'slate') {
        next.slateText = replacement.name?.trim() || item.slateText || item.name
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

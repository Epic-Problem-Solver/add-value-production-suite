import {
  aspectRatios,
  newId,
  previsFramerates,
  previsResolutions,
  type AspectRatio,
  type AtomicCommand,
  type PrevisClip,
  type PrevisClipKind,
  type PrevisFramerate,
  type PrevisMarker,
  type PrevisResolution,
  type PrevisSequence,
  type PrevisTrack,
  type PrevisTransition,
  type Project,
} from '../model'
import {
  DEFAULT_PREVIS_ASPECT,
  DEFAULT_PREVIS_FPS,
  DEFAULT_PREVIS_RESOLUTION,
  DEFAULT_PREVIS_START_TC_SEC,
  oneFrameSec,
  secToFrames,
  snapToFrame,
} from './previs-timeline'

interface OtioRationalTime {
  OTIO_SCHEMA?: string
  value?: number
  rate?: number
}

interface OtioTimeRange {
  OTIO_SCHEMA?: string
  start_time?: OtioRationalTime
  duration?: OtioRationalTime
}

interface OtioMarker {
  OTIO_SCHEMA?: string
  name?: string
  comment?: string
  marked_range?: OtioTimeRange
  metadata?: Record<string, unknown>
}

interface OtioMediaRef {
  OTIO_SCHEMA?: string
  name?: string
  target_url?: string
  available_range?: OtioTimeRange
  metadata?: Record<string, unknown>
}

interface OtioItem {
  OTIO_SCHEMA?: string
  name?: string
  enabled?: boolean
  source_range?: OtioTimeRange
  media_reference?: OtioMediaRef
  in_offset?: OtioRationalTime
  out_offset?: OtioRationalTime
  transition_type?: string
  metadata?: Record<string, unknown>
}

interface OtioTrack {
  OTIO_SCHEMA?: string
  name?: string
  kind?: string
  enabled?: boolean
  children?: OtioItem[]
  metadata?: Record<string, unknown>
}

interface OtioTimeline {
  OTIO_SCHEMA?: string
  name?: string
  global_start_time?: OtioRationalTime
  tracks?: {
    OTIO_SCHEMA?: string
    children?: OtioTrack[]
    markers?: OtioMarker[]
  }
  metadata?: Record<string, unknown>
}

function rationalToSec(rt: OtioRationalTime | undefined): number {
  if (!rt || typeof rt.value !== 'number' || typeof rt.rate !== 'number' || rt.rate <= 0) return 0
  return Math.max(0, rt.value / rt.rate)
}

function closestSupportedFps(raw: number | undefined): PrevisFramerate {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return DEFAULT_PREVIS_FPS
  let best: PrevisFramerate = DEFAULT_PREVIS_FPS
  let bestDiff = Number.POSITIVE_INFINITY
  for (const candidate of previsFramerates) {
    const diff = Math.abs(candidate - raw)
    if (diff < bestDiff) {
      bestDiff = diff
      best = candidate
    }
  }
  return best
}

function detectTimelineFps(doc: OtioTimeline): PrevisFramerate {
  const avps = asRecord(doc.metadata?.avps)
  if (typeof avps?.fps === 'number') return closestSupportedFps(avps.fps)
  if (typeof doc.global_start_time?.rate === 'number') {
    return closestSupportedFps(doc.global_start_time.rate)
  }
  for (const track of doc.tracks?.children ?? []) {
    for (const child of track.children ?? []) {
      const rate = child.source_range?.duration?.rate ?? child.source_range?.start_time?.rate
      if (typeof rate === 'number' && rate > 0) return closestSupportedFps(rate)
    }
  }
  return DEFAULT_PREVIS_FPS
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function cleanFileStem(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name
  return base
    .replace(/^\d+_/, '')
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
}

function matchProjectMediaHash(
  project: Project,
  ref: OtioMediaRef | undefined,
): string | undefined {
  if (!ref) return undefined
  const sha = typeof ref.metadata?.sha256 === 'string' ? ref.metadata.sha256 : undefined
  if (sha && project.media[sha]) return sha

  const targetName = ref.name ?? ref.target_url ?? ''
  if (!targetName) return undefined
  const wantStem = cleanFileStem(targetName)
  if (!wantStem) return undefined

  for (const [hash, media] of Object.entries(project.media)) {
    if (cleanFileStem(media.name) === wantStem) return hash
  }
  return undefined
}

function inferClipKind(
  trackKind: 'video' | 'audio',
  mediaHash: string | undefined,
  project: Project,
  avpsMeta: Record<string, unknown> | undefined,
): PrevisClipKind {
  if (trackKind === 'audio') return 'audio'
  const metaKind = avpsMeta?.kind
  if (metaKind === 'video' || metaKind === 'image' || metaKind === 'slate') {
    if (metaKind === 'slate' || mediaHash) return metaKind
  }
  if (!mediaHash) return 'slate'
  const mime = project.media[mediaHash]?.mime.toLowerCase() ?? ''
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('image/')) return 'image'
  return 'image'
}

export interface OtioImportResult {
  sequence: PrevisSequence
  matchedMediaCount: number
}

/**
 * Parse an OpenTimelineIO (.otio) JSON timeline (from AVPS, DaVinci Resolve, Blender VSE,
 * Premiere Pro, Nuke Studio, or Kdenlive) into a nonlinear PrevisSequence.
 */
export function parseOtioToSequence(
  rawJson: string,
  project: Project,
  ids: () => string = newId,
): OtioImportResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  } catch {
    throw new Error('Invalid JSON in .otio file.')
  }
  const doc = asRecord(parsed) as OtioTimeline | undefined
  if (!doc || typeof doc.OTIO_SCHEMA !== 'string' || !doc.OTIO_SCHEMA.startsWith('Timeline')) {
    throw new Error('File is not an OpenTimelineIO Timeline document.')
  }

  const fps = detectTimelineFps(doc)
  const avps = asRecord(doc.metadata?.avps)
  const resolution: PrevisResolution =
    typeof avps?.resolution === 'string' && (previsResolutions as readonly string[]).includes(avps.resolution)
      ? (avps.resolution as PrevisResolution)
      : DEFAULT_PREVIS_RESOLUTION
  const aspectRatio: AspectRatio =
    typeof avps?.aspectRatio === 'string' && (aspectRatios as readonly string[]).includes(avps.aspectRatio)
      ? (avps.aspectRatio as AspectRatio)
      : DEFAULT_PREVIS_ASPECT
  const startTimecodeSec = doc.global_start_time
    ? Math.round(rationalToSec(doc.global_start_time))
    : DEFAULT_PREVIS_START_TC_SEC

  const sceneByNumber = new Map(project.scenes.map((scene) => [scene.number.trim().toLowerCase(), scene.id]))

  const tracks: PrevisTrack[] = []
  const clips: PrevisClip[] = []
  let matchedMediaCount = 0

  const rawTracks = Array.isArray(doc.tracks?.children) ? doc.tracks.children : []
  let videoCount = 0
  let audioCount = 0

  for (const rawTrack of rawTracks) {
    const trackAvps = asRecord(rawTrack.metadata?.avps)
    // Skip synthetic embedded-camera-audio mirror tracks on OTIO round-trip import
    if (trackAvps?.embeddedFromVideoTrack === true) continue
    const isAudio = String(rawTrack.kind ?? '').toLowerCase() === 'audio'
    const kind: 'video' | 'audio' = isAudio ? 'audio' : 'video'
    if (kind === 'video') videoCount += 1
    else audioCount += 1

    const trackId = ids()
    const trackName =
      typeof rawTrack.name === 'string' && rawTrack.name.trim().length > 0
        ? rawTrack.name.trim()
        : `${kind === 'video' ? 'V' : 'A'}${kind === 'video' ? videoCount : audioCount}`

    tracks.push({
      id: trackId,
      name: trackName,
      kind,
      muted: rawTrack.enabled === false,
      solo: trackAvps?.solo === true,
      locked: trackAvps?.locked === true,
      volume: typeof trackAvps?.volume === 'number' ? Math.max(0, Math.min(2, trackAvps.volume)) : 1,
      opacity: typeof trackAvps?.opacity === 'number' ? Math.max(0, Math.min(1, trackAvps.opacity)) : 1,
    })

    let cursorSec = 0
    let pendingTransition: PrevisTransition | undefined

    for (const child of rawTrack.children ?? []) {
      const schema = String(child.OTIO_SCHEMA ?? '')
      if (schema.startsWith('Gap')) {
        cursorSec += rationalToSec(child.source_range?.duration)
        pendingTransition = undefined
        continue
      }
      if (schema.startsWith('Transition')) {
        const durSec = rationalToSec(child.in_offset) + rationalToSec(child.out_offset)
        const metaType = asRecord(child.metadata)?.avps_transition
        const trType = metaType === 'fade' ? 'fade' : 'dissolve'
        if (durSec > 0) {
          pendingTransition = { type: trType, durationSec: snapToFrame(durSec, fps) }
        }
        continue
      }
      if (!schema.startsWith('Clip')) continue

      const durSec = Math.max(oneFrameSec(fps), snapToFrame(rationalToSec(child.source_range?.duration), fps))
      const srcInSec = snapToFrame(rationalToSec(child.source_range?.start_time), fps)
      const clipAvps = asRecord(child.metadata?.avps)
      const mediaHash = matchProjectMediaHash(project, child.media_reference)
      if (mediaHash) matchedMediaCount += 1

      const clipKind = inferClipKind(kind, mediaHash, project, clipAvps)
      const sceneNum = typeof clipAvps?.sceneNumber === 'string' ? clipAvps.sceneNumber.trim().toLowerCase() : ''
      const sceneId = sceneNum ? sceneByNumber.get(sceneNum) : undefined
      const availDur = rationalToSec(child.media_reference?.available_range?.duration)
      const name =
        typeof child.name === 'string' && child.name.trim().length > 0
          ? child.name.trim()
          : `Clip ${clips.length + 1}`

      const clip: PrevisClip = {
        id: ids(),
        trackId,
        name,
        kind: clipKind,
        ...(mediaHash ? { mediaHash } : {}),
        ...(availDur > 0 && (clipKind === 'video' || clipKind === 'audio')
          ? { sourceDurationSec: snapToFrame(availDur, fps) }
          : {}),
        sourceInSec: srcInSec,
        startSec: snapToFrame(cursorSec, fps),
        durationSec: durSec,
        ...(sceneId ? { sceneId } : {}),
        ...(typeof clipAvps?.shotNumber === 'string' ? { shotNumber: clipAvps.shotNumber } : {}),
        ...(typeof clipAvps?.shotSize === 'string' ? { shotSize: clipAvps.shotSize } : {}),
        notes: typeof clipAvps?.notes === 'string' ? clipAvps.notes : '',
        ...(clipKind === 'slate'
          ? {
              slateText:
                typeof clipAvps?.slateText === 'string'
                  ? clipAvps.slateText
                  : typeof child.media_reference?.metadata?.slateText === 'string'
                    ? String(child.media_reference.metadata.slateText)
                    : name,
            }
          : {}),
        ...(pendingTransition ? { transitionIn: pendingTransition } : {}),
        ...(child.enabled === false ? { muted: true } : {}),
        ...(typeof clipAvps?.opacity === 'number' ? { opacity: Math.max(0, Math.min(1, clipAvps.opacity)) } : {}),
        ...(typeof clipAvps?.scale === 'number' ? { scale: Math.max(0.1, Math.min(4, clipAvps.scale)) } : {}),
        ...(typeof clipAvps?.panX === 'number' ? { panX: Math.max(-1, Math.min(1, clipAvps.panX)) } : {}),
        ...(typeof clipAvps?.panY === 'number' ? { panY: Math.max(-1, Math.min(1, clipAvps.panY)) } : {}),
        ...(clipAvps?.fit === 'contain' || clipAvps?.fit === 'cover' ? { fit: clipAvps.fit } : {}),
        ...(clipAvps?.rotation === 0 || clipAvps?.rotation === 90 || clipAvps?.rotation === 180 || clipAvps?.rotation === 270
          ? { rotation: clipAvps.rotation }
          : {}),
        ...(clipAvps?.flipH === true ? { flipH: true } : {}),
        ...(typeof clipAvps?.speed === 'number' ? { speed: Math.max(0.1, Math.min(8, clipAvps.speed)) } : {}),
        ...(clipAvps?.freezeFrame === true ? { freezeFrame: true } : {}),
        ...(typeof clipAvps?.hasAudio === 'boolean' ? { hasAudio: clipAvps.hasAudio } : {}),
        ...(typeof clipAvps?.camera === 'string' ? { camera: clipAvps.camera } : {}),
        ...(typeof clipAvps?.lens === 'string' ? { lens: clipAvps.lens } : {}),
        ...(typeof clipAvps?.take === 'string' ? { take: clipAvps.take } : {}),
        ...(typeof clipAvps?.sourceFps === 'number' ? { sourceFps: clipAvps.sourceFps } : {}),
        ...(typeof clipAvps?.volume === 'number' ? { volume: Math.max(0, Math.min(2, clipAvps.volume)) } : {}),
      }

      clips.push(clip)
      cursorSec += durSec
      pendingTransition = undefined
    }
  }

  if (tracks.length === 0) {
    tracks.push({
      id: ids(),
      name: 'V1',
      kind: 'video',
      muted: false,
      solo: false,
      locked: false,
      volume: 1,
      opacity: 1,
    })
  }

  const markers: PrevisMarker[] = []
  for (const rawMarker of doc.tracks?.markers ?? []) {
    const label =
      typeof rawMarker.name === 'string' && rawMarker.name.trim().length > 0
        ? rawMarker.name.trim()
        : 'Marker'
    markers.push({
      id: ids(),
      timeSec: snapToFrame(rationalToSec(rawMarker.marked_range?.start_time), fps),
      label,
      notes: typeof rawMarker.comment === 'string' ? rawMarker.comment : '',
    })
  }

  const sequence: PrevisSequence = {
    id: ids(),
    name:
      typeof doc.name === 'string' && doc.name.trim().length > 0
        ? doc.name.trim()
        : 'Imported OTIO Sequence',
    fps,
    resolution,
    aspectRatio,
    startTimecodeSec,
    tracks,
    clips,
    markers: markers.sort((a, b) => a.timeSec - b.timeSec),
    ...(typeof avps?.notes === 'string' && avps.notes.trim().length > 0 ? { notes: avps.notes } : {}),
  }

  return { sequence, matchedMediaCount }
}

export interface OtioTimingSyncResult {
  commands: AtomicCommand[]
  updatedClips: number
  updatedPipelineShots: number
}

/**
 * Sync re-timed clip start/duration values from an incoming .otio file back onto an existing
 * PrevisSequence, and propagate updated frame counts to any matching Animation Pipeline shots.
 */
export function buildOtioTimingSyncCommands(
  rawJson: string,
  project: Project,
  targetSequence: PrevisSequence,
): OtioTimingSyncResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  } catch {
    throw new Error('Invalid JSON in .otio file.')
  }
  const doc = asRecord(parsed) as OtioTimeline | undefined
  if (!doc || typeof doc.OTIO_SCHEMA !== 'string' || !doc.OTIO_SCHEMA.startsWith('Timeline')) {
    throw new Error('File is not an OpenTimelineIO Timeline document.')
  }

  const fps = targetSequence.fps
  interface IncomingTiming {
    clipId?: string
    shotNumber?: string
    name: string
    startSec: number
    durationSec: number
    sourceInSec: number
  }
  const incoming: IncomingTiming[] = []

  for (const rawTrack of doc.tracks?.children ?? []) {
    let cursorSec = 0
    for (const child of rawTrack.children ?? []) {
      const schema = String(child.OTIO_SCHEMA ?? '')
      if (schema.startsWith('Gap')) {
        cursorSec += rationalToSec(child.source_range?.duration)
        continue
      }
      if (!schema.startsWith('Clip')) continue
      const durSec = Math.max(oneFrameSec(fps), snapToFrame(rationalToSec(child.source_range?.duration), fps))
      const srcInSec = snapToFrame(rationalToSec(child.source_range?.start_time), fps)
      const clipAvps = asRecord(child.metadata?.avps)
      incoming.push({
        ...(typeof clipAvps?.clipId === 'string' ? { clipId: clipAvps.clipId } : {}),
        ...(typeof clipAvps?.shotNumber === 'string' ? { shotNumber: clipAvps.shotNumber } : {}),
        name: typeof child.name === 'string' ? child.name.trim() : '',
        startSec: snapToFrame(cursorSec, fps),
        durationSec: durSec,
        sourceInSec: srcInSec,
      })
      cursorSec += durSec
    }
  }

  const usedIncoming = new Set<number>()
  let updatedClips = 0
  const nextClips = targetSequence.clips.map((clip) => {
    let matchIndex = incoming.findIndex(
      (item, idx) => !usedIncoming.has(idx) && item.clipId && item.clipId === clip.id,
    )
    if (matchIndex < 0 && clip.shotNumber) {
      matchIndex = incoming.findIndex(
        (item, idx) =>
          !usedIncoming.has(idx) &&
          item.shotNumber &&
          item.shotNumber.toLowerCase() === clip.shotNumber!.toLowerCase(),
      )
    }
    if (matchIndex < 0) {
      matchIndex = incoming.findIndex(
        (item, idx) => !usedIncoming.has(idx) && item.name.toLowerCase() === clip.name.trim().toLowerCase(),
      )
    }
    if (matchIndex < 0) return clip
    usedIncoming.add(matchIndex)
    const match = incoming[matchIndex]!
    const changed =
      Math.abs(match.startSec - clip.startSec) > 1e-4 ||
      Math.abs(match.durationSec - clip.durationSec) > 1e-4 ||
      Math.abs(match.sourceInSec - clip.sourceInSec) > 1e-4
    if (!changed) return clip
    updatedClips += 1
    return {
      ...clip,
      startSec: match.startSec,
      durationSec: match.durationSec,
      sourceInSec: match.sourceInSec,
    }
  })

  const commands: AtomicCommand[] = []
  if (updatedClips > 0) {
    commands.push({
      type: 'update-previs-sequence',
      sequenceId: targetSequence.id,
      patch: { clips: nextClips },
    })
  }

  let updatedPipelineShots = 0
  if (project.pipeline && project.pipeline.shots.length > 0) {
    const pipeFps = project.pipeline.fps
    for (const shot of project.pipeline.shots) {
      const matchedClip = nextClips.find(
        (clip) =>
          (shot.storyboardFrameId && clip.storyboardFrameId === shot.storyboardFrameId) ||
          (clip.shotNumber &&
            shot.code.toLowerCase().endsWith(clip.shotNumber.trim().toLowerCase())),
      )
      if (!matchedClip) continue
      const nextFrames = Math.max(1, secToFrames(matchedClip.durationSec, pipeFps))
      if (nextFrames !== shot.frames) {
        commands.push({
          type: 'update-pipeline-shot',
          shotId: shot.id,
          patch: { frames: nextFrames },
        })
        updatedPipelineShots += 1
      }
    }
  }

  return { commands, updatedClips, updatedPipelineShots }
}

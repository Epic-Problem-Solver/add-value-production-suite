import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  aspectRatios,
  formatFeetFrames,
  newId,
  previsClipFits,
  previsFramerates,
  previsResolutions,
  previsTransitionTypes,
  shotSizes,
  type AspectRatio,
  type AtomicCommand,
  type Command,
  type PrevisClip,
  type PrevisClipFit,
  type PrevisClipKind,
  type PrevisClipRotation,
  type PrevisFramerate,
  type PrevisResolution,
  type PrevisSequence,
  type PrevisTrack,
  type PrevisTransitionType,
  type Project,
} from '../model'
import { getMedia } from '../store/db'
import {
  computeBufferNormalizeGain,
  extractWaveformPeaks,
  probeMediaFileInfo,
  probeStoredMediaInfo,
} from '../visual/previs-audio'
import {
  exportFcpxml,
  exportMarkersSpottingCsv,
  exportOtio,
  exportPremiereXml,
  exportPrevisEdl,
  saveFcpxmlFile,
  saveMarkersSpottingCsv,
  saveNleBundleZip,
  saveOtioFile,
  savePremiereXmlFile,
  savePrevisEdlFile,
} from '../visual/previs-nle-export'
import { buildOtioTimingSyncCommands, parseOtioToSequence } from '../visual/previs-otio-import'
import {
  DEFAULT_STILL_DURATION_SEC,
  activeVideoClipsAt,
  addMarkerToSequence,
  addTrackToSequence,
  clipCompatibleWithTrack,
  clipKindFromMime,
  clipPlaybackSpeed,
  closeTrackGaps,
  collectSnapTargets,
  computeSceneRuntimeSummary,
  createDefaultPrevisSequence,
  createFreezeFrameAtPlayhead,
  deleteClip,
  deleteClipsBatch,
  deleteRange,
  detachAudioFromClip,
  duplicateClip,
  formatSmpteTimecode,
  importStoryboardToSequence,
  insertClipAtTime,
  isTrackActive,
  isTrackSyncLocked,
  joinThroughEdit,
  moveClip,
  moveClipsBatch,
  nextCutPoint,
  oneFrameSec,
  razorAtPlayhead,
  removeTrackFromSequence,
  replaceClipMedia,
  rippleTrimClipEnd,
  secToFrames,
  sequenceDurationSec,
  sliceSequenceToRange,
  slipClip,
  snapToFrame,
  switchClipVersion,
  trackEndSec,
  tracksOfKind,
  trimClipEnd,
  trimClipStart,
} from '../visual/previs-timeline'
import {
  detectVideoExportCapabilities,
  drawCompositeFrame,
  readCanvasFonts,
  renderScreeningVideo,
  resolveVideoMime,
  saveScreeningVideoFile,
  type MonitorGuideMode,
  type ScreeningVideoFormat,
} from '../visual/previs-video-export'
import { copy, fill } from './copy'
import { InlineInput, InlineTextarea, SegmentedControl } from './controls'
import { MediaPlayer, MediaPoster, MediaThumb } from './media'
import { storeMediaFile } from './media-store'
import { setExporting as markExporting } from './update'

function SwitchControl({
  checked,
  label,
  disabled,
  onChange,
}: {
  checked: boolean
  label: string
  disabled?: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <label className="ui-switch" data-checked={checked ? 'true' : 'false'}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        style={{ inset: 0, width: '100%', height: '100%', cursor: disabled ? 'default' : 'pointer' }}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="ui-switch-track" aria-hidden="true" style={{ pointerEvents: 'none' }}>
        <span className="ui-switch-thumb" />
      </span>
      <span className="ui-switch-label" style={{ pointerEvents: 'none' }}>
        {label}
      </span>
    </label>
  )
}

function transitionLabel(type: PrevisTransitionType): string {
  switch (type) {
    case 'cut':
      return 'Cut'
    case 'dissolve':
      return 'Dissolve'
    case 'fade':
      return 'Fade'
  }
}

function resolutionShortLabel(res: PrevisResolution): string {
  switch (res) {
    case '1280x720':
      return '720p'
    case '1920x1080':
      return '1080p'
    case '3840x2160':
      return '4K'
  }
}

function guideLabel(mode: MonitorGuideMode): string {
  switch (mode) {
    case 'none':
      return 'Off'
    case 'thirds':
      return 'Thirds'
    case 'crosshair':
      return 'Center'
    case 'safe':
      return 'Safe'
    case 'scope239':
      return '2.39:1'
  }
}

type InspectorTab = 'clip' | 'sequence' | 'markers' | 'export'
type ExportRangeScope = 'full' | 'inout'

interface DragState {
  clipId: string
  batchIds: string[]
  mode: 'move' | 'trim-start' | 'trim-end' | 'slip'
  ripple: boolean
  originClientX: number
  laneWidth: number
  spanSec: number
  initialStartSec: number
  initialDurationSec: number
  initialSourceInSec: number
  initialTrackId: string
  moved: boolean
  preview: PrevisSequence
}

interface BinDragPayload {
  name: string
  kind: PrevisClipKind
  mediaHash?: string
  sceneId?: string
  shotNumber?: string
  shotSize?: string
  notes?: string
  slateText?: string
  durationSec?: number
  sourceInSec?: number
  storyboardFrameId?: string
  ideaId?: string
}

const BIN_DRAG_MIME = 'application/x-avps-previs-bin'
const MONITOR_GUIDES: readonly MonitorGuideMode[] = ['none', 'thirds', 'crosshair', 'safe', 'scope239']
const SPEED_PRESETS = [0.25, 0.5, 1, 1.5, 2] as const

export function PrevisEditor({
  project,
  onCommand,
}: {
  project: Project | undefined
  onCommand: (command: Command) => void
}) {
  const newSeqInputId = useId()
  const markerLabelId = useId()
  const markerNotesId = useId()
  const [activeSeqId, setActiveSeqId] = useState('')
  const [newSeqName, setNewSeqName] = useState('')
  const [importBoardId, setImportBoardId] = useState('')
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null)
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>([])
  const [selectedBinId, setSelectedBinId] = useState<string | null>(null)
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('clip')
  const [status, setStatus] = useState('')

  // Playback & timeline UI state
  const [playing, setPlaying] = useState(false)
  const [playRate, setPlayRate] = useState(1)
  const [playheadSec, setPlayheadSec] = useState(0)
  const [loop, setLoop] = useState(false)
  const [snapEnabled, setSnapEnabled] = useState(true)
  const [showBurnIn, setShowBurnIn] = useState(true)
  const [guideOverlay, setGuideOverlay] = useState<MonitorGuideMode>('none')
  const [slipMode, setSlipMode] = useState(false)
  const [rippleTrim, setRippleTrim] = useState(false)
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [mediaRevision, setMediaRevision] = useState(0)
  const [waveformsByHash, setWaveformsByHash] = useState<Record<string, number[]>>({})
  const [audioPeakLevel, setAudioPeakLevel] = useState(0)
  const [dragState, setDragState] = useState<DragState | null>(null)

  // Source bin preview Mark In / Out state
  const binPlayerRef = useRef<HTMLMediaElement | null>(null)
  const [binCurrentSec, setBinCurrentSec] = useState(0)
  const [binDurationSec, setBinDurationSec] = useState(0)
  const [binInSec, setBinInSec] = useState<number | null>(null)
  const [binOutSec, setBinOutSec] = useState<number | null>(null)

  // Quick pre-vis capture state (keeps field capture parity)
  const [captureTitle, setCaptureTitle] = useState('')
  const [captureSceneId, setCaptureSceneId] = useState('')
  const [captureMediaHash, setCaptureMediaHash] = useState<string | null>(null)
  const [captureMediaCmd, setCaptureMediaCmd] = useState<AtomicCommand | null>(null)

  // Marker form state
  const [markerLabel, setMarkerLabel] = useState('')
  const [markerNotes, setMarkerNotes] = useState('')

  // Export options
  const [exportRangeScope, setExportRangeScope] = useState<ExportRangeScope>('full')
  const [videoFormat, setVideoFormat] = useState<ScreeningVideoFormat>('auto')
  const [videoResolution, setVideoResolution] = useState<PrevisResolution>('1280x720')
  const [videoIncludeSlate, setVideoIncludeSlate] = useState(true)
  const [videoIncludeBurnIn, setVideoIncludeBurnIn] = useState(true)
  const [videoIncludeAudio, setVideoIncludeAudio] = useState(true)
  const [exportingVideo, setExportingVideo] = useState(false)
  const [exportProgress, setExportProgress] = useState(0)
  const [exportingNle, setExportingNle] = useState(false)

  // Media / playback refs (per-clip video instances prevent simultaneous same-file collisions)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const audioAnalyserRef = useRef<AnalyserNode | null>(null)
  const decodedAudioRef = useRef<Map<string, AudioBuffer>>(new Map())
  const activeAudioNodesRef = useRef<AudioBufferSourceNode[]>([])
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map())
  const videoUrlByHashRef = useRef<Map<string, string>>(new Map())
  const videoByClipIdRef = useRef<Map<string, { hash: string; video: HTMLVideoElement }>>(new Map())
  const rafRef = useRef<number | null>(null)
  const playOriginRef = useRef<{ wallMs: number; timelineSec: number; rate: number; stopAtSec: number | null }>({
    wallMs: 0,
    timelineSec: 0,
    rate: 1,
    stopAtSec: null,
  })
  const renderAbortRef = useRef<AbortController | null>(null)

  const sequences = useMemo(() => project?.previsSequences ?? [], [project?.previsSequences])
  const storedActiveSeq = useMemo(
    () => sequences.find((seq) => seq.id === activeSeqId) ?? sequences[0],
    [activeSeqId, sequences],
  )
  const activeSeq = dragState ? dragState.preview : storedActiveSeq

  const scenes = useMemo(() => (project?.scenes ?? []).filter((scene) => !scene.omitted), [project?.scenes])
  const sceneById = useMemo(
    () => new Map((project?.scenes ?? []).map((scene) => [scene.id, scene])),
    [project?.scenes],
  )
  const sceneLabels = useMemo(
    () => new Map((project?.scenes ?? []).map((scene) => [scene.id, `Sc ${scene.number}`])),
    [project?.scenes],
  )
  const capturedPrevis = useMemo(
    () => (project?.ideas ?? []).filter((idea) => idea.kind === 'previs'),
    [project?.ideas],
  )
  const selectedBinIdea = useMemo(
    () => capturedPrevis.find((idea) => idea.id === selectedBinId) ?? null,
    [capturedPrevis, selectedBinId],
  )
  const storyboards = useMemo(() => project?.storyboards ?? [], [project?.storyboards])
  const moodBoards = useMemo(() => project?.moodBoards ?? [], [project?.moodBoards])
  const videoCaps = useMemo(() => detectVideoExportCapabilities(), [])

  const totalSec = useMemo(() => (activeSeq ? sequenceDurationSec(activeSeq) : 0), [activeSeq])
  const timelineSpanSec = useMemo(() => Math.max(15, Math.ceil(totalSec + 5)), [totalSec])
  const clampedPlayhead = Math.max(0, Math.min(Math.max(totalSec, 0), playheadSec))

  const selectedClip = useMemo(
    () => (activeSeq && selectedClipId ? activeSeq.clips.find((clip) => clip.id === selectedClipId) ?? null : null),
    [activeSeq, selectedClipId],
  )

  const validMultiSelection = useMemo(() => {
    if (!activeSeq) return []
    const existing = new Set(activeSeq.clips.map((c) => c.id))
    const filtered = selectedClipIds.filter((id) => existing.has(id))
    if (filtered.length > 0) return filtered
    return selectedClipId && existing.has(selectedClipId) ? [selectedClipId] : []
  }, [activeSeq, selectedClipId, selectedClipIds])

  const activeInOut = useMemo(() => {
    if (!activeSeq || typeof activeSeq.inSec !== 'number' || typeof activeSeq.outSec !== 'number') return null
    if (activeSeq.outSec <= activeSeq.inSec) return null
    return { inSec: activeSeq.inSec, outSec: activeSeq.outSec }
  }, [activeSeq])

  const sceneSummary = useMemo(
    () => (activeSeq && project ? computeSceneRuntimeSummary(activeSeq, project) : []),
    [activeSeq, project],
  )

  const commitSequence = useCallback(
    (next: PrevisSequence) => {
      onCommand({
        type: 'update-previs-sequence',
        sequenceId: next.id,
        patch: {
          name: next.name,
          fps: next.fps,
          resolution: next.resolution,
          aspectRatio: next.aspectRatio,
          startTimecodeSec: next.startTimecodeSec,
          inSec: typeof next.inSec === 'number' ? next.inSec : null,
          outSec: typeof next.outSec === 'number' ? next.outSec : null,
          tracks: next.tracks,
          clips: next.clips,
          markers: next.markers,
          notes: next.notes ?? null,
        },
      })
    },
    [onCommand],
  )

  const selectSingleClip = useCallback((clipId: string | null) => {
    setSelectedClipId(clipId)
    setSelectedClipIds(clipId ? [clipId] : [])
  }, [])

  const stopAudio = useCallback(() => {
    for (const node of activeAudioNodesRef.current) {
      try {
        node.stop()
      } catch {
        // Already ended.
      }
      node.disconnect()
    }
    activeAudioNodesRef.current = []
    setAudioPeakLevel(0)
  }, [])

  const pauseAllVideos = useCallback(() => {
    for (const entry of videoByClipIdRef.current.values()) {
      if (!entry.video.paused) entry.video.pause()
    }
  }, [])

  const stopPlayback = useCallback(() => {
    setPlaying(false)
    setPlayRate(1)
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    stopAudio()
    pauseAllVideos()
  }, [pauseAllVideos, stopAudio])

  const ensureAudioContext = useCallback(async (): Promise<AudioContext | null> => {
    if (typeof window === 'undefined') return null
    const Ctor = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    if (!audioCtxRef.current) {
      audioCtxRef.current = new Ctor()
      const analyser = audioCtxRef.current.createAnalyser()
      analyser.fftSize = 256
      analyser.connect(audioCtxRef.current.destination)
      audioAnalyserRef.current = analyser
    }
    if (audioCtxRef.current.state === 'suspended') {
      await audioCtxRef.current.resume().catch(() => undefined)
    }
    return audioCtxRef.current
  }, [])

  const getDecodedAudio = useCallback(
    async (hash: string): Promise<AudioBuffer | null> => {
      const existing = decodedAudioRef.current.get(hash)
      if (existing) return existing
      const ctx = await ensureAudioContext()
      if (!ctx) return null
      const stored = await getMedia(hash)
      if (!stored) return null
      // Guard against decoding huge video blobs on the main thread
      if (stored.data.byteLength > 128 * 1024 * 1024) return null
      try {
        const buffer = await ctx.decodeAudioData(stored.data.slice(0))
        decodedAudioRef.current.set(hash, buffer)
        const peaks = extractWaveformPeaks(buffer, 32)
        setWaveformsByHash((prev) => (prev[hash] ? prev : { ...prev, [hash]: peaks }))
        return buffer
      } catch {
        return null
      }
    },
    [ensureAudioContext],
  )

  const startAudioFrom = useCallback(
    async (seq: PrevisSequence, offsetSec: number, rate = 1) => {
      stopAudio()
      if (rate <= 0) return
      const trackById = new Map(seq.tracks.map((track) => [track.id, track]))
      const playableClips = seq.clips.filter((clip) => {
        if (clip.muted || clip.freezeFrame || clip.hasAudio === false || !clip.mediaHash) return false
        if (clip.kind !== 'audio' && clip.kind !== 'video') return false
        const track = trackById.get(clip.trackId)
        if (!track || !isTrackActive(seq, track)) return false
        return offsetSec < clip.startSec + clip.durationSec
      })
      if (playableClips.length === 0) return

      const ctx = await ensureAudioContext()
      if (!ctx) return
      const destination = audioAnalyserRef.current ?? ctx.destination

      const now = ctx.currentTime
      for (const clip of playableClips) {
        const buffer = await getDecodedAudio(clip.mediaHash!)
        if (!buffer) continue
        const track = trackById.get(clip.trackId)!
        const gainVal = Math.max(0, Math.min(2, (clip.volume ?? 1) * track.volume))
        const clipSpeed = clipPlaybackSpeed(clip)
        const effRate = Math.max(0.1, Math.min(8, clipSpeed * rate))
        const source = ctx.createBufferSource()
        source.buffer = buffer
        source.playbackRate.value = effRate
        const gainNode = ctx.createGain()
        gainNode.gain.value = gainVal
        source.connect(gainNode)
        gainNode.connect(destination)

        if (offsetSec >= clip.startSec) {
          const elapsedInClip = offsetSec - clip.startSec
          const mediaOffset = clip.sourceInSec + elapsedInClip * clipSpeed
          const remainingTimeline = (clip.durationSec - elapsedInClip) / rate
          const remainingSource = Math.max(0, buffer.duration - mediaOffset)
          const playDur = Math.min(remainingTimeline * effRate, remainingSource)
          if (playDur > 0.02) {
            source.start(now, mediaOffset, playDur)
            activeAudioNodesRef.current.push(source)
          }
        } else {
          const delay = (clip.startSec - offsetSec) / rate
          const mediaOffset = clip.sourceInSec
          const remainingSource = Math.max(0, buffer.duration - mediaOffset)
          const playDur = Math.min(clip.durationSec * clipSpeed, remainingSource)
          if (playDur > 0.02) {
            source.start(now + delay, mediaOffset, playDur)
            activeAudioNodesRef.current.push(source)
          }
        }
      }
    },
    [ensureAudioContext, getDecodedAudio, stopAudio],
  )

  // Clean up audio context, per-clip videos, object URLs, and abort controllers on unmount
  useEffect(() => {
    const videosByClip = videoByClipIdRef.current
    const urlsByHash = videoUrlByHashRef.current
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
      renderAbortRef.current?.abort()
      stopAudio()
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => undefined)
        audioCtxRef.current = null
        audioAnalyserRef.current = null
      }
      for (const entry of videosByClip.values()) {
        entry.video.pause()
        entry.video.removeAttribute('src')
        entry.video.load()
      }
      videosByClip.clear()
      for (const url of urlsByHash.values()) {
        URL.revokeObjectURL(url)
      }
      urlsByHash.clear()
    }
  }, [stopAudio])

  // Preload image elements, per-clip video elements, and audio waveforms referenced by active sequence
  useEffect(() => {
    if (!activeSeq) return
    let cancelled = false

    const activeVideoClipIds = new Set<string>()
    const neededImageHashes = new Set<string>()
    const neededAudioHashes = new Set<string>()

    for (const clip of activeSeq.clips) {
      if (!clip.mediaHash) continue
      if (clip.kind === 'image') {
        neededImageHashes.add(clip.mediaHash)
      } else if (clip.kind === 'video') {
        activeVideoClipIds.add(clip.id)
      } else if (clip.kind === 'audio') {
        neededAudioHashes.add(clip.mediaHash)
      }
    }

    // Prune stale per-clip video elements
    for (const [cid, entry] of videoByClipIdRef.current.entries()) {
      if (!activeVideoClipIds.has(cid)) {
        entry.video.pause()
        videoByClipIdRef.current.delete(cid)
      }
    }

    // Load missing images
    for (const hash of neededImageHashes) {
      if (imageCacheRef.current.has(hash)) continue
      void getMedia(hash).then((stored) => {
        if (cancelled || !stored) return
        const url = URL.createObjectURL(new Blob([stored.data], { type: stored.mime }))
        const img = new Image()
        img.onload = () => {
          URL.revokeObjectURL(url)
          if (cancelled) return
          imageCacheRef.current.set(hash, img)
          setMediaRevision((rev) => rev + 1)
        }
        img.onerror = () => URL.revokeObjectURL(url)
        img.src = url
      })
    }

    // Load per-clip video elements sharing blob URL per mediaHash (no collision on simultaneous layers!)
    for (const clip of activeSeq.clips) {
      if (clip.kind !== 'video' || !clip.mediaHash) continue
      const existing = videoByClipIdRef.current.get(clip.id)
      if (existing && existing.hash === clip.mediaHash) continue
      const hash = clip.mediaHash
      const clipId = clip.id
      const attachWithUrl = (url: string) => {
        if (cancelled) return
        const video = document.createElement('video')
        video.muted = true
        video.playsInline = true
        video.preload = 'auto'
        video.onloadeddata = () => {
          if (cancelled) return
          videoByClipIdRef.current.set(clipId, { hash, video })
          setMediaRevision((rev) => rev + 1)
        }
        video.src = url
        video.load()
      }
      const cachedUrl = videoUrlByHashRef.current.get(hash)
      if (cachedUrl) {
        attachWithUrl(cachedUrl)
      } else {
        void getMedia(hash).then((stored) => {
          if (cancelled || !stored) return
          let url = videoUrlByHashRef.current.get(hash)
          if (!url) {
            url = URL.createObjectURL(new Blob([stored.data], { type: stored.mime }))
            videoUrlByHashRef.current.set(hash, url)
          }
          attachWithUrl(url)
        })
      }
    }

    // Pre-extract lightweight waveforms for audio clips
    for (const hash of neededAudioHashes) {
      if (!decodedAudioRef.current.has(hash)) {
        void getDecodedAudio(hash)
      }
    }

    return () => {
      cancelled = true
    }
  }, [activeSeq, getDecodedAudio])

  // Real-time playback tick + live peak audio level sampling
  useEffect(() => {
    if (!playing || !activeSeq) return
    const sampleBuf = new Uint8Array(128)
    const tick = () => {
      if (totalSec <= 0) {
        stopPlayback()
        return
      }
      const { wallMs, timelineSec, rate, stopAtSec } = playOriginRef.current
      const elapsed = ((performance.now() - wallMs) / 1000) * rate
      const next = timelineSec + elapsed
      const limitEnd = stopAtSec ?? totalSec
      const loopStart = stopAtSec !== null && activeInOut ? activeInOut.inSec : 0

      if (audioAnalyserRef.current) {
        audioAnalyserRef.current.getByteTimeDomainData(sampleBuf)
        let peak = 0
        for (let i = 0; i < sampleBuf.length; i += 1) {
          const amp = Math.abs(sampleBuf[i]! - 128) / 128
          if (amp > peak) peak = amp
        }
        setAudioPeakLevel(Math.min(1, peak * 1.4))
      }

      if (next >= limitEnd && rate > 0) {
        if (loop) {
          playOriginRef.current = { wallMs: performance.now(), timelineSec: loopStart, rate, stopAtSec }
          setPlayheadSec(loopStart)
          void startAudioFrom(activeSeq, loopStart, rate)
        } else {
          setPlayheadSec(limitEnd)
          stopPlayback()
          return
        }
      } else if (next < 0 && rate < 0) {
        setPlayheadSec(0)
        stopPlayback()
        return
      } else {
        setPlayheadSec(next)
      }
      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
    }
  }, [activeInOut, activeSeq, loop, playing, startAudioFrom, stopPlayback, totalSec])

  // Composite Program Monitor canvas whenever playhead, sequence, guides, or loaded media updates
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !activeSeq || !project) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const videosByClipId = new Map<string, HTMLVideoElement>()
    const videosByHash = new Map<string, HTMLVideoElement>()
    for (const [cid, entry] of videoByClipIdRef.current.entries()) {
      videosByClipId.set(cid, entry.video)
      if (!videosByHash.has(entry.hash)) videosByHash.set(entry.hash, entry.video)
    }

    const layers = activeVideoClipsAt(activeSeq, clampedPlayhead)
    const activeClipIds = new Set<string>()
    for (const layer of layers) {
      if (layer.clip.kind === 'video' && layer.clip.mediaHash) {
        activeClipIds.add(layer.clip.id)
        const vid = videosByClipId.get(layer.clip.id) ?? videosByHash.get(layer.clip.mediaHash)
        if (vid && vid.readyState >= 1) {
          const speed = clipPlaybackSpeed(layer.clip)
          const drift = Math.abs(vid.currentTime - layer.sourceSec)
          if (playing && playRate > 0 && !layer.clip.freezeFrame && speed > 0) {
            const targetRate = Math.max(0.1, Math.min(8, speed * playRate))
            if (Math.abs(vid.playbackRate - targetRate) > 0.02) {
              try {
                vid.playbackRate = targetRate
              } catch {
                // Ignore browser rate limits
              }
            }
            if (drift > 0.3) {
              try {
                vid.currentTime = Math.max(0, Math.min(vid.duration || layer.sourceSec, layer.sourceSec))
              } catch {
                // Ignore seek error
              }
            }
            if (vid.paused) void vid.play().catch(() => undefined)
          } else {
            if (!vid.paused) vid.pause()
            if (drift > 0.04) {
              try {
                vid.currentTime = Math.max(0, Math.min(vid.duration || layer.sourceSec, layer.sourceSec))
              } catch {
                // Ignore seek error
              }
            }
          }
        }
      }
    }
    for (const [cid, vid] of videosByClipId.entries()) {
      if (!activeClipIds.has(cid) && !vid.paused) {
        vid.pause()
      }
    }

    const { uiFont, scriptFont } = readCanvasFonts()
    drawCompositeFrame({
      ctx,
      width: canvas.width,
      height: canvas.height,
      projectTitle: project.title,
      sequence: activeSeq,
      sceneLabels,
      timeSec: clampedPlayhead,
      imagesByHash: imageCacheRef.current,
      videosByHash,
      videosByClipId,
      showBurnIn,
      guideOverlay,
      uiFont,
      scriptFont,
    })
  }, [activeSeq, clampedPlayhead, guideOverlay, mediaRevision, playRate, playing, project, sceneLabels, showBurnIn])

  const seekTo = useCallback(
    (nextSec: number) => {
      if (!activeSeq) return
      const target = snapToFrame(Math.max(0, Math.min(Math.max(totalSec, timelineSpanSec), nextSec)), activeSeq.fps)
      setPlayheadSec(target)
      if (playing) {
        playOriginRef.current = {
          wallMs: performance.now(),
          timelineSec: target,
          rate: playOriginRef.current.rate,
          stopAtSec: playOriginRef.current.stopAtSec,
        }
        void startAudioFrom(activeSeq, target, playOriginRef.current.rate)
      }
    },
    [activeSeq, playing, startAudioFrom, timelineSpanSec, totalSec],
  )

  const togglePlay = useCallback(
    (requestedRate = 1, shuttleStep = false, rangeOverride?: { inSec: number; outSec: number } | null) => {
      if (!activeSeq) return
      if (totalSec <= 0) return

      if (!shuttleStep && !rangeOverride && playing && playOriginRef.current.rate === requestedRate) {
        stopPlayback()
        return
      }

      let nextRate = requestedRate
      if (shuttleStep && playing) {
        const cur = playOriginRef.current.rate
        if (requestedRate > 0 && cur > 0) {
          nextRate = cur >= 4 ? 1 : cur * 2
        } else if (requestedRate < 0 && cur < 0) {
          nextRate = cur <= -4 ? -1 : cur * 2
        }
      }

      const startAt = rangeOverride
        ? rangeOverride.inSec
        : clampedPlayhead >= totalSec && nextRate > 0
          ? 0
          : clampedPlayhead
      const stopAtSec = rangeOverride ? rangeOverride.outSec : null

      setPlayheadSec(startAt)
      setPlayRate(nextRate)
      playOriginRef.current = { wallMs: performance.now(), timelineSec: startAt, rate: nextRate, stopAtSec }
      setPlaying(true)
      if (nextRate > 0) {
        void startAudioFrom(activeSeq, startAt, nextRate)
      } else {
        stopAudio()
      }
    },
    [activeSeq, clampedPlayhead, playing, startAudioFrom, stopAudio, stopPlayback, totalSec],
  )

  const handleRazorSplit = useCallback(() => {
    if (!activeSeq) return
    const result = razorAtPlayhead(activeSeq, clampedPlayhead, selectedClipId)
    if (result.splitCount === 0) {
      setStatus(copy.previsSplitNone)
      return
    }
    commitSequence(result.sequence)
    if (result.lastRightId) selectSingleClip(result.lastRightId)
    setStatus(fill(copy.previsSplitDone, { count: String(result.splitCount) }))
  }, [activeSeq, clampedPlayhead, commitSequence, selectSingleClip, selectedClipId])

  const handleQuickMarker = useCallback(() => {
    if (!activeSeq) return
    const label = markerLabel.trim() || `Marker ${activeSeq.markers.length + 1}`
    commitSequence(addMarkerToSequence(activeSeq, clampedPlayhead, label, markerNotes.trim()))
    setMarkerLabel('')
    setMarkerNotes('')
    setStatus(`Marker "${label}" placed at ${formatSmpteTimecode(clampedPlayhead, activeSeq.fps, activeSeq.startTimecodeSec)}.`)
  }, [activeSeq, clampedPlayhead, commitSequence, markerLabel, markerNotes])

  const handleMarkTimelineIn = useCallback(() => {
    if (!activeSeq) return
    const nextIn = snapToFrame(clampedPlayhead, activeSeq.fps)
    const nextOut =
      typeof activeSeq.outSec === 'number' && activeSeq.outSec > nextIn ? activeSeq.outSec : Math.max(nextIn + oneFrameSec(activeSeq.fps), totalSec)
    commitSequence({ ...activeSeq, inSec: nextIn, outSec: snapToFrame(nextOut, activeSeq.fps) })
    setStatus(`Marked In at ${formatSmpteTimecode(nextIn, activeSeq.fps, activeSeq.startTimecodeSec)}.`)
  }, [activeSeq, clampedPlayhead, commitSequence, totalSec])

  const handleMarkTimelineOut = useCallback(() => {
    if (!activeSeq) return
    const nextOut = snapToFrame(clampedPlayhead, activeSeq.fps)
    const nextIn = typeof activeSeq.inSec === 'number' && activeSeq.inSec < nextOut ? activeSeq.inSec : 0
    commitSequence({ ...activeSeq, inSec: snapToFrame(nextIn, activeSeq.fps), outSec: nextOut })
    setStatus(`Marked Out at ${formatSmpteTimecode(nextOut, activeSeq.fps, activeSeq.startTimecodeSec)}.`)
  }, [activeSeq, clampedPlayhead, commitSequence])

  const handleClearTimelineInOut = useCallback(() => {
    if (!activeSeq) return
    const cleared = { ...activeSeq }
    delete cleared.inSec
    delete cleared.outSec
    commitSequence(cleared)
    setExportRangeScope('full')
    setStatus('Cleared timeline In/Out range.')
  }, [activeSeq, commitSequence])

  const handleJoinThroughEdit = useCallback(() => {
    if (!activeSeq || !selectedClipId) return
    const res = joinThroughEdit(activeSeq, selectedClipId)
    if (!res.joinedClipId) {
      setStatus(copy.previsJoinNoneStatus)
      return
    }
    commitSequence(res.sequence)
    selectSingleClip(res.joinedClipId)
    setStatus(copy.previsJoinedStatus)
  }, [activeSeq, commitSequence, selectSingleClip, selectedClipId])

  const handleFreezeFrame = useCallback(() => {
    if (!activeSeq) return
    const targetId =
      selectedClipId ??
      activeVideoClipsAt(activeSeq, clampedPlayhead).slice(-1)[0]?.clip.id ??
      null
    if (!targetId) return
    const res = createFreezeFrameAtPlayhead(activeSeq, targetId, clampedPlayhead, 2, { respectSyncLock: true })
    if (!res.holdClipId) {
      setStatus('Move the playhead onto a video or image clip to insert a freeze frame.')
      return
    }
    commitSequence(res.sequence)
    selectSingleClip(res.holdClipId)
    setStatus(copy.previsFreezeInsertedStatus)
  }, [activeSeq, clampedPlayhead, commitSequence, selectSingleClip, selectedClipId])

  const handleDetachAudio = useCallback(() => {
    if (!activeSeq || !selectedClip) return
    const res = detachAudioFromClip(activeSeq, selectedClip.id)
    if (!res.audioClipId) {
      setStatus('Select a video clip with audio to detach for J/L cuts.')
      return
    }
    commitSequence(res.sequence)
    selectSingleClip(res.audioClipId)
    setStatus(fill(copy.previsAudioDetachedStatus, { name: selectedClip.name }))
  }, [activeSeq, commitSequence, selectSingleClip, selectedClip])

  const handleNormalizeSelectedClip = useCallback(async () => {
    if (!activeSeq || !selectedClip || !selectedClip.mediaHash) return
    const buffer = await getDecodedAudio(selectedClip.mediaHash)
    if (!buffer) {
      setStatus('Could not decode audio stream for normalization.')
      return
    }
    const nextVol = computeBufferNormalizeGain(buffer)
    commitSequence({
      ...activeSeq,
      clips: activeSeq.clips.map((c) => (c.id === selectedClip.id ? { ...c, volume: nextVol, muted: false } : c)),
    })
    setStatus(fill(copy.previsNormalizedStatus, { name: selectedClip.name, pct: String(Math.round(nextVol * 100)) }))
  }, [activeSeq, commitSequence, getDecodedAudio, selectedClip])

  // NLE Keyboard Shortcuts (Space, J/K/L 1x/2x/4x, Arrows, I/O, ,/., Shift+Z, S, M, Delete/Shift+Delete)
  useEffect(() => {
    if (!activeSeq) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      const target = event.target
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return

      const key = event.key.toLowerCase()
      if (key === ' ') {
        event.preventDefault()
        togglePlay(1)
      } else if (key === 'k') {
        event.preventDefault()
        stopPlayback()
      } else if (key === 'l') {
        event.preventDefault()
        togglePlay(1, true)
      } else if (key === 'j') {
        event.preventDefault()
        togglePlay(-1, true)
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        stopPlayback()
        seekTo(Math.max(0, clampedPlayhead - oneFrameSec(activeSeq.fps)))
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        stopPlayback()
        seekTo(clampedPlayhead + oneFrameSec(activeSeq.fps))
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        seekTo(nextCutPoint(activeSeq, clampedPlayhead, -1))
      } else if (event.key === 'ArrowDown') {
        event.preventDefault()
        seekTo(nextCutPoint(activeSeq, clampedPlayhead, 1))
      } else if (event.key === 'Home') {
        event.preventDefault()
        seekTo(0)
      } else if (event.key === 'End') {
        event.preventDefault()
        seekTo(totalSec)
      } else if (key === 's') {
        event.preventDefault()
        handleRazorSplit()
      } else if (key === 'm') {
        event.preventDefault()
        handleQuickMarker()
      } else if (key === 'i') {
        event.preventDefault()
        handleMarkTimelineIn()
      } else if (key === 'o') {
        event.preventDefault()
        handleMarkTimelineOut()
      } else if (event.shiftKey && key === 'z') {
        event.preventDefault()
        setZoom(1)
      } else if ((event.key === ',' || event.key === '.') && validMultiSelection.length > 0) {
        event.preventDefault()
        const step = oneFrameSec(activeSeq.fps) * (event.key === '.' ? 1 : -1)
        const next =
          validMultiSelection.length > 1
            ? moveClipsBatch(activeSeq, validMultiSelection, step)
            : moveClip(
                activeSeq,
                validMultiSelection[0]!,
                activeSeq.clips.find((c) => c.id === validMultiSelection[0]!)?.trackId ?? '',
                (activeSeq.clips.find((c) => c.id === validMultiSelection[0]!)?.startSec ?? 0) + step,
              )
        commitSequence(next)
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && validMultiSelection.length > 0) {
        event.preventDefault()
        const mode = event.shiftKey ? 'ripple' : 'lift'
        const next =
          validMultiSelection.length > 1
            ? deleteClipsBatch(activeSeq, validMultiSelection, mode, { respectSyncLock: true })
            : deleteClip(activeSeq, validMultiSelection[0]!, mode, { respectSyncLock: true })
        commitSequence(next)
        selectSingleClip(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    activeSeq,
    clampedPlayhead,
    commitSequence,
    handleMarkTimelineIn,
    handleMarkTimelineOut,
    handleQuickMarker,
    handleRazorSplit,
    seekTo,
    selectSingleClip,
    stopPlayback,
    togglePlay,
    totalSec,
    validMultiSelection,
  ])

  // Global pointer listeners for clip move (incl. cross-track & batch), trim (normal/ripple), and slip.
  // Only commits undo history if the pointer actually moved!
  useEffect(() => {
    if (!dragState) return
    const onMove = (event: PointerEvent) => {
      const dx = event.clientX - dragState.originClientX
      const baseSeq = storedActiveSeq
      if (!baseSeq) return

      // Resolve vertical cross-track target for single-clip move
      let targetTrackId = dragState.initialTrackId
      if (dragState.mode === 'move' && dragState.batchIds.length <= 1 && typeof document.elementsFromPoint === 'function') {
        const els = document.elementsFromPoint(event.clientX, event.clientY)
        const laneEl = els.find((el) => el instanceof HTMLElement && el.dataset.trackId) as HTMLElement | undefined
        if (laneEl?.dataset.trackId) {
          targetTrackId = laneEl.dataset.trackId
        }
      }

      const crossedThreshold = dragState.moved || Math.abs(dx) >= 3 || targetTrackId !== dragState.initialTrackId
      if (!crossedThreshold) return

      const deltaSec = (dx / Math.max(1, dragState.laneWidth)) * dragState.spanSec
      let next = baseSeq
      if (dragState.mode === 'move') {
        if (dragState.batchIds.length > 1) {
          next = moveClipsBatch(baseSeq, dragState.batchIds, deltaSec)
        } else {
          const targets = snapEnabled ? collectSnapTargets(baseSeq, dragState.clipId, clampedPlayhead) : []
          const snapThresh = Math.max(0.15, dragState.spanSec * 0.015)
          next = moveClip(baseSeq, dragState.clipId, targetTrackId, dragState.initialStartSec + deltaSec, {
            snapThresholdSec: snapEnabled ? snapThresh : 0,
            snapTargets: targets,
          })
        }
      } else if (dragState.mode === 'trim-start') {
        next = trimClipStart(baseSeq, dragState.clipId, dragState.initialStartSec + deltaSec)
      } else if (dragState.mode === 'trim-end') {
        next = dragState.ripple
          ? rippleTrimClipEnd(baseSeq, dragState.clipId, dragState.initialDurationSec + deltaSec, {
              respectSyncLock: true,
            })
          : trimClipEnd(baseSeq, dragState.clipId, dragState.initialDurationSec + deltaSec)
      } else if (dragState.mode === 'slip') {
        next = slipClip(baseSeq, dragState.clipId, deltaSec)
      }
      setDragState((current) => (current ? { ...current, moved: true, preview: next } : null))
    }
    const onUp = () => {
      const { moved, preview } = dragState
      setDragState(null)
      if (moved) {
        commitSequence(preview)
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp, { once: true })
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [clampedPlayhead, commitSequence, dragState, snapEnabled, storedActiveSeq])

  if (!project) {
    return (
      <section className="visual-screen">
        <p>{copy.previsNoProject}</p>
      </section>
    )
  }

  function ensureSequenceForAdd(): { seq: PrevisSequence; isNew: boolean } {
    if (activeSeq) return { seq: activeSeq, isNew: false }
    const created = createDefaultPrevisSequence(`Pre-vis Sequence ${sequences.length + 1}`)
    setActiveSeqId(created.id)
    return { seq: created, isNew: true }
  }

  function createSequence() {
    const label = newSeqName.trim() || `Pre-vis Sequence ${sequences.length + 1}`
    const created = createDefaultPrevisSequence(label)
    onCommand({ type: 'add-previs-sequence', sequence: created })
    setActiveSeqId(created.id)
    setNewSeqName('')
    setPlayheadSec(0)
    selectSingleClip(null)
    setStatus(`Created sequence "${created.name}".`)
  }

  function duplicateActiveSequence() {
    if (!activeSeq) return
    const trackIdMap = new Map(activeSeq.tracks.map((track) => [track.id, newId()]))
    const cloned: PrevisSequence = {
      ...activeSeq,
      id: newId(),
      name: `${activeSeq.name} Copy`,
      tracks: activeSeq.tracks.map((track) => ({ ...track, id: trackIdMap.get(track.id)! })),
      clips: activeSeq.clips.map((clip) => ({
        ...clip,
        id: newId(),
        trackId: trackIdMap.get(clip.trackId)!,
        ...(clip.transitionIn ? { transitionIn: { ...clip.transitionIn } } : {}),
        ...(clip.transitionOut ? { transitionOut: { ...clip.transitionOut } } : {}),
        ...(clip.versions ? { versions: clip.versions.map((ver) => ({ ...ver })) } : {}),
      })),
      markers: activeSeq.markers.map((marker) => ({ ...marker, id: newId() })),
    }
    onCommand({ type: 'add-previs-sequence', sequence: cloned })
    setActiveSeqId(cloned.id)
    setStatus(`Duplicated "${activeSeq.name}".`)
  }

  function importSelectedStoryboard() {
    const board = storyboards.find((item) => item.id === importBoardId) ?? storyboards[0]
    if (!board || !project) return
    const imported = importStoryboardToSequence(board, project)
    onCommand({ type: 'add-previs-sequence', sequence: imported })
    setActiveSeqId(imported.id)
    setPlayheadSec(0)
    selectSingleClip(imported.clips[0]?.id ?? null)
    setStatus(`Imported "${board.name}" (${imported.clips.length} clips).`)
  }

  async function onPickCaptureMedia(file: File | undefined) {
    if (!file) return
    const stored = await storeMediaFile(file, 'previs.mp4')
    setCaptureMediaHash(stored.hash)
    setCaptureMediaCmd({ type: 'add-media', hash: stored.hash, media: stored.media })
    const stem = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim()
    if (stem) {
      setCaptureTitle((current) => (current.trim().length === 0 ? stem : current))
    }
    setStatus(`Attached ${file.name}.`)
  }

  function saveCapturePrevis() {
    const title = captureTitle.trim()
    if (!title) return
    const now = new Date().toISOString()
    const commands: AtomicCommand[] = []
    if (captureMediaCmd) commands.push(captureMediaCmd)
    commands.push({
      type: 'add-idea',
      idea: {
        id: newId(),
        kind: 'previs',
        title,
        text: captureMediaHash ? 'Pre-vis test footage attached' : 'Pre-vis shot idea',
        ...(captureSceneId ? { sceneId: captureSceneId } : {}),
        ...(captureMediaHash ? { mediaHash: captureMediaHash } : {}),
        tags: ['previs'],
        createdAt: now,
        updatedAt: now,
      },
    })
    onCommand(commands.length === 1 ? commands[0]! : { type: 'batch', commands })
    setCaptureTitle('')
    setCaptureMediaHash(null)
    setCaptureMediaCmd(null)
    setStatus(copy.capturePrevisSaved)
  }

  async function onUploadTimelineFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files ? [...event.target.files] : []
    event.target.value = ''
    if (files.length === 0) return

    const { seq, isNew } = ensureSequenceForAdd()
    const commands: AtomicCommand[] = []
    let nextSeq = seq
    let lastAddedId: string | null = null

    for (const file of files) {
      const stored = await storeMediaFile(file, file.name || 'media.bin')
      commands.push({ type: 'add-media', hash: stored.hash, media: stored.media })

      const mime = stored.media.mime.toLowerCase()
      const kind: PrevisClipKind = mime.startsWith('audio/')
        ? 'audio'
        : mime.startsWith('video/')
          ? 'video'
          : 'image'
      const trackKind = kind === 'audio' ? 'audio' : 'video'
      let targetTrack = tracksOfKind(nextSeq, trackKind).find((track) => !track.locked)
      if (!targetTrack) {
        nextSeq = addTrackToSequence(nextSeq, trackKind)
        targetTrack = tracksOfKind(nextSeq, trackKind).slice(-1)[0]!
      }

      const probed =
        kind === 'video' || kind === 'audio'
          ? await probeMediaFileInfo(file, kind)
          : { durationSec: DEFAULT_STILL_DURATION_SEC }
      const dur = snapToFrame(Math.max(0.5, probed.durationSec), nextSeq.fps)
      const clipId = newId()
      const clip: PrevisClip = {
        id: clipId,
        trackId: targetTrack.id,
        name: file.name.replace(/\.[^.]+$/, '') || 'Media clip',
        kind,
        mediaHash: stored.hash,
        ...(kind === 'video' || kind === 'audio' ? { sourceDurationSec: dur } : {}),
        ...(typeof probed.hasAudio === 'boolean' ? { hasAudio: probed.hasAudio } : {}),
        sourceInSec: 0,
        startSec: trackEndSec(nextSeq, targetTrack.id),
        durationSec: dur,
        notes: '',
        ...(kind === 'audio' || kind === 'video' ? { volume: 1, muted: false } : {}),
        ...(kind !== 'audio' ? { opacity: 1, scale: 1 } : {}),
      }
      nextSeq = { ...nextSeq, clips: [...nextSeq.clips, clip] }
      lastAddedId = clipId
    }

    commands.push(
      isNew
        ? { type: 'add-previs-sequence', sequence: nextSeq }
        : {
            type: 'update-previs-sequence',
            sequenceId: nextSeq.id,
            patch: { tracks: nextSeq.tracks, clips: nextSeq.clips },
          },
    )
    onCommand(commands.length === 1 ? commands[0]! : { type: 'batch', commands })
    if (lastAddedId) {
      selectSingleClip(lastAddedId)
      setInspectorTab('clip')
    }
    setStatus(`Added ${files.length} clip${files.length === 1 ? '' : 's'} to ${nextSeq.name}.`)
  }

  async function onImportTestFootage(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files ? [...event.target.files] : []
    event.target.value = ''
    if (files.length === 0) return

    const now = new Date().toISOString()
    const commands: AtomicCommand[] = []
    let lastIdeaId: string | null = null
    for (const file of files) {
      const stored = await storeMediaFile(file, file.name || 'test-footage.mp4')
      commands.push({ type: 'add-media', hash: stored.hash, media: stored.media })
      const ideaId = newId()
      const title = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Test footage'
      commands.push({
        type: 'add-idea',
        idea: {
          id: ideaId,
          kind: 'previs',
          title,
          text: 'Pre-vis test footage attached',
          mediaHash: stored.hash,
          tags: ['previs', 'test-footage'],
          createdAt: now,
          updatedAt: now,
        },
      })
      lastIdeaId = ideaId
    }
    onCommand(commands.length === 1 ? commands[0]! : { type: 'batch', commands })
    if (lastIdeaId) {
      setSelectedBinId(lastIdeaId)
      setBinInSec(null)
      setBinOutSec(null)
    }
    setStatus(fill(copy.previsTestFootageImported, { count: String(files.length) }))
  }

  async function addClipFromBin(
    options: BinDragPayload & {
      targetTrackId?: string
      placement?: 'append' | 'insert' | 'overwrite'
      atSec?: number
    },
  ) {
    const { seq, isNew } = ensureSequenceForAdd()
    let nextSeq = seq
    const desiredTrackKind = options.kind === 'audio' ? 'audio' : 'video'
    let targetTrack =
      (options.targetTrackId ? nextSeq.tracks.find((t) => t.id === options.targetTrackId) : undefined) ??
      tracksOfKind(nextSeq, desiredTrackKind).find((t) => !t.locked)
    if (!targetTrack || !clipCompatibleWithTrack(options.kind, targetTrack.kind)) {
      nextSeq = addTrackToSequence(nextSeq, desiredTrackKind)
      targetTrack = tracksOfKind(nextSeq, desiredTrackKind).slice(-1)[0]!
    }
    const clipId = newId()
    const probed =
      options.mediaHash && (options.kind === 'video' || options.kind === 'audio')
        ? await probeStoredMediaInfo(options.mediaHash, options.kind)
        : null
    const sourceIn = snapToFrame(Math.max(0, options.sourceInSec ?? 0), nextSeq.fps)
    const rawDur =
      options.durationSec ??
      (probed ? Math.max(oneFrameSec(nextSeq.fps), probed.durationSec - sourceIn) : DEFAULT_STILL_DURATION_SEC)
    const dur = snapToFrame(Math.max(oneFrameSec(nextSeq.fps), rawDur), nextSeq.fps)
    const sourceDurationSec =
      probed && (options.kind === 'video' || options.kind === 'audio')
        ? snapToFrame(Math.max(dur, probed.durationSec), nextSeq.fps)
        : undefined
    const placement = options.placement ?? 'append'
    const startSec =
      placement === 'append'
        ? trackEndSec(nextSeq, targetTrack.id)
        : snapToFrame(Math.max(0, options.atSec ?? clampedPlayhead), nextSeq.fps)

    const clip: PrevisClip = {
      id: clipId,
      trackId: targetTrack.id,
      name: options.name.trim() || copy.previsSlateDefaultTitle,
      kind: options.kind,
      ...(options.mediaHash ? { mediaHash: options.mediaHash } : {}),
      ...(sourceDurationSec !== undefined ? { sourceDurationSec } : {}),
      ...(probed && typeof probed.hasAudio === 'boolean' ? { hasAudio: probed.hasAudio } : {}),
      sourceInSec: sourceIn,
      startSec,
      durationSec: Math.max(oneFrameSec(nextSeq.fps), dur),
      ...(options.sceneId ? { sceneId: options.sceneId } : {}),
      ...(options.shotNumber ? { shotNumber: options.shotNumber } : {}),
      ...(options.shotSize ? { shotSize: options.shotSize } : {}),
      notes: options.notes === 'Pre-vis test footage attached' ? '' : options.notes ?? '',
      ...(options.slateText ? { slateText: options.slateText } : {}),
      ...(options.storyboardFrameId ? { storyboardFrameId: options.storyboardFrameId } : {}),
      ...(options.ideaId ? { ideaId: options.ideaId } : {}),
      ...(options.kind === 'audio' || options.kind === 'video' ? { volume: 1, muted: false } : {}),
      ...(options.kind !== 'audio' ? { opacity: 1, scale: 1 } : {}),
    }

    nextSeq = insertClipAtTime(nextSeq, clip, placement, { respectSyncLock: true })
    if (isNew) {
      onCommand({ type: 'add-previs-sequence', sequence: nextSeq })
    } else {
      commitSequence(nextSeq)
    }
    selectSingleClip(clipId)
    setInspectorTab('clip')
    setStatus(
      `${placement === 'insert' ? 'Inserted' : placement === 'overwrite' ? 'Overwrote' : 'Added'} "${clip.name}" on ${targetTrack.name}.`,
    )
  }

  async function placeSelectedBinIdea(placement: 'insert' | 'overwrite') {
    if (!project || !selectedBinIdea) return
    const mediaRef = selectedBinIdea.mediaHash ? project.media[selectedBinIdea.mediaHash] : undefined
    const kind = clipKindFromMime(mediaRef?.mime, Boolean(selectedBinIdea.mediaHash))
    const srcIn = binInSec ?? 0
    const markedDur =
      binInSec !== null && binOutSec !== null && binOutSec > binInSec
        ? binOutSec - binInSec
        : undefined
    await addClipFromBin({
      name: selectedBinIdea.title,
      kind,
      mediaHash: selectedBinIdea.mediaHash,
      sceneId: selectedBinIdea.sceneId,
      notes: selectedBinIdea.text,
      slateText: kind === 'slate' ? selectedBinIdea.title : undefined,
      ideaId: selectedBinIdea.id,
      sourceInSec: srcIn,
      durationSec: markedDur,
      placement,
      atSec: clampedPlayhead,
    })
  }

  async function replaceSelectedClipFromBin(idea: {
    id: string
    title: string
    text: string
    mediaHash?: string
    sceneId?: string
  }) {
    if (!project || !activeSeq || !selectedClip) {
      setStatus(copy.previsReplaceNeedsClip)
      return
    }
    const mediaRef = idea.mediaHash ? project.media[idea.mediaHash] : undefined
    const kind = clipKindFromMime(mediaRef?.mime, Boolean(idea.mediaHash))
    const track = activeSeq.tracks.find((item) => item.id === selectedClip.trackId)
    if (!track || !clipCompatibleWithTrack(kind, track.kind)) {
      setStatus(copy.previsReplaceIncompatible)
      return
    }
    const probed =
      idea.mediaHash && (kind === 'video' || kind === 'audio')
        ? await probeStoredMediaInfo(idea.mediaHash, kind)
        : null
    const next = replaceClipMedia(activeSeq, selectedClip.id, {
      name: idea.title,
      kind,
      mediaHash: idea.mediaHash,
      sourceDurationSec: probed?.durationSec,
      sourceInSec: selectedBinId === idea.id && binInSec !== null ? binInSec : 0,
      hasAudio: probed?.hasAudio,
      ideaId: idea.id,
      notes: idea.text,
    })
    if (next === activeSeq) {
      setStatus(copy.previsReplaceIncompatible)
      return
    }
    commitSequence(next)
    setStatus(fill(copy.previsClipReplaced, { name: selectedClip.name }))
  }

  function updateSelectedClip(updater: (clip: PrevisClip) => PrevisClip) {
    if (!activeSeq || !selectedClip) return
    const next: PrevisSequence = {
      ...activeSeq,
      clips: activeSeq.clips.map((clip) => (clip.id === selectedClip.id ? updater(clip) : clip)),
    }
    commitSequence(next)
  }

  function updateTrack(trackId: string, updater: (track: PrevisTrack) => PrevisTrack) {
    if (!activeSeq) return
    commitSequence({
      ...activeSeq,
      tracks: activeSeq.tracks.map((track) => (track.id === trackId ? updater(track) : track)),
    })
  }

  async function onImportOtioFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !project) return
    try {
      const raw = await file.text()
      const { sequence } = parseOtioToSequence(raw, project)
      onCommand({ type: 'add-previs-sequence', sequence })
      setActiveSeqId(sequence.id)
      setPlayheadSec(0)
      selectSingleClip(sequence.clips[0]?.id ?? null)
      setStatus(
        fill(copy.previsOtioImportedStatus, {
          name: sequence.name,
          clips: String(sequence.clips.length),
        }),
      )
    } catch {
      setStatus(copy.previsOtioInvalid)
    }
  }

  async function onSyncOtioTimingFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !project || !activeSeq) return
    try {
      const raw = await file.text()
      const sync = buildOtioTimingSyncCommands(raw, project, activeSeq)
      if (sync.commands.length === 0) {
        setStatus(copy.pipelineSyncNothingNew)
        return
      }
      onCommand(
        sync.commands.length === 1 ? sync.commands[0]! : { type: 'batch', commands: sync.commands },
      )
      setStatus(
        fill(copy.previsOtioSyncedStatus, {
          clips: String(sync.updatedClips),
          shots: String(sync.updatedPipelineShots),
        }),
      )
    } catch {
      setStatus(copy.previsOtioInvalid)
    }
  }

  function startClipDrag(
    event: ReactPointerEvent<HTMLElement>,
    clip: PrevisClip,
    requestedMode: 'move' | 'trim-start' | 'trim-end',
  ) {
    if (!activeSeq) return
    const track = activeSeq.tracks.find((item) => item.id === clip.trackId)
    if (track?.locked) return
    event.stopPropagation()
    const lane = event.currentTarget.closest('.previs-track-lane')
    const rect = lane?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return

    const isMultiClick = event.shiftKey || event.ctrlKey || event.metaKey
    if (requestedMode === 'move' && isMultiClick) {
      const nextIds = validMultiSelection.includes(clip.id)
        ? validMultiSelection.filter((id) => id !== clip.id)
        : [...validMultiSelection, clip.id]
      setSelectedClipIds(nextIds)
      setSelectedClipId(nextIds[nextIds.length - 1] ?? null)
      setInspectorTab('clip')
      return
    }

    const batchIds =
      requestedMode === 'move' && validMultiSelection.length > 1 && validMultiSelection.includes(clip.id)
        ? validMultiSelection
        : [clip.id]

    if (batchIds.length === 1) {
      selectSingleClip(clip.id)
    } else {
      setSelectedClipId(clip.id)
    }
    setInspectorTab('clip')

    const isSlip =
      requestedMode === 'move' &&
      (slipMode || event.altKey) &&
      (clip.kind === 'video' || clip.kind === 'audio')
    const mode: DragState['mode'] = isSlip ? 'slip' : requestedMode

    setDragState({
      clipId: clip.id,
      batchIds,
      mode,
      ripple: requestedMode === 'trim-end' && (rippleTrim || event.shiftKey),
      originClientX: event.clientX,
      laneWidth: rect.width,
      spanSec: timelineSpanSec,
      initialStartSec: clip.startSec,
      initialDurationSec: clip.durationSec,
      initialSourceInSec: clip.sourceInSec,
      initialTrackId: clip.trackId,
      moved: false,
      preview: activeSeq,
    })
  }

  function handleBinDragStart(event: ReactDragEvent<HTMLElement>, payload: BinDragPayload) {
    event.dataTransfer.setData(BIN_DRAG_MIME, JSON.stringify(payload))
    event.dataTransfer.effectAllowed = 'copy'
  }

  function handleLaneDrop(event: ReactDragEvent<HTMLDivElement>, track: PrevisTrack) {
    const raw = event.dataTransfer.getData(BIN_DRAG_MIME)
    if (!raw || track.locked) return
    event.preventDefault()
    try {
      const payload = JSON.parse(raw) as BinDragPayload
      if (!clipCompatibleWithTrack(payload.kind, track.kind)) return
      const rect = event.currentTarget.getBoundingClientRect()
      const frac = rect.width > 0 ? Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) : 0
      const dropSec = frac * timelineSpanSec
      void addClipFromBin({
        ...payload,
        targetTrackId: track.id,
        placement: 'overwrite',
        atSec: dropSec,
      })
    } catch {
      // Ignore malformed drop payload
    }
  }

  function seekFromRulerPointer(event: ReactPointerEvent<HTMLDivElement>) {
    if (!activeSeq) return
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0) return
    const frac = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
    seekTo(frac * timelineSpanSec)
  }

  function sequenceForExport(): PrevisSequence | null {
    if (!activeSeq) return null
    if (exportRangeScope === 'inout' && activeInOut) {
      return sliceSequenceToRange(activeSeq, activeInOut.inSec, activeInOut.outSec)
    }
    return activeSeq
  }

  async function runNleExport(kind: 'bundle' | 'timelines' | 'fcpxml' | 'premiere' | 'otio' | 'edl' | 'spotting') {
    const targetSeq = sequenceForExport()
    if (!project || !targetSeq || exportingNle) return
    setExportingNle(true)
    markExporting(true)
    try {
      let result: 'saved' | 'aborted' = 'aborted'
      if (kind === 'bundle') {
        result = await saveNleBundleZip(project, targetSeq, { includeMedia: true })
        if (result === 'saved') setStatus(copy.previsBundleSaved)
      } else if (kind === 'timelines') {
        result = await saveNleBundleZip(project, targetSeq, { includeMedia: false })
        if (result === 'saved') setStatus(copy.previsBundleSaved)
      } else if (kind === 'fcpxml') {
        result = await saveFcpxmlFile(exportFcpxml(project, targetSeq), project.title, targetSeq.name)
        if (result === 'saved') setStatus(copy.previsExportSaved)
      } else if (kind === 'premiere') {
        result = await savePremiereXmlFile(exportPremiereXml(project, targetSeq), project.title, targetSeq.name)
        if (result === 'saved') setStatus(copy.previsExportSaved)
      } else if (kind === 'otio') {
        result = await saveOtioFile(exportOtio(project, targetSeq), project.title, targetSeq.name)
        if (result === 'saved') setStatus(copy.previsExportSaved)
      } else if (kind === 'edl') {
        result = await savePrevisEdlFile(exportPrevisEdl(project, targetSeq), project.title, targetSeq.name)
        if (result === 'saved') setStatus(copy.previsExportSaved)
      } else if (kind === 'spotting') {
        result = await saveMarkersSpottingCsv(exportMarkersSpottingCsv(project, targetSeq), project.title, targetSeq.name)
        if (result === 'saved') setStatus(copy.previsSpottingCsvSaved)
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Export failed.')
    } finally {
      setExportingNle(false)
      markExporting(false)
    }
  }

  async function runScreeningVideoExport() {
    if (!project || !activeSeq || exportingVideo) return
    const picked = resolveVideoMime(videoFormat, videoCaps)
    if (!picked) {
      setStatus(copy.previsVideoUnsupported)
      return
    }
    stopPlayback()
    const controller = new AbortController()
    renderAbortRef.current = controller
    setExportingVideo(true)
    setExportProgress(0)
    markExporting(true)
    try {
      const rendered = await renderScreeningVideo({
        project,
        sequence: activeSeq,
        format: videoFormat,
        resolution: videoResolution,
        includeSlate: videoIncludeSlate,
        includeBurnIn: videoIncludeBurnIn,
        includeAudio: videoIncludeAudio,
        range: exportRangeScope === 'inout' ? activeInOut : null,
        onProgress: (frac) => setExportProgress(Math.round(frac * 100)),
        signal: controller.signal,
      })
      const saved = await saveScreeningVideoFile(rendered, project.title, activeSeq.name)
      if (saved === 'saved') setStatus(copy.previsVideoSaved)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        setStatus('Screening video render cancelled.')
      } else {
        setStatus(error instanceof Error ? error.message : copy.previsVideoUnsupported)
      }
    } finally {
      renderAbortRef.current = null
      setExportingVideo(false)
      markExporting(false)
    }
  }

  // Live drag HUD text while dragging, trimming, or slipping
  let dragHudText: string | null = null
  if (dragState && dragState.moved && activeSeq) {
    const clip = activeSeq.clips.find((c) => c.id === dragState.clipId)
    if (clip) {
      const startTc = formatSmpteTimecode(clip.startSec, activeSeq.fps, activeSeq.startTimecodeSec)
      const durTc = formatSmpteTimecode(clip.durationSec, activeSeq.fps, 0)
      if (dragState.mode === 'slip') {
        const deltaFrames = secToFrames(Math.abs(clip.sourceInSec - dragState.initialSourceInSec), activeSeq.fps)
        const sign = clip.sourceInSec >= dragState.initialSourceInSec ? '+' : '-'
        dragHudText = `SLIP · Src In ${formatSmpteTimecode(clip.sourceInSec, activeSeq.fps, 0)} (${sign}${deltaFrames}f)`
      } else if (dragState.mode === 'trim-start' || dragState.mode === 'trim-end') {
        const deltaSec = clip.durationSec - dragState.initialDurationSec
        const deltaFrames = secToFrames(Math.abs(deltaSec), activeSeq.fps)
        const sign = deltaSec >= 0 ? '+' : '-'
        dragHudText = `${dragState.ripple ? 'RIPPLE TRIM' : 'TRIM'} · ${startTc} · Dur ${durTc} (${sign}${deltaFrames}f)`
      } else {
        const deltaSec = clip.startSec - dragState.initialStartSec
        const deltaFrames = secToFrames(Math.abs(deltaSec), activeSeq.fps)
        const sign = deltaSec >= 0 ? '+' : '-'
        const batchTag = dragState.batchIds.length > 1 ? ` (${dragState.batchIds.length} clips)` : ''
        dragHudText = `MOVE${batchTag} · ${startTc} (${sign}${deltaFrames}f)`
      }
    }
  }

  // Display video tracks top-down (V2 above V1) and audio tracks top-down (A1, A2) like standard NLEs
  const orderedTracks = activeSeq
    ? [...tracksOfKind(activeSeq, 'video').reverse(), ...tracksOfKind(activeSeq, 'audio')]
    : []

  const rulerTickStep = timelineSpanSec > 120 ? 15 : timelineSpanSec > 45 ? 5 : 2
  const rulerTicks: number[] = []
  for (let sec = 0; sec <= timelineSpanSec; sec += rulerTickStep) {
    rulerTicks.push(sec)
  }

  const playheadPercent = Math.max(0, Math.min(100, (clampedPlayhead / timelineSpanSec) * 100))

  return (
    <section className="previs-editor">
      {/* Top sequence bar */}
      <div className="previs-seq-bar">
        <form
          className="ui-quick-add"
          onSubmit={(event) => {
            event.preventDefault()
            createSequence()
          }}
        >
          <label htmlFor={newSeqInputId} className="sr-only">
            {copy.previsNewSequenceName}
          </label>
          <input
            id={newSeqInputId}
            type="text"
            value={newSeqName}
            placeholder="Act 1 Assembly"
            onChange={(event) => setNewSeqName(event.target.value)}
          />
          <button type="submit" className="primary">
            {copy.previsCreateSequence}
          </button>
        </form>

        {sequences.length > 0 && activeSeq ? (
          <div className="element-form ui-row-flex">
            <label>
              <span className="ui-inline-label-muted">{copy.previsSelectSequence}</span>
              <select
                className="ui-select-pill"
                value={activeSeq.id}
                onChange={(event) => {
                  stopPlayback()
                  setActiveSeqId(event.target.value)
                  selectSingleClip(null)
                  setPlayheadSec(0)
                }}
              >
                {sequences.map((seq) => (
                  <option key={seq.id} value={seq.id}>
                    {seq.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" onClick={duplicateActiveSequence}>
              {copy.previsDuplicateSequence}
            </button>
            <button
              type="button"
              className="btn-danger"
              onClick={() => {
                stopPlayback()
                onCommand({ type: 'remove-previs-sequence', sequenceId: activeSeq.id })
                setActiveSeqId('')
                selectSingleClip(null)
              }}
            >
              {copy.previsDeleteSequence}
            </button>
          </div>
        ) : null}

        {storyboards.length > 0 ? (
          <div className="element-form ui-row-flex">
            <label>
              <span className="ui-inline-label-muted">{copy.previsImportStoryboard}</span>
              <select
                className="ui-select-pill"
                value={importBoardId || storyboards[0]!.id}
                onChange={(event) => setImportBoardId(event.target.value)}
              >
                {storyboards.map((board) => (
                  <option key={board.id} value={board.id}>
                    {`${board.name} (${board.frames.length})`}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" onClick={importSelectedStoryboard}>
              {copy.previsImportStoryboardAction}
            </button>
          </div>
        ) : null}
        <label className="previs-otio-import-btn ui-drop-tile">
          <span>{copy.previsImportOtio}</span>
          <input
            type="file"
            accept=".otio,application/json"
            onChange={(event) => void onImportOtioFile(event)}
          />
        </label>
      </div>

      <p className="previs-status" role="status">
        {status}
      </p>

      {/* Upper 3-column workbench */}
      <div className="previs-workbench">
        {/* Left: Media Bin & Source Preview */}
        <aside className="previs-bin" aria-label={copy.previsBinHeading}>
          <h2>{copy.previsBinHeading}</h2>

          <div className="previs-bin-actions">
            <label className="previs-upload-label">
              <span>{copy.previsUploadMedia}</span>
              <input
                type="file"
                accept="video/*,image/*,audio/*"
                multiple
                onChange={(event) => void onUploadTimelineFiles(event)}
              />
            </label>
            <label className="previs-upload-label">
              <span>{copy.previsImportTestFootage}</span>
              <input
                type="file"
                accept="video/*,image/*"
                multiple
                onChange={(event) => void onImportTestFootage(event)}
              />
            </label>
            <button
              type="button"
              onClick={() =>
                void addClipFromBin({
                  name: copy.previsSlateDefaultTitle,
                  kind: 'slate',
                  slateText: 'SCENE TITLE / MISSING SHOT',
                  durationSec: 3,
                })
              }
            >
              {copy.previsAddSlate}
            </button>
          </div>

          {/* Bin: Test footage & captured pre-vis clips with Source In/Out preview */}
          {capturedPrevis.length > 0 ? (
            <div className="previs-bin-group">
              <h3>{`${copy.previsBinCaptured} (${capturedPrevis.length})`}</h3>
              {selectedBinIdea?.mediaHash ? (
                <div className="previs-bin-preview">
                  <MediaPlayer
                    hash={selectedBinIdea.mediaHash}
                    title={`${copy.previsBinPreview}: ${selectedBinIdea.title}`}
                    className="previs-bin-preview-player"
                    mediaRef={binPlayerRef}
                    onTimeUpdate={(cur, dur) => {
                      setBinCurrentSec(cur)
                      if (dur > 0) setBinDurationSec(dur)
                    }}
                  />
                  <div className="previs-bin-io-row">
                    <button
                      type="button"
                      onClick={() => setBinInSec(Number(binCurrentSec.toFixed(2)))}
                    >
                      {copy.previsMarkIn}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBinOutSec(Number(binCurrentSec.toFixed(2)))}
                    >
                      {copy.previsMarkOut}
                    </button>
                    {binInSec !== null || binOutSec !== null ? (
                      <button
                        type="button"
                        onClick={() => {
                          setBinInSec(null)
                          setBinOutSec(null)
                        }}
                      >
                        {copy.previsClearInOut}
                      </button>
                    ) : null}
                  </div>
                  {binInSec !== null || binOutSec !== null ? (
                    <span className="previs-tc-chip">
                      {`In ${formatSmpteTimecode(binInSec ?? 0, activeSeq?.fps ?? 24, 0)} → Out ${formatSmpteTimecode(binOutSec ?? binDurationSec, activeSeq?.fps ?? 24, 0)}`}
                    </span>
                  ) : null}
                  <div className="previs-bin-io-row">
                    <button type="button" onClick={() => void placeSelectedBinIdea('insert')}>
                      {copy.previsInsertAtPlayhead}
                    </button>
                    <button type="button" onClick={() => void placeSelectedBinIdea('overwrite')}>
                      {copy.previsOverwriteAtPlayhead}
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={!selectedClip}
                    onClick={() => void replaceSelectedClipFromBin(selectedBinIdea)}
                  >
                    {copy.previsReplaceSelectedClip}
                  </button>
                </div>
              ) : null}
              <ul className="previs-bin-list">
                {[...capturedPrevis].reverse().map((idea) => {
                  const mediaRef = idea.mediaHash ? project.media[idea.mediaHash] : undefined
                  const mime = mediaRef?.mime.toLowerCase() ?? ''
                  const kind = clipKindFromMime(mime, Boolean(idea.mediaHash))
                  return (
                    <li
                      key={idea.id}
                      className="previs-bin-item"
                      data-selected={selectedBinId === idea.id ? 'true' : 'false'}
                      draggable
                      onDragStart={(event) =>
                        handleBinDragStart(event, {
                          name: idea.title,
                          kind,
                          mediaHash: idea.mediaHash,
                          sceneId: idea.sceneId,
                          notes: idea.text,
                          slateText: kind === 'slate' ? idea.title : undefined,
                          ideaId: idea.id,
                          sourceInSec: selectedBinId === idea.id && binInSec !== null ? binInSec : 0,
                        })
                      }
                    >
                      {idea.mediaHash ? (
                        <MediaPoster
                          hash={idea.mediaHash}
                          mime={mime}
                          alt={idea.title}
                          className="previs-bin-thumb"
                        />
                      ) : null}
                      <button
                        type="button"
                        className="previs-bin-meta"
                        onClick={() => {
                          setSelectedBinId(idea.id)
                          setBinInSec(null)
                          setBinOutSec(null)
                        }}
                      >
                        <strong>{idea.title}</strong>
                        <span className="help">{kind}</span>
                      </button>
                      <div className="previs-bin-item-actions">
                        <button
                          type="button"
                          aria-label={`${copy.previsAddToTimeline} ${idea.title}`}
                          onClick={() =>
                            void addClipFromBin({
                              name: idea.title,
                              kind,
                              mediaHash: idea.mediaHash,
                              sceneId: idea.sceneId,
                              notes: idea.text,
                              slateText: kind === 'slate' ? idea.title : undefined,
                              ideaId: idea.id,
                            })
                          }
                        >
                          +
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          ) : null}

          {/* Bin: Storyboard frames */}
          {storyboards.some((board) => board.frames.length > 0) ? (
            <details className="previs-bin-group">
              <summary>{copy.previsBinStoryboards}</summary>
              <ul className="previs-bin-list">
                {storyboards.flatMap((board) =>
                  board.frames.map((frame) => (
                    <li
                      key={frame.id}
                      className="previs-bin-item"
                      draggable
                      onDragStart={(event) =>
                        handleBinDragStart(event, {
                          name: frame.title || `Frame ${frame.number}`,
                          kind: frame.image ? 'image' : 'slate',
                          mediaHash: frame.image,
                          sceneId: frame.sceneId,
                          shotNumber: frame.number,
                          shotSize: frame.shotSize,
                          notes: frame.notes,
                          slateText: !frame.image ? frame.title : undefined,
                          durationSec: frame.durationSec ?? DEFAULT_STILL_DURATION_SEC,
                          storyboardFrameId: frame.id,
                        })
                      }
                    >
                      {frame.image ? (
                        <MediaThumb hash={frame.image} alt={frame.title} className="previs-bin-thumb" />
                      ) : null}
                      <div className="previs-bin-meta">
                        <strong>{`#${frame.number} ${frame.title}`}</strong>
                        <span className="help">{board.name}</span>
                      </div>
                      <button
                        type="button"
                        aria-label={`${copy.previsAddToTimeline} ${frame.title}`}
                        onClick={() =>
                          void addClipFromBin({
                            name: frame.title || `Frame ${frame.number}`,
                            kind: frame.image ? 'image' : 'slate',
                            mediaHash: frame.image,
                            sceneId: frame.sceneId,
                            shotNumber: frame.number,
                            shotSize: frame.shotSize,
                            notes: frame.notes,
                            slateText: !frame.image ? frame.title : undefined,
                            durationSec: frame.durationSec ?? DEFAULT_STILL_DURATION_SEC,
                            storyboardFrameId: frame.id,
                          })
                        }
                      >
                        +
                      </button>
                    </li>
                  )),
                )}
              </ul>
            </details>
          ) : null}

          {/* Bin: Mood board stills */}
          {moodBoards.some((mb) => mb.items.some((item) => Boolean(item.image))) ? (
            <details className="previs-bin-group">
              <summary>{copy.previsBinMoods}</summary>
              <ul className="previs-bin-list">
                {moodBoards.flatMap((mb) =>
                  mb.items
                    .filter((item) => Boolean(item.image))
                    .map((item) => (
                      <li
                        key={item.id}
                        className="previs-bin-item"
                        draggable
                        onDragStart={(event) =>
                          handleBinDragStart(event, {
                            name: item.caption || mb.name,
                            kind: 'image',
                            mediaHash: item.image,
                            notes: item.notes,
                          })
                        }
                      >
                        <MediaThumb hash={item.image} alt={item.caption || mb.name} className="previs-bin-thumb" />
                        <div className="previs-bin-meta">
                          <strong>{item.caption || mb.name}</strong>
                          <span className="help">{mb.name}</span>
                        </div>
                        <button
                          type="button"
                          aria-label={`${copy.previsAddToTimeline} ${item.caption || mb.name}`}
                          onClick={() =>
                            void addClipFromBin({
                              name: item.caption || mb.name,
                              kind: 'image',
                              mediaHash: item.image,
                              notes: item.notes,
                            })
                          }
                        >
                          +
                        </button>
                      </li>
                    )),
                )}
              </ul>
            </details>
          ) : null}

          {/* Quick Pre-vis Capture Form (collapsible, open by default for UX2 field capture parity) */}
          <details className="previs-bin-group" open>
            <summary>{copy.captureTabPrevis}</summary>
            <form
              className="previs-capture-form"
              onSubmit={(event) => {
                event.preventDefault()
                saveCapturePrevis()
              }}
            >
              <label>
                {copy.capturePrevisTitle}
                <input
                  type="text"
                  value={captureTitle}
                  placeholder="Shot 2A handheld push test"
                  onChange={(event) => setCaptureTitle(event.target.value)}
                />
              </label>
              <label>
                {copy.captureAttachScene}
                <select
                  className="ui-select-pill"
                  value={captureSceneId}
                  onChange={(event) => setCaptureSceneId(event.target.value)}
                >
                  <option value="">{copy.captureNoScene}</option>
                  {project.scenes.map((scene) => (
                    <option key={scene.id} value={scene.id}>
                      {`${scene.number} · ${scene.heading}`}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ui-drop-tile">
                <span>{captureMediaHash ? 'Media attached — replace' : copy.capturePrevisPickMedia}</span>
                <input
                  type="file"
                  accept="image/*,video/*,audio/*"
                  aria-label={copy.capturePrevisPickMedia}
                  onChange={(event) => {
                    void onPickCaptureMedia(event.target.files?.[0])
                    event.target.value = ''
                  }}
                />
              </label>
              <button type="submit" className="primary" disabled={captureTitle.trim().length === 0}>
                {copy.capturePrevisSave}
              </button>
            </form>
          </details>
        </aside>

        {/* Center: Program Monitor + Transport + Edit Strip */}
        <div className="previs-monitor-col">
          {!activeSeq ? (
            <div className="previs-empty-stage">
              <p>{copy.previsEmptySequenceList}</p>
              <button type="button" className="primary" onClick={createSequence}>
                {copy.previsCreateSequence}
              </button>
            </div>
          ) : (
            <>
              <div className="previs-monitor-frame">
                <canvas
                  ref={canvasRef}
                  width={960}
                  height={540}
                  className="previs-monitor-canvas"
                  aria-label={`${activeSeq.name} monitor`}
                />
              </div>

              <div className="previs-transport">
                <button
                  type="button"
                  className="primary"
                  onClick={() => togglePlay(1)}
                  disabled={totalSec <= 0}
                >
                  {playing ? copy.previsPause : copy.previsPlay}
                </button>
                <button type="button" onClick={() => seekTo(0)} aria-label={copy.previsRewind}>
                  ⏮
                </button>
                <button
                  type="button"
                  onClick={() => seekTo(nextCutPoint(activeSeq, clampedPlayhead, -1))}
                  aria-label={copy.previsPrevCut}
                >
                  ⏪
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopPlayback()
                    seekTo(Math.max(0, clampedPlayhead - oneFrameSec(activeSeq.fps)))
                  }}
                  title={copy.previsPrevFrame}
                  aria-label={copy.previsPrevFrame}
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopPlayback()
                    seekTo(clampedPlayhead + oneFrameSec(activeSeq.fps))
                  }}
                  title={copy.previsNextFrame}
                  aria-label={copy.previsNextFrame}
                >
                  ›
                </button>
                <button
                  type="button"
                  onClick={() => seekTo(nextCutPoint(activeSeq, clampedPlayhead, 1))}
                  aria-label={copy.previsNextCut}
                >
                  ⏩
                </button>
                <button type="button" aria-pressed={loop} onClick={() => setLoop((v) => !v)}>
                  {copy.previsLoop}
                </button>
                <span className="previs-tc-readout" data-testid="previs-timecode">
                  {`${formatSmpteTimecode(clampedPlayhead, activeSeq.fps, activeSeq.startTimecodeSec)} / ${formatSmpteTimecode(totalSec, activeSeq.fps, activeSeq.startTimecodeSec)}`}
                  {playing && playRate !== 1 ? ` (${playRate}×)` : ''}
                </span>
                <div className="previs-audio-meter" aria-hidden="true" title="Audio output level">
                  <span
                    className="previs-audio-meter-fill"
                    style={{ width: `${Math.round(audioPeakLevel * 100)}%` }}
                    data-hot={audioPeakLevel > 0.85 ? 'true' : 'false'}
                  />
                </div>
                <span className="project-group-badge">
                  {`${activeSeq.fps} fps · ${Math.round(totalSec * activeSeq.fps)}f (${formatFeetFrames(Math.round(totalSec * activeSeq.fps))}) · ${activeSeq.aspectRatio}`}
                </span>
              </div>

              <div className="previs-edit-bar">
                <button type="button" onClick={handleRazorSplit} disabled={activeSeq.clips.length === 0}>
                  {copy.previsSplitAtPlayhead}
                </button>
                <button type="button" onClick={handleJoinThroughEdit} disabled={!selectedClipId}>
                  {copy.previsJoinThroughEdit}
                </button>
                <button type="button" onClick={handleFreezeFrame} disabled={activeSeq.clips.length === 0}>
                  {copy.previsFreezeFrameAction}
                </button>
                <button type="button" aria-pressed={slipMode} onClick={() => setSlipMode((v) => !v)}>
                  {copy.previsSlipMode}
                </button>
                <button type="button" aria-pressed={rippleTrim} onClick={() => setRippleTrim((v) => !v)}>
                  {copy.previsRippleTrimToggle}
                </button>
                <button type="button" onClick={handleQuickMarker}>
                  {copy.previsAddMarker}
                </button>
                <button type="button" aria-pressed={snapEnabled} onClick={() => setSnapEnabled((v) => !v)}>
                  {copy.previsSnapToggle}
                </button>
                <button type="button" aria-pressed={showBurnIn} onClick={() => setShowBurnIn((v) => !v)}>
                  {copy.previsBurnInToggle}
                </button>
                <label className="previs-guide-select">
                  <span className="sr-only">{copy.previsMonitorGuides}</span>
                  <select
                    className="ui-select-pill"
                    aria-label={copy.previsMonitorGuides}
                    value={guideOverlay}
                    onChange={(event) => setGuideOverlay(event.target.value as MonitorGuideMode)}
                  >
                    {MONITOR_GUIDES.map((mode) => (
                      <option key={mode} value={mode}>
                        {`${copy.previsMonitorGuides}: ${guideLabel(mode)}`}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" aria-expanded={showShortcuts} onClick={() => setShowShortcuts((v) => !v)}>
                  {copy.previsShortcutsToggle}
                </button>
              </div>

              {showShortcuts ? (
                <div className="previs-shortcuts-panel" role="region" aria-label={copy.previsShortcutsToggle}>
                  <span><strong>Space</strong> Play/Pause</span>
                  <span><strong>J / K / L</strong> Shuttle (−4×..4×)</span>
                  <span><strong>← / →</strong> ±1 frame</span>
                  <span><strong>↑ / ↓</strong> Prev/Next cut</span>
                  <span><strong>, / .</strong> Nudge clip ±1f</span>
                  <span><strong>S</strong> Split</span>
                  <span><strong>M</strong> Marker</span>
                  <span><strong>I / O</strong> Mark In/Out</span>
                  <span><strong>Alt+Drag</strong> Slip take</span>
                  <span><strong>Shift+Trim</strong> Ripple trim</span>
                  <span><strong>Shift+Click</strong> Multi-select</span>
                  <span><strong>Shift+Z</strong> Fit zoom</span>
                  <span><strong>Del / Shift+Del</strong> Lift / Ripple</span>
                </div>
              ) : null}
            </>
          )}
        </div>

        {/* Right: Inspector & Export */}
        <aside className="previs-inspector" aria-label="Sequence inspector and exports">
          <div className="call-sheet-tabs" role="tablist" aria-label="Inspector sections">
            {(
              [
                ['clip', copy.previsTabClip],
                ['sequence', copy.previsTabSequence],
                ['markers', copy.previsTabMarkers],
                ['export', copy.previsTabExport],
              ] as const
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={inspectorTab === tabId}
                onClick={() => setInspectorTab(tabId)}
              >
                {label}
              </button>
            ))}
          </div>

          {!activeSeq ? (
            <p className="help">{copy.previsEmptySequenceList}</p>
          ) : inspectorTab === 'clip' ? (
            validMultiSelection.length > 1 ? (
              <div className="previs-inspector-body">
                <p className="project-group-badge">
                  {fill(copy.previsMultiSelectSummary, { count: String(validMultiSelection.length) })}
                </p>
                <p className="help">Drag any selected clip or press , / . to slide all selected clips together.</p>
                <div className="previs-clip-actions">
                  <button
                    type="button"
                    onClick={() => {
                      commitSequence(deleteClipsBatch(activeSeq, validMultiSelection, 'lift'))
                      selectSingleClip(null)
                    }}
                  >
                    {copy.previsClipLiftDelete}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      commitSequence(
                        deleteClipsBatch(activeSeq, validMultiSelection, 'ripple', { respectSyncLock: true }),
                      )
                      selectSingleClip(null)
                    }}
                  >
                    {copy.previsClipRippleDelete}
                  </button>
                </div>
              </div>
            ) : selectedClip ? (
              <div className="previs-inspector-body">
                <div className="ui-prop-item">
                  <span className="ui-prop-label">{copy.previsClipName}</span>
                  <InlineInput
                    key={selectedClip.id}
                    className="ui-inline-title"
                    ariaLabel={copy.previsClipName}
                    placeholder={copy.previsClipName}
                    value={selectedClip.name}
                    onCommit={(next) => {
                      const val = next.trim()
                      if (!val || val === selectedClip.name) return
                      updateSelectedClip((clip) => ({ ...clip, name: val }))
                    }}
                  />
                </div>

                {/* Take / Version Stack (Board <-> Test Footage A/B toggle) */}
                {selectedClip.versions && selectedClip.versions.length > 1 ? (
                  <div className="ui-prop-item">
                    <span className="ui-prop-label">{copy.previsClipVersionsHeading}</span>
                    <div className="previs-version-chips">
                      {selectedClip.versions.map((ver, idx) => (
                        <button
                          key={ver.id}
                          type="button"
                          className="ui-chip-btn"
                          aria-pressed={selectedClip.activeVersionId === ver.id}
                          onClick={() => {
                            const next = switchClipVersion(activeSeq, selectedClip.id, ver.id)
                            commitSequence(next)
                            setStatus(
                              fill(copy.previsVersionSwitchedStatus, {
                                name: selectedClip.name,
                                version: ver.name || `v${idx + 1}`,
                              }),
                            )
                          }}
                        >
                          {`${idx === 0 ? 'v1' : `v${idx + 1}`}: ${ver.name}`}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                <label>
                  {copy.previsClipTrack}
                  <select
                    className="ui-select-pill"
                    value={selectedClip.trackId}
                    onChange={(event) => {
                      const moved = moveClip(activeSeq, selectedClip.id, event.target.value, selectedClip.startSec)
                      commitSequence(moved)
                    }}
                  >
                    {activeSeq.tracks
                      .filter((track) => clipCompatibleWithTrack(selectedClip.kind, track.kind))
                      .map((track) => (
                        <option key={track.id} value={track.id}>
                          {track.name}
                        </option>
                      ))}
                  </select>
                </label>

                <div className="previs-field-row">
                  <label>
                    {copy.previsClipStartSec}
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      key={`${selectedClip.id}:start:${selectedClip.startSec}`}
                      defaultValue={String(Number(selectedClip.startSec.toFixed(2)))}
                      onBlur={(event) => {
                        const val = Number(event.target.value)
                        if (!Number.isFinite(val) || val < 0) return
                        commitSequence(moveClip(activeSeq, selectedClip.id, selectedClip.trackId, val))
                      }}
                    />
                  </label>
                  <label>
                    {copy.previsClipDurationSec}
                    <input
                      type="number"
                      min={0.1}
                      step={0.1}
                      key={`${selectedClip.id}:dur:${selectedClip.durationSec}`}
                      defaultValue={String(Number(selectedClip.durationSec.toFixed(2)))}
                      onBlur={(event) => {
                        const val = Number(event.target.value)
                        if (!Number.isFinite(val) || val <= 0) return
                        commitSequence(
                          rippleTrim
                            ? rippleTrimClipEnd(activeSeq, selectedClip.id, val, { respectSyncLock: true })
                            : trimClipEnd(activeSeq, selectedClip.id, val),
                        )
                      }}
                    />
                  </label>
                </div>

                {selectedClip.kind === 'video' || selectedClip.kind === 'audio' ? (
                  <label>
                    {copy.previsClipSourceInSec}
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      key={`${selectedClip.id}:in:${selectedClip.sourceInSec}`}
                      defaultValue={String(Number(selectedClip.sourceInSec.toFixed(2)))}
                      onBlur={(event) => {
                        const val = Number(event.target.value)
                        if (!Number.isFinite(val) || val < 0) return
                        commitSequence(slipClip(activeSeq, selectedClip.id, val - selectedClip.sourceInSec))
                      }}
                    />
                  </label>
                ) : null}

                <div className="ui-prop-item">
                  <div className="ui-row-between">
                    <span className="ui-prop-label">{copy.previsClipTransIn}</span>
                    <select
                      className="ui-select-pill"
                      aria-label={copy.previsClipTransIn}
                      value={selectedClip.transitionIn?.type ?? 'cut'}
                      onChange={(event) => {
                        const type = event.target.value as PrevisTransitionType
                        updateSelectedClip((clip) => {
                          if (type === 'cut') {
                            const copyClip = { ...clip }
                            delete copyClip.transitionIn
                            return copyClip
                          }
                          return {
                            ...clip,
                            transitionIn: { type, durationSec: clip.transitionIn?.durationSec || 0.5 },
                          }
                        })
                      }}
                    >
                      {previsTransitionTypes.map((type) => (
                        <option key={type} value={type}>
                          {transitionLabel(type)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="ui-prop-item">
                  <span className="ui-prop-label">{copy.previsClipTransOut}</span>
                  <SegmentedControl<PrevisTransitionType>
                    size="sm"
                    ariaLabel={copy.previsClipTransOut}
                    value={selectedClip.transitionOut?.type ?? 'cut'}
                    options={previsTransitionTypes.map((type) => ({
                      value: type,
                      label: transitionLabel(type),
                    }))}
                    onChange={(type) => {
                      updateSelectedClip((clip) => {
                        if (type === 'cut') {
                          const copyClip = { ...clip }
                          delete copyClip.transitionOut
                          return copyClip
                        }
                        return {
                          ...clip,
                          transitionOut: { type, durationSec: clip.transitionOut?.durationSec || 0.5 },
                        }
                      })
                    }}
                  />
                </div>

                {selectedClip.transitionIn || selectedClip.transitionOut ? (
                  <label>
                    {copy.previsClipTransDur}
                    <input
                      type="number"
                      min={0.1}
                      max={5}
                      step={0.1}
                      key={`${selectedClip.id}:trdur:${selectedClip.transitionIn?.durationSec ?? selectedClip.transitionOut?.durationSec ?? 0.5}`}
                      defaultValue={String(
                        selectedClip.transitionIn?.durationSec ?? selectedClip.transitionOut?.durationSec ?? 0.5,
                      )}
                      onBlur={(event) => {
                        const val = Number(event.target.value)
                        if (!Number.isFinite(val) || val <= 0) return
                        updateSelectedClip((clip) => ({
                          ...clip,
                          ...(clip.transitionIn ? { transitionIn: { ...clip.transitionIn, durationSec: val } } : {}),
                          ...(clip.transitionOut ? { transitionOut: { ...clip.transitionOut, durationSec: val } } : {}),
                        }))
                      }}
                    />
                  </label>
                ) : null}

                {selectedClip.kind === 'audio' || selectedClip.kind === 'video' ? (
                  <div className="previs-audio-controls">
                    <div className="previs-field-row">
                      <label>
                        {copy.previsClipVolume}
                        <div className="ui-range-row">
                          <input
                            type="range"
                            min={0}
                            max={2}
                            step={0.05}
                            value={selectedClip.volume ?? 1}
                            onChange={(event) =>
                              updateSelectedClip((clip) => ({ ...clip, volume: Number(event.target.value) }))
                            }
                          />
                          <span className="ui-range-val">{`${Math.round((selectedClip.volume ?? 1) * 100)}%`}</span>
                        </div>
                      </label>
                      <SwitchControl
                        checked={Boolean(selectedClip.muted)}
                        label={copy.previsClipMuted}
                        onChange={(next) => updateSelectedClip((clip) => ({ ...clip, muted: next }))}
                      />
                    </div>
                    <div className="previs-bin-io-row">
                      {selectedClip.mediaHash ? (
                        <button type="button" onClick={() => void handleNormalizeSelectedClip()}>
                          {copy.previsNormalizeAudioAction}
                        </button>
                      ) : null}
                      {selectedClip.kind === 'video' && selectedClip.mediaHash && selectedClip.hasAudio !== false ? (
                        <button type="button" onClick={handleDetachAudio}>
                          {copy.previsDetachAudioAction}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {selectedClip.kind === 'slate' ? (
                  <div className="ui-prop-item">
                    <span className="ui-prop-label">{copy.previsClipSlateText}</span>
                    <InlineInput
                      key={`${selectedClip.id}:slate`}
                      ariaLabel={copy.previsClipSlateText}
                      placeholder={copy.previsClipSlateText}
                      value={selectedClip.slateText ?? selectedClip.name}
                      onCommit={(next) =>
                        updateSelectedClip((clip) => ({ ...clip, slateText: next }))
                      }
                    />
                  </div>
                ) : null}

                {/* Framing & Retiming disclosure keeps primary inspector clean */}
                {selectedClip.kind !== 'audio' ? (
                  <details className="previs-inspector-details">
                    <summary>{`${copy.previsClipFitMode} & ${copy.previsClipSpeed}`}</summary>
                    <div className="previs-inspector-body">
                      <div className="ui-prop-item">
                        <span className="ui-prop-label">{copy.previsClipFitMode}</span>
                        <SegmentedControl<PrevisClipFit>
                          size="sm"
                          ariaLabel={copy.previsClipFitMode}
                          value={selectedClip.fit ?? 'contain'}
                          options={previsClipFits.map((fit) => ({
                            value: fit,
                            label: fit === 'contain' ? 'Fit' : 'Fill',
                          }))}
                          onChange={(fit) => updateSelectedClip((clip) => ({ ...clip, fit }))}
                        />
                      </div>

                      <div className="previs-bin-io-row">
                        <button
                          type="button"
                          onClick={() =>
                            updateSelectedClip((clip) => ({
                              ...clip,
                              rotation: (((clip.rotation ?? 0) + 90) % 360) as PrevisClipRotation,
                            }))
                          }
                        >
                          {`${copy.previsClipRotation} (${selectedClip.rotation ?? 0}°)`}
                        </button>
                        <button
                          type="button"
                          aria-pressed={Boolean(selectedClip.flipH)}
                          onClick={() => updateSelectedClip((clip) => ({ ...clip, flipH: !clip.flipH }))}
                        >
                          {copy.previsClipFlipH}
                        </button>
                      </div>

                      <div className="previs-field-row">
                        <label>
                          {copy.previsClipOpacity}
                          <div className="ui-range-row">
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.05}
                              value={selectedClip.opacity ?? 1}
                              onChange={(event) =>
                                updateSelectedClip((clip) => ({ ...clip, opacity: Number(event.target.value) }))
                              }
                            />
                            <span className="ui-range-val">{`${Math.round((selectedClip.opacity ?? 1) * 100)}%`}</span>
                          </div>
                        </label>
                        <label>
                          {copy.previsClipScale}
                          <div className="ui-range-row">
                            <input
                              type="range"
                              min={0.25}
                              max={2.5}
                              step={0.05}
                              value={selectedClip.scale ?? 1}
                              onChange={(event) =>
                                updateSelectedClip((clip) => ({ ...clip, scale: Number(event.target.value) }))
                              }
                            />
                            <span className="ui-range-val">{`${Math.round((selectedClip.scale ?? 1) * 100)}%`}</span>
                          </div>
                        </label>
                      </div>

                      <div className="previs-field-row">
                        <label>
                          {copy.previsClipPanX}
                          <div className="ui-range-row">
                            <input
                              type="range"
                              min={-1}
                              max={1}
                              step={0.05}
                              value={selectedClip.panX ?? 0}
                              onChange={(event) =>
                                updateSelectedClip((clip) => ({ ...clip, panX: Number(event.target.value) }))
                              }
                            />
                            <span className="ui-range-val">{`${Math.round((selectedClip.panX ?? 0) * 100)}%`}</span>
                          </div>
                        </label>
                        <label>
                          {copy.previsClipPanY}
                          <div className="ui-range-row">
                            <input
                              type="range"
                              min={-1}
                              max={1}
                              step={0.05}
                              value={selectedClip.panY ?? 0}
                              onChange={(event) =>
                                updateSelectedClip((clip) => ({ ...clip, panY: Number(event.target.value) }))
                              }
                            />
                            <span className="ui-range-val">{`${Math.round((selectedClip.panY ?? 0) * 100)}%`}</span>
                          </div>
                        </label>
                      </div>

                      {selectedClip.kind === 'video' ? (
                        <>
                          <label>
                            {`${copy.previsClipSpeed} (${Math.round((selectedClip.speed ?? 1) * 100)}%)`}
                            <div className="previs-version-chips">
                              {SPEED_PRESETS.map((rate) => (
                                <button
                                  key={rate}
                                  type="button"
                                  className="ui-chip-btn"
                                  aria-pressed={!selectedClip.freezeFrame && Math.abs((selectedClip.speed ?? 1) - rate) < 0.01}
                                  onClick={() =>
                                    updateSelectedClip((clip) => ({ ...clip, speed: rate, freezeFrame: false }))
                                  }
                                >
                                  {`${Math.round(rate * 100)}%`}
                                </button>
                              ))}
                            </div>
                          </label>
                          <SwitchControl
                            checked={Boolean(selectedClip.freezeFrame)}
                            label={copy.previsClipFreezeToggle}
                            onChange={(next) => updateSelectedClip((clip) => ({ ...clip, freezeFrame: next }))}
                          />
                        </>
                      ) : null}
                    </div>
                  </details>
                ) : null}

                {/* Camera / Lens / Take / Source FPS metadata for test footage */}
                {selectedClip.kind === 'video' || selectedClip.kind === 'image' ? (
                  <details className="previs-inspector-details">
                    <summary>{copy.previsClipTechMetaHeading}</summary>
                    <div className="previs-inspector-body">
                      <div className="previs-field-row">
                        <div className="ui-prop-item">
                          <span className="ui-prop-label">{copy.previsClipCamera}</span>
                          <InlineInput
                            key={`${selectedClip.id}:cam`}
                            ariaLabel={copy.previsClipCamera}
                            placeholder="A-Cam"
                            value={selectedClip.camera ?? ''}
                            onCommit={(next) => {
                              const val = next.trim()
                              updateSelectedClip((clip) => {
                                const updated = { ...clip }
                                if (val) updated.camera = val
                                else delete updated.camera
                                return updated
                              })
                            }}
                          />
                        </div>
                        <div className="ui-prop-item">
                          <span className="ui-prop-label">{copy.previsClipLens}</span>
                          <InlineInput
                            key={`${selectedClip.id}:lens`}
                            ariaLabel={copy.previsClipLens}
                            placeholder="35mm"
                            value={selectedClip.lens ?? ''}
                            onCommit={(next) => {
                              const val = next.trim()
                              updateSelectedClip((clip) => {
                                const updated = { ...clip }
                                if (val) updated.lens = val
                                else delete updated.lens
                                return updated
                              })
                            }}
                          />
                        </div>
                      </div>
                      <div className="previs-field-row">
                        <div className="ui-prop-item">
                          <span className="ui-prop-label">{copy.previsClipTake}</span>
                          <InlineInput
                            key={`${selectedClip.id}:take`}
                            ariaLabel={copy.previsClipTake}
                            placeholder="Tk 3"
                            value={selectedClip.take ?? ''}
                            onCommit={(next) => {
                              const val = next.trim()
                              updateSelectedClip((clip) => {
                                const updated = { ...clip }
                                if (val) updated.take = val
                                else delete updated.take
                                return updated
                              })
                            }}
                          />
                        </div>
                        <label>
                          {copy.previsClipSourceFps}
                          <input
                            type="number"
                            min={1}
                            max={240}
                            step={1}
                            key={`${selectedClip.id}:srcfps:${selectedClip.sourceFps ?? ''}`}
                            defaultValue={selectedClip.sourceFps ? String(selectedClip.sourceFps) : ''}
                            placeholder="60"
                            onBlur={(event) => {
                              const val = Number(event.target.value)
                              updateSelectedClip((clip) => {
                                const updated = { ...clip }
                                if (Number.isFinite(val) && val > 0 && val <= 240) updated.sourceFps = val
                                else delete updated.sourceFps
                                return updated
                              })
                            }}
                          />
                        </label>
                      </div>
                      {selectedClip.kind === 'video' && selectedClip.sourceFps && selectedClip.sourceFps !== activeSeq.fps ? (
                        <button
                          type="button"
                          onClick={() => {
                            const conformSpeed = Number(
                              Math.max(0.1, Math.min(8, activeSeq.fps / selectedClip.sourceFps!)).toFixed(2),
                            )
                            updateSelectedClip((clip) => ({ ...clip, speed: conformSpeed, freezeFrame: false }))
                            setStatus(
                              `Conformed ${selectedClip.sourceFps}fps take to ${activeSeq.fps}fps (${Math.round(conformSpeed * 100)}% speed).`,
                            )
                          }}
                        >
                          {`${copy.previsClipConformFps} (${Math.round((activeSeq.fps / selectedClip.sourceFps) * 100)}%)`}
                        </button>
                      ) : null}
                    </div>
                  </details>
                ) : null}

                {scenes.length > 0 ? (
                  <label>
                    {copy.previsClipScene}
                    <select
                      className="ui-select-pill"
                      value={selectedClip.sceneId ?? ''}
                      onChange={(event) => {
                        const val = event.target.value
                        updateSelectedClip((clip) => {
                          const next = { ...clip }
                          if (val) next.sceneId = val
                          else delete next.sceneId
                          return next
                        })
                      }}
                    >
                      <option value="">{copy.noScene}</option>
                      {scenes.map((scene) => (
                        <option key={scene.id} value={scene.id}>
                          {`${scene.number} · ${scene.heading}`}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}

                <div className="previs-field-row">
                  <div className="ui-prop-item">
                    <span className="ui-prop-label">{copy.previsClipShotNumber}</span>
                    <InlineInput
                      key={`${selectedClip.id}:shot`}
                      ariaLabel={copy.previsClipShotNumber}
                      placeholder={copy.previsClipShotNumber}
                      value={selectedClip.shotNumber ?? ''}
                      onCommit={(next) => {
                        const val = next.trim()
                        updateSelectedClip((clip) => {
                          const updated = { ...clip }
                          if (val) updated.shotNumber = val
                          else delete updated.shotNumber
                          return updated
                        })
                      }}
                    />
                  </div>
                  <label>
                    {copy.previsClipShotSize}
                    <select
                      className="ui-select-pill"
                      value={selectedClip.shotSize ?? ''}
                      onChange={(event) => {
                        const val = event.target.value
                        updateSelectedClip((clip) => {
                          const next = { ...clip }
                          if (val) next.shotSize = val
                          else delete next.shotSize
                          return next
                        })
                      }}
                    >
                      <option value="">—</option>
                      {shotSizes.map((size) => (
                        <option key={size} value={size}>
                          {size}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="ui-prop-item">
                  <span className="ui-prop-label">{copy.previsClipNotes}</span>
                  <InlineTextarea
                    key={`${selectedClip.id}:notes`}
                    rows={2}
                    ariaLabel={copy.previsClipNotes}
                    placeholder={copy.previsClipNotes}
                    value={selectedClip.notes}
                    onCommit={(next) =>
                      updateSelectedClip((clip) => ({ ...clip, notes: next }))
                    }
                  />
                </div>

                <div className="previs-clip-actions">
                  <button
                    type="button"
                    onClick={() => {
                      const res = duplicateClip(activeSeq, selectedClip.id)
                      commitSequence(res.sequence)
                      if (res.duplicateId) selectSingleClip(res.duplicateId)
                    }}
                  >
                    {copy.previsClipDuplicate}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      commitSequence(deleteClip(activeSeq, selectedClip.id, 'lift'))
                      selectSingleClip(null)
                    }}
                  >
                    {copy.previsClipLiftDelete}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      commitSequence(deleteClip(activeSeq, selectedClip.id, 'ripple', { respectSyncLock: true }))
                      selectSingleClip(null)
                    }}
                  >
                    {copy.previsClipRippleDelete}
                  </button>
                </div>
              </div>
            ) : (
              <p className="help">{copy.previsSelectClipHint}</p>
            )
          ) : inspectorTab === 'sequence' ? (
            <div className="previs-inspector-body">
              <div className="ui-prop-item">
                <span className="ui-prop-label">{copy.previsNewSequenceName}</span>
                <InlineInput
                  key={activeSeq.id}
                  className="ui-inline-title"
                  ariaLabel={copy.previsNewSequenceName}
                  value={activeSeq.name}
                  onCommit={(next) => {
                    const val = next.trim()
                    if (!val || val === activeSeq.name) return
                    commitSequence({ ...activeSeq, name: val })
                  }}
                />
              </div>
              <label>
                {copy.previsSeqFps}
                <select
                  className="ui-select-pill"
                  value={String(activeSeq.fps)}
                  onChange={(event) =>
                    commitSequence({ ...activeSeq, fps: Number(event.target.value) as PrevisFramerate })
                  }
                >
                  {previsFramerates.map((fps) => (
                    <option key={fps} value={String(fps)}>
                      {`${fps} fps`}
                    </option>
                  ))}
                </select>
              </label>
              <div className="ui-prop-item">
                <span className="ui-prop-label">{copy.previsSeqResolution}</span>
                <SegmentedControl<PrevisResolution>
                  size="sm"
                  ariaLabel={copy.previsSeqResolution}
                  value={activeSeq.resolution}
                  options={previsResolutions.map((res) => ({
                    value: res,
                    label: resolutionShortLabel(res),
                    title: res,
                  }))}
                  onChange={(res) => commitSequence({ ...activeSeq, resolution: res })}
                />
              </div>
              <div className="ui-prop-item">
                <span className="ui-prop-label">{copy.previsSeqAspect}</span>
                <SegmentedControl<AspectRatio>
                  size="sm"
                  ariaLabel={copy.previsSeqAspect}
                  value={activeSeq.aspectRatio}
                  options={aspectRatios.map((ratio) => ({
                    value: ratio,
                    label: ratio,
                  }))}
                  onChange={(ratio) => commitSequence({ ...activeSeq, aspectRatio: ratio })}
                />
              </div>
              <div className="ui-prop-item">
                <span className="ui-prop-label">{copy.previsSeqStartTc}</span>
                <div className="ui-row-flex">
                  <input
                    type="number"
                    min={0}
                    step={60}
                    aria-label={copy.previsSeqStartTc}
                    key={`${activeSeq.id}:tc:${activeSeq.startTimecodeSec}`}
                    defaultValue={String(activeSeq.startTimecodeSec)}
                    onBlur={(event) => {
                      const val = Number(event.target.value)
                      if (!Number.isFinite(val) || val < 0) return
                      commitSequence({ ...activeSeq, startTimecodeSec: val })
                    }}
                  />
                  <div className="ui-chip-bar" role="group" aria-label="Start timecode presets">
                    <button
                      type="button"
                      className="ui-chip-btn"
                      aria-pressed={activeSeq.startTimecodeSec === 0}
                      title="00:00:00:00"
                      onClick={() => commitSequence({ ...activeSeq, startTimecodeSec: 0 })}
                    >
                      00:00
                    </button>
                    <button
                      type="button"
                      className="ui-chip-btn"
                      aria-pressed={activeSeq.startTimecodeSec === 3600}
                      title="01:00:00:00"
                      onClick={() => commitSequence({ ...activeSeq, startTimecodeSec: 3600 })}
                    >
                      01:00
                    </button>
                  </div>
                </div>
              </div>
              <div className="ui-prop-item">
                <span className="ui-prop-label">{copy.previsSeqNotes}</span>
                <InlineTextarea
                  key={`${activeSeq.id}:seqnotes`}
                  rows={3}
                  ariaLabel={copy.previsSeqNotes}
                  placeholder={copy.previsSeqNotes}
                  value={activeSeq.notes ?? ''}
                  onCommit={(next) => commitSequence({ ...activeSeq, notes: next })}
                />
              </div>
            </div>
          ) : inspectorTab === 'markers' ? (
            <div className="previs-inspector-body">
              <form
                className="ui-quick-add"
                onSubmit={(event) => {
                  event.preventDefault()
                  handleQuickMarker()
                }}
              >
                <label htmlFor={markerLabelId} className="sr-only">
                  {copy.previsMarkerLabel}
                </label>
                <input
                  id={markerLabelId}
                  type="text"
                  value={markerLabel}
                  placeholder="VFX plate handoff"
                  onChange={(event) => setMarkerLabel(event.target.value)}
                />
                <label htmlFor={markerNotesId} className="sr-only">
                  {copy.previsMarkerNotes}
                </label>
                <input
                  id={markerNotesId}
                  type="text"
                  value={markerNotes}
                  placeholder="Match 35mm crane arc"
                  onChange={(event) => setMarkerNotes(event.target.value)}
                />
                <button type="submit" className="primary">
                  {copy.previsMarkerAddAction}
                </button>
              </form>
              {activeSeq.markers.length > 0 ? (
                <button
                  type="button"
                  disabled={exportingNle}
                  onClick={() => void runNleExport('spotting')}
                >
                  {copy.previsExportSpottingCsv}
                </button>
              ) : null}
              {activeSeq.markers.length === 0 ? (
                <p className="help">{copy.previsMarkersEmpty}</p>
              ) : (
                <ul className="previs-marker-list">
                  {activeSeq.markers.map((marker) => (
                    <li key={marker.id} className="previs-marker-row">
                      <button
                        type="button"
                        className="previs-marker-jump"
                        onClick={() => seekTo(marker.timeSec)}
                      >
                        <span className="previs-tc-chip">
                          {formatSmpteTimecode(marker.timeSec, activeSeq.fps, activeSeq.startTimecodeSec)}
                        </span>
                        <span>{marker.label}</span>
                      </button>
                      {marker.notes ? <p className="help">{marker.notes}</p> : null}
                      <button
                        type="button"
                        aria-label={`Remove marker ${marker.label}`}
                        onClick={() =>
                          commitSequence({
                            ...activeSeq,
                            markers: activeSeq.markers.filter((item) => item.id !== marker.id),
                          })
                        }
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div className="previs-inspector-body">
              <div className="ui-prop-item">
                <span className="ui-prop-label">{copy.previsExportRangeScope}</span>
                <SegmentedControl<ExportRangeScope>
                  size="sm"
                  ariaLabel={copy.previsExportRangeScope}
                  value={exportRangeScope}
                  options={[
                    { value: 'full', label: copy.previsExportScopeFull },
                    { value: 'inout', label: copy.previsExportScopeInOut, disabled: !activeInOut },
                  ]}
                  onChange={setExportRangeScope}
                />
              </div>

              <section className="previs-export-group">
                <h3>{copy.previsExportNleHeading}</h3>
                <p className="help">{copy.previsExportNleHelp}</p>
                <div className="previs-export-buttons">
                  <button
                    type="button"
                    className="primary"
                    disabled={exportingNle}
                    onClick={() => void runNleExport('bundle')}
                  >
                    {copy.previsExportBundleZip}
                  </button>
                  <button
                    type="button"
                    disabled={exportingNle}
                    onClick={() => void runNleExport('timelines')}
                  >
                    {copy.previsExportTimelinesZip}
                  </button>
                  <button type="button" disabled={exportingNle} onClick={() => void runNleExport('fcpxml')}>
                    {copy.previsExportFcpxml}
                  </button>
                  <button type="button" disabled={exportingNle} onClick={() => void runNleExport('premiere')}>
                    {copy.previsExportPremiereXml}
                  </button>
                  <button type="button" disabled={exportingNle} onClick={() => void runNleExport('otio')}>
                    {copy.previsExportOtio}
                  </button>
                  <button type="button" disabled={exportingNle} onClick={() => void runNleExport('edl')}>
                    {copy.previsExportEdl}
                  </button>
                  <label className="previs-otio-import-btn">
                    <span>{copy.previsSyncOtio}</span>
                    <input
                      type="file"
                      accept=".otio,application/json"
                      onChange={(event) => void onSyncOtioTimingFile(event)}
                    />
                  </label>
                </div>
              </section>

              <section className="previs-export-group">
                <h3>{copy.previsExportVideoHeading}</h3>
                <p className="help">{copy.previsExportVideoHelp}</p>
                <div className="ui-prop-item">
                  <span className="ui-prop-label">{copy.previsVideoFormat}</span>
                  <SegmentedControl<ScreeningVideoFormat>
                    size="sm"
                    ariaLabel={copy.previsVideoFormat}
                    value={videoFormat}
                    options={[
                      { value: 'auto', label: copy.previsVideoFormatAuto },
                      { value: 'mp4', label: copy.previsVideoFormatMp4, disabled: !videoCaps.mp4Mime },
                      { value: 'webm', label: copy.previsVideoFormatWebm, disabled: !videoCaps.webmMime },
                    ]}
                    onChange={setVideoFormat}
                  />
                </div>
                <div className="ui-prop-item">
                  <span className="ui-prop-label">{copy.previsVideoResolution}</span>
                  <SegmentedControl<PrevisResolution>
                    size="sm"
                    ariaLabel={copy.previsVideoResolution}
                    value={videoResolution}
                    options={[
                      { value: '1280x720', label: '720p', title: '1280x720' },
                      { value: '1920x1080', label: '1080p', title: '1920x1080' },
                    ]}
                    onChange={setVideoResolution}
                  />
                </div>
                <SwitchControl
                  checked={videoIncludeSlate}
                  label={copy.previsVideoIncludeSlate}
                  onChange={setVideoIncludeSlate}
                />
                <SwitchControl
                  checked={videoIncludeBurnIn}
                  label={copy.previsVideoIncludeBurnIn}
                  onChange={setVideoIncludeBurnIn}
                />
                <SwitchControl
                  checked={videoIncludeAudio}
                  label={copy.previsVideoIncludeAudio}
                  onChange={setVideoIncludeAudio}
                />
                <div className="previs-export-buttons">
                  <button
                    type="button"
                    className="primary"
                    disabled={exportingVideo || activeSeq.clips.length === 0 || !videoCaps.supported}
                    onClick={() => void runScreeningVideoExport()}
                  >
                    {exportingVideo
                      ? fill(copy.previsVideoRendering, { pct: String(exportProgress) })
                      : copy.previsVideoExportAction}
                  </button>
                  {exportingVideo ? (
                    <button type="button" onClick={() => renderAbortRef.current?.abort()}>
                      {copy.previsVideoCancelAction}
                    </button>
                  ) : null}
                </div>
              </section>
            </div>
          )}
        </aside>
      </div>

      {/* Bottom: Multi-Track Nonlinear Timeline */}
      {activeSeq ? (
        <section className="previs-timeline-shell" aria-label="Nonlinear timeline">
          <div className="previs-timeline-controls">
            <button
              type="button"
              onClick={() => commitSequence(addTrackToSequence(activeSeq, 'video'))}
            >
              {copy.previsAddVideoTrack}
            </button>
            <button
              type="button"
              onClick={() => commitSequence(addTrackToSequence(activeSeq, 'audio'))}
            >
              {copy.previsAddAudioTrack}
            </button>

            {/* Timeline In/Out range controls */}
            <div className="previs-range-actions">
              <button type="button" onClick={handleMarkTimelineIn}>
                {copy.previsMarkIn}
              </button>
              <button type="button" onClick={handleMarkTimelineOut}>
                {copy.previsMarkOut}
              </button>
              {activeInOut ? (
                <>
                  <button type="button" onClick={() => togglePlay(1, false, activeInOut)}>
                    {copy.previsPlayInOut}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      commitSequence(deleteRange(activeSeq, activeInOut.inSec, activeInOut.outSec, 'lift'))
                      selectSingleClip(null)
                    }}
                  >
                    {copy.previsLiftRange}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      commitSequence(deleteRange(activeSeq, activeInOut.inSec, activeInOut.outSec, 'ripple'))
                      selectSingleClip(null)
                    }}
                  >
                    {copy.previsRippleRange}
                  </button>
                  <button type="button" onClick={handleClearTimelineInOut}>
                    {copy.previsClearInOut}
                  </button>
                </>
              ) : null}
            </div>

            <label className="previs-scrubber-range">
              <span>{copy.previsScrubPlayhead}</span>
              <input
                type="range"
                min={0}
                max={Math.max(1, timelineSpanSec)}
                step={oneFrameSec(activeSeq.fps)}
                value={clampedPlayhead}
                aria-label={copy.previsScrubPlayhead}
                onChange={(event) => seekTo(Number(event.target.value))}
              />
            </label>
            <div className="previs-zoom-control ui-range-row">
              <span className="ui-inline-label-muted">{copy.previsZoomLabel}</span>
              <button
                type="button"
                className="ui-stepper-btn"
                aria-label="Zoom out timeline"
                disabled={zoom <= 1}
                onClick={() => setZoom((current) => Math.max(1, Math.round((current - 0.5) * 10) / 10))}
              >
                −
              </button>
              <input
                type="range"
                min={1}
                max={6}
                step={0.5}
                value={zoom}
                aria-label={copy.previsZoomLabel}
                onChange={(event) => setZoom(Number(event.target.value))}
              />
              <button
                type="button"
                className="ui-stepper-btn"
                aria-label="Zoom in timeline"
                disabled={zoom >= 6}
                onClick={() => setZoom((current) => Math.min(6, Math.round((current + 0.5) * 10) / 10))}
              >
                +
              </button>
              <button type="button" className="ui-chip-btn" onClick={() => setZoom(1)}>
                {copy.previsFitZoomAction}
              </button>
              <span className="ui-range-val">{`${Math.round(zoom * 100)}%`}</span>
            </div>
          </div>

          {/* Live Drag / Trim / Slip HUD */}
          {dragHudText ? (
            <div className="previs-drag-hud" role="status" aria-live="polite">
              {dragHudText}
            </div>
          ) : null}

          {/* Scene Runtime vs. Script Estimate Navigation Strip */}
          {sceneSummary.length > 0 ? (
            <div className="previs-scene-strip" aria-label="Scene runtime comparison">
              {sceneSummary.map((entry) => {
                const over = entry.cutDurationSec > entry.scriptEstimateSec * 1.15
                return (
                  <button
                    key={entry.sceneId}
                    type="button"
                    className="previs-scene-chip"
                    data-over={over ? 'true' : 'false'}
                    title={`${entry.heading} — Cut ${entry.cutDurationSec}s vs Script est ${entry.scriptEstimateSec}s`}
                    onClick={() => seekTo(entry.firstStartSec)}
                  >
                    <strong>{`Sc ${entry.sceneNumber}`}</strong>
                    <span>{`${Math.round(entry.cutDurationSec)}s / ~${entry.scriptEstimateSec}s`}</span>
                  </button>
                )
              })}
            </div>
          ) : null}

          <div className="previs-timeline-scroll">
            <div className="previs-timeline-grid">
              {/* Timecode ruler row */}
              <div className="previs-ruler-corner">
                <span>TC</span>
              </div>
              <div className="previs-ruler-viewport">
                <div
                  className="previs-ruler-bar"
                  style={{ width: `${zoom * 100}%` }}
                  onPointerDown={seekFromRulerPointer}
                >
                  {activeInOut ? (
                    <div
                      className="previs-ruler-inout"
                      style={{
                        left: `${(activeInOut.inSec / timelineSpanSec) * 100}%`,
                        width: `${Math.max(0.5, ((activeInOut.outSec - activeInOut.inSec) / timelineSpanSec) * 100)}%`,
                      }}
                      aria-hidden="true"
                    />
                  ) : null}
                  {rulerTicks.map((sec) => (
                    <span
                      key={sec}
                      className="previs-ruler-tick"
                      style={{ left: `${(sec / timelineSpanSec) * 100}%` }}
                    >
                      {formatSmpteTimecode(sec, activeSeq.fps, activeSeq.startTimecodeSec)}
                    </span>
                  ))}
                  {activeSeq.markers.map((marker) => (
                    <button
                      key={marker.id}
                      type="button"
                      className="previs-ruler-marker"
                      style={{ left: `${(marker.timeSec / timelineSpanSec) * 100}%` }}
                      title={`${marker.label}${marker.notes ? ` — ${marker.notes}` : ''}`}
                      aria-label={`Jump to marker ${marker.label}`}
                      onClick={(event) => {
                        event.stopPropagation()
                        seekTo(marker.timeSec)
                      }}
                    >
                      ◆
                    </button>
                  ))}
                  <div
                    className="previs-playhead-cap"
                    style={{ left: `${playheadPercent}%` }}
                    aria-hidden="true"
                  />
                </div>
              </div>

              {/* Track rows */}
              {orderedTracks.map((track) => {
                const trackClips = activeSeq.clips
                  .filter((clip) => clip.trackId === track.id)
                  .sort((a, b) => a.startSec - b.startSec)
                const syncLocked = isTrackSyncLocked(track)
                return (
                  <div key={track.id} className="previs-track-row" data-kind={track.kind}>
                    <div className="previs-track-header">
                      <span className="previs-track-name">{track.name}</span>
                      <div className="previs-track-toggles">
                        <button
                          type="button"
                          aria-pressed={track.muted}
                          aria-label={`${copy.previsTrackMute} ${track.name}`}
                          onClick={() => updateTrack(track.id, (t) => ({ ...t, muted: !t.muted }))}
                        >
                          M
                        </button>
                        <button
                          type="button"
                          aria-pressed={track.solo}
                          aria-label={`${copy.previsTrackSolo} ${track.name}`}
                          onClick={() => updateTrack(track.id, (t) => ({ ...t, solo: !t.solo }))}
                        >
                          S
                        </button>
                        <button
                          type="button"
                          aria-pressed={track.locked}
                          aria-label={`${copy.previsTrackLock} ${track.name}`}
                          onClick={() => updateTrack(track.id, (t) => ({ ...t, locked: !t.locked }))}
                        >
                          L
                        </button>
                        <button
                          type="button"
                          aria-pressed={syncLocked}
                          aria-label={`${copy.previsTrackSyncLock} ${track.name}`}
                          title={copy.previsTrackSyncLock}
                          onClick={() => updateTrack(track.id, (t) => ({ ...t, syncLock: !isTrackSyncLocked(t) }))}
                        >
                          ⇅
                        </button>
                        <button
                          type="button"
                          aria-label={`${copy.previsTrackCloseGaps} ${track.name}`}
                          title={copy.previsTrackCloseGaps}
                          onClick={() => commitSequence(closeTrackGaps(activeSeq, track.id))}
                        >
                          ⇥
                        </button>
                        {activeSeq.tracks.length > 1 ? (
                          <button
                            type="button"
                            aria-label={`${copy.previsTrackRemove} ${track.name}`}
                            onClick={() => commitSequence(removeTrackFromSequence(activeSeq, track.id))}
                          >
                            ×
                          </button>
                        ) : null}
                      </div>
                    </div>

                    <div className="previs-track-lane-viewport">
                      <div
                        className="previs-track-lane"
                        data-track-id={track.id}
                        data-locked={track.locked ? 'true' : 'false'}
                        data-muted={track.muted ? 'true' : 'false'}
                        style={{ width: `${zoom * 100}%` }}
                        onDragOver={(event) => {
                          if (!track.locked && event.dataTransfer.types.includes(BIN_DRAG_MIME)) {
                            event.preventDefault()
                            event.dataTransfer.dropEffect = 'copy'
                          }
                        }}
                        onDrop={(event) => handleLaneDrop(event, track)}
                        onClick={() => selectSingleClip(null)}
                      >
                        <div
                          className="previs-playhead-line"
                          style={{ left: `${playheadPercent}%` }}
                          aria-hidden="true"
                        />
                        {trackClips.map((clip) => {
                          const leftPct = (clip.startSec / timelineSpanSec) * 100
                          const widthPct = Math.max(1.2, (clip.durationSec / timelineSpanSec) * 100)
                          const isSelected = validMultiSelection.includes(clip.id)
                          const linkedScene = clip.sceneId ? sceneById.get(clip.sceneId) : undefined
                          const waveform =
                            clip.kind === 'audio' && clip.mediaHash ? waveformsByHash[clip.mediaHash] : undefined
                          const speed = clipPlaybackSpeed(clip)
                          const badge = clip.freezeFrame
                            ? 'HOLD'
                            : Math.abs(speed - 1) > 0.01
                              ? `${Math.round(speed * 100)}%`
                              : clip.versions && clip.versions.length > 1
                                ? `v${Math.max(1, clip.versions.findIndex((v) => v.id === clip.activeVersionId) + 1)}`
                                : null
                          return (
                            <div
                              key={clip.id}
                              className="previs-clip"
                              data-kind={clip.kind}
                              data-selected={isSelected ? 'true' : 'false'}
                              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                              onClick={(event) => {
                                event.stopPropagation()
                                if (event.shiftKey || event.ctrlKey || event.metaKey) return
                                selectSingleClip(clip.id)
                                setInspectorTab('clip')
                              }}
                            >
                              {waveform ? (
                                <span className="previs-clip-waveform" aria-hidden="true">
                                  {waveform.map((amp, i) => (
                                    <span
                                      key={i}
                                      className="previs-wave-bar"
                                      style={{ height: `${Math.round(amp * 100)}%` }}
                                    />
                                  ))}
                                </span>
                              ) : null}
                              <button
                                type="button"
                                className="previs-trim-handle previs-trim-start"
                                aria-label={`Trim start of ${clip.name}`}
                                onPointerDown={(event) => startClipDrag(event, clip, 'trim-start')}
                              />
                              <button
                                type="button"
                                className="previs-clip-body"
                                title={`${clip.name} (${track.name}, ${formatSmpteTimecode(clip.durationSec, activeSeq.fps, 0)})`}
                                onPointerDown={(event) => startClipDrag(event, clip, 'move')}
                              >
                                <span className="previs-clip-title">
                                  {clip.transitionIn ? <span aria-hidden="true">{'◐ '}</span> : null}
                                  {linkedScene ? `Sc ${linkedScene.number} · ` : ''}
                                  {clip.name}
                                  {badge ? ` [${badge}]` : ''}
                                  {clip.transitionOut ? <span aria-hidden="true">{' ◑'}</span> : null}
                                </span>
                                <span className="previs-clip-dur">
                                  {formatSmpteTimecode(clip.durationSec, activeSeq.fps, 0).slice(3)}
                                </span>
                              </button>
                              <button
                                type="button"
                                className="previs-trim-handle previs-trim-end"
                                aria-label={`Trim end of ${clip.name}`}
                                onPointerDown={(event) => startClipDrag(event, clip, 'trim-end')}
                              />
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </section>
      ) : null}
    </section>
  )
}

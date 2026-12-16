import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  aspectRatios,
  formatFeetFrames,
  newId,
  previsFramerates,
  previsResolutions,
  previsTransitionTypes,
  shotSizes,
  type AspectRatio,
  type AtomicCommand,
  type Command,
  type PrevisClip,
  type PrevisClipKind,
  type PrevisFramerate,
  type PrevisResolution,
  type PrevisSequence,
  type PrevisTrack,
  type PrevisTransitionType,
  type Project,
} from '../model'
import { getMedia } from '../store/db'
import {
  exportFcpxml,
  exportOtio,
  exportPremiereXml,
  exportPrevisEdl,
  saveFcpxmlFile,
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
  closeTrackGaps,
  collectSnapTargets,
  createDefaultPrevisSequence,
  deleteClip,
  duplicateClip,
  formatSmpteTimecode,
  importStoryboardToSequence,
  isTrackActive,
  moveClip,
  nextCutPoint,
  oneFrameSec,
  razorAtPlayhead,
  removeTrackFromSequence,
  sequenceDurationSec,
  snapToFrame,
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
  type ScreeningVideoFormat,
} from '../visual/previs-video-export'
import { copy, fill } from './copy'
import { MediaThumb } from './media'
import { storeMediaFile } from './media-store'
import { setExporting as markExporting } from './update'

type InspectorTab = 'clip' | 'sequence' | 'markers' | 'export'

interface DragState {
  clipId: string
  mode: 'move' | 'trim-start' | 'trim-end'
  originClientX: number
  laneWidth: number
  spanSec: number
  initialStartSec: number
  initialDurationSec: number
  initialTrackId: string
  preview: PrevisSequence
}

export function PrevisEditor({
  project,
  onCommand,
}: {
  project: Project | undefined
  onCommand: (command: Command) => void
}) {
  const [activeSeqId, setActiveSeqId] = useState('')
  const [newSeqName, setNewSeqName] = useState('')
  const [importBoardId, setImportBoardId] = useState('')
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null)
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('clip')
  const [status, setStatus] = useState('')

  // Playback & timeline UI state
  const [playing, setPlaying] = useState(false)
  const [playheadSec, setPlayheadSec] = useState(0)
  const [loop, setLoop] = useState(false)
  const [snapEnabled, setSnapEnabled] = useState(true)
  const [showBurnIn, setShowBurnIn] = useState(true)
  const [zoom, setZoom] = useState(1)
  const [mediaRevision, setMediaRevision] = useState(0)
  const [dragState, setDragState] = useState<DragState | null>(null)

  // Quick pre-vis capture state (keeps field capture parity)
  const [captureTitle, setCaptureTitle] = useState('')
  const [captureSceneId, setCaptureSceneId] = useState('')
  const [captureMediaHash, setCaptureMediaHash] = useState<string | null>(null)
  const [captureMediaCmd, setCaptureMediaCmd] = useState<AtomicCommand | null>(null)

  // Marker form state
  const [markerLabel, setMarkerLabel] = useState('')
  const [markerNotes, setMarkerNotes] = useState('')

  // Screening video export options
  const [videoFormat, setVideoFormat] = useState<ScreeningVideoFormat>('auto')
  const [videoResolution, setVideoResolution] = useState<PrevisResolution>('1280x720')
  const [videoIncludeSlate, setVideoIncludeSlate] = useState(true)
  const [videoIncludeBurnIn, setVideoIncludeBurnIn] = useState(true)
  const [videoIncludeAudio, setVideoIncludeAudio] = useState(true)
  const [exportingVideo, setExportingVideo] = useState(false)
  const [exportProgress, setExportProgress] = useState(0)
  const [exportingNle, setExportingNle] = useState(false)

  // Media / playback refs
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const decodedAudioRef = useRef<Map<string, AudioBuffer>>(new Map())
  const activeAudioNodesRef = useRef<AudioBufferSourceNode[]>([])
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map())
  const videoCacheRef = useRef<Map<string, { video: HTMLVideoElement; url: string }>>(new Map())
  const rafRef = useRef<number | null>(null)
  const playOriginRef = useRef<{ wallMs: number; timelineSec: number; rate: number }>({
    wallMs: 0,
    timelineSec: 0,
    rate: 1,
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
          tracks: next.tracks,
          clips: next.clips,
          markers: next.markers,
          notes: next.notes ?? null,
        },
      })
    },
    [onCommand],
  )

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
  }, [])

  const pauseAllVideos = useCallback(() => {
    for (const entry of videoCacheRef.current.values()) {
      if (!entry.video.paused) entry.video.pause()
    }
  }, [])

  const stopPlayback = useCallback(() => {
    setPlaying(false)
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    stopAudio()
    pauseAllVideos()
  }, [pauseAllVideos, stopAudio])

  const startAudioFrom = useCallback(
    async (seq: PrevisSequence, offsetSec: number) => {
      stopAudio()
      if (typeof window === 'undefined') return
      const Ctor = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return
      const trackById = new Map(seq.tracks.map((track) => [track.id, track]))
      const playableClips = seq.clips.filter((clip) => {
        if (clip.muted || !clip.mediaHash) return false
        if (clip.kind !== 'audio' && clip.kind !== 'video') return false
        const track = trackById.get(clip.trackId)
        if (!track || !isTrackActive(seq, track)) return false
        return offsetSec < clip.startSec + clip.durationSec
      })
      if (playableClips.length === 0) return

      if (!audioCtxRef.current) audioCtxRef.current = new Ctor()
      const ctx = audioCtxRef.current
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => undefined)
      }

      const now = ctx.currentTime
      for (const clip of playableClips) {
        const hash = clip.mediaHash!
        let buffer = decodedAudioRef.current.get(hash)
        if (!buffer) {
          const stored = await getMedia(hash)
          if (!stored) continue
          try {
            buffer = await ctx.decodeAudioData(stored.data.slice(0))
            decodedAudioRef.current.set(hash, buffer)
          } catch {
            continue
          }
        }
        const track = trackById.get(clip.trackId)!
        const gainVal = Math.max(0, Math.min(2, (clip.volume ?? 1) * track.volume))
        const source = ctx.createBufferSource()
        source.buffer = buffer
        const gainNode = ctx.createGain()
        gainNode.gain.value = gainVal
        source.connect(gainNode)
        gainNode.connect(ctx.destination)

        if (offsetSec >= clip.startSec) {
          const elapsedInClip = offsetSec - clip.startSec
          const mediaOffset = clip.sourceInSec + elapsedInClip
          const remaining = Math.min(clip.durationSec - elapsedInClip, Math.max(0, buffer.duration - mediaOffset))
          if (remaining > 0.02) {
            source.start(now, mediaOffset, remaining)
            activeAudioNodesRef.current.push(source)
          }
        } else {
          const delay = clip.startSec - offsetSec
          const mediaOffset = clip.sourceInSec
          const dur = Math.min(clip.durationSec, Math.max(0, buffer.duration - mediaOffset))
          if (dur > 0.02) {
            source.start(now + delay, mediaOffset, dur)
            activeAudioNodesRef.current.push(source)
          }
        }
      }
    },
    [stopAudio],
  )

  // Clean up audio context, videos, and abort controllers on unmount
  useEffect(() => {
    const videos = videoCacheRef.current
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
      renderAbortRef.current?.abort()
      stopAudio()
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => undefined)
        audioCtxRef.current = null
      }
      for (const entry of videos.values()) {
        entry.video.pause()
        URL.revokeObjectURL(entry.url)
      }
      videos.clear()
    }
  }, [stopAudio])

  // Preload image and video elements referenced by active sequence
  useEffect(() => {
    if (!activeSeq) return
    let cancelled = false
    const neededHashes = new Set<string>()
    for (const clip of activeSeq.clips) {
      if (clip.mediaHash && (clip.kind === 'image' || clip.kind === 'video')) {
        neededHashes.add(clip.mediaHash)
      }
    }

    for (const hash of neededHashes) {
      if (imageCacheRef.current.has(hash) || videoCacheRef.current.has(hash)) continue
      void getMedia(hash).then((stored) => {
        if (cancelled || !stored) return
        const mime = stored.mime.toLowerCase()
        if (mime.startsWith('image/')) {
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
        } else if (mime.startsWith('video/')) {
          const url = URL.createObjectURL(new Blob([stored.data], { type: stored.mime }))
          const video = document.createElement('video')
          video.muted = true
          video.playsInline = true
          video.preload = 'auto'
          video.onloadeddata = () => {
            if (cancelled) {
              URL.revokeObjectURL(url)
              return
            }
            videoCacheRef.current.set(hash, { video, url })
            setMediaRevision((rev) => rev + 1)
          }
          video.onerror = () => URL.revokeObjectURL(url)
          video.src = url
          video.load()
        }
      })
    }
    return () => {
      cancelled = true
    }
  }, [activeSeq])

  // Real-time playback tick
  useEffect(() => {
    if (!playing || !activeSeq) return
    const tick = () => {
      if (totalSec <= 0) {
        stopPlayback()
        return
      }
      const elapsed = ((performance.now() - playOriginRef.current.wallMs) / 1000) * playOriginRef.current.rate
      const next = playOriginRef.current.timelineSec + elapsed
      if (next >= totalSec) {
        if (loop && playOriginRef.current.rate > 0) {
          playOriginRef.current = { wallMs: performance.now(), timelineSec: 0, rate: playOriginRef.current.rate }
          setPlayheadSec(0)
          void startAudioFrom(activeSeq, 0)
        } else {
          setPlayheadSec(totalSec)
          stopPlayback()
          return
        }
      } else if (next < 0) {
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
  }, [activeSeq, loop, playing, startAudioFrom, stopPlayback, totalSec])

  // Composite Program Monitor canvas whenever playhead, sequence, or loaded media updates
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !activeSeq || !project) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const videosByHash = new Map<string, HTMLVideoElement>()
    for (const [hash, entry] of videoCacheRef.current.entries()) {
      videosByHash.set(hash, entry.video)
    }

    const layers = activeVideoClipsAt(activeSeq, clampedPlayhead)
    const activeHashes = new Set<string>()
    for (const layer of layers) {
      if (layer.clip.kind === 'video' && layer.clip.mediaHash) {
        activeHashes.add(layer.clip.mediaHash)
        const vid = videosByHash.get(layer.clip.mediaHash)
        if (vid && vid.readyState >= 1) {
          const drift = Math.abs(vid.currentTime - layer.sourceSec)
          if (playing) {
            if (drift > 0.35) {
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
    for (const [hash, vid] of videosByHash.entries()) {
      if (!activeHashes.has(hash) && !vid.paused) {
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
      showBurnIn,
      uiFont,
      scriptFont,
    })
  }, [activeSeq, clampedPlayhead, mediaRevision, playing, project, sceneLabels, showBurnIn])

  const seekTo = useCallback(
    (nextSec: number) => {
      if (!activeSeq) return
      const target = snapToFrame(Math.max(0, Math.min(Math.max(totalSec, timelineSpanSec), nextSec)), activeSeq.fps)
      setPlayheadSec(target)
      if (playing) {
        playOriginRef.current = { wallMs: performance.now(), timelineSec: target, rate: playOriginRef.current.rate }
        void startAudioFrom(activeSeq, target)
      }
    },
    [activeSeq, playing, startAudioFrom, timelineSpanSec, totalSec],
  )

  const togglePlay = useCallback(
    (rate = 1) => {
      if (!activeSeq) return
      if (playing && playOriginRef.current.rate === rate) {
        stopPlayback()
        return
      }
      if (totalSec <= 0) return
      const startAt = clampedPlayhead >= totalSec && rate > 0 ? 0 : clampedPlayhead
      setPlayheadSec(startAt)
      playOriginRef.current = { wallMs: performance.now(), timelineSec: startAt, rate }
      setPlaying(true)
      if (rate === 1) {
        void startAudioFrom(activeSeq, startAt)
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
    if (result.lastRightId) setSelectedClipId(result.lastRightId)
    setStatus(fill(copy.previsSplitDone, { count: String(result.splitCount) }))
  }, [activeSeq, clampedPlayhead, commitSequence, selectedClipId])

  const handleQuickMarker = useCallback(() => {
    if (!activeSeq) return
    const label = markerLabel.trim() || `Marker ${activeSeq.markers.length + 1}`
    commitSequence(addMarkerToSequence(activeSeq, clampedPlayhead, label, markerNotes.trim()))
    setMarkerLabel('')
    setMarkerNotes('')
    setStatus(`Marker "${label}" placed at ${formatSmpteTimecode(clampedPlayhead, activeSeq.fps, activeSeq.startTimecodeSec)}.`)
  }, [activeSeq, clampedPlayhead, commitSequence, markerLabel, markerNotes])

  // NLE Keyboard Shortcuts (Space, J/K/L, Arrows, S, M, Delete)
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
        togglePlay(1)
      } else if (key === 'j') {
        event.preventDefault()
        togglePlay(-1)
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
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && selectedClipId) {
        event.preventDefault()
        commitSequence(deleteClip(activeSeq, selectedClipId, event.shiftKey ? 'ripple' : 'lift'))
        setSelectedClipId(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    activeSeq,
    clampedPlayhead,
    commitSequence,
    handleQuickMarker,
    handleRazorSplit,
    seekTo,
    selectedClipId,
    stopPlayback,
    togglePlay,
    totalSec,
  ])

  // Global pointer listeners for smooth timeline clip drag & trim
  useEffect(() => {
    if (!dragState) return
    const onMove = (event: PointerEvent) => {
      const dx = event.clientX - dragState.originClientX
      const deltaSec = (dx / Math.max(1, dragState.laneWidth)) * dragState.spanSec
      const baseSeq = storedActiveSeq
      if (!baseSeq) return
      let next = baseSeq
      if (dragState.mode === 'move') {
        const targets = snapEnabled ? collectSnapTargets(baseSeq, dragState.clipId, clampedPlayhead) : []
        const snapThresh = Math.max(0.15, dragState.spanSec * 0.015)
        next = moveClip(baseSeq, dragState.clipId, dragState.initialTrackId, dragState.initialStartSec + deltaSec, {
          snapThresholdSec: snapEnabled ? snapThresh : 0,
          snapTargets: targets,
        })
      } else if (dragState.mode === 'trim-start') {
        next = trimClipStart(baseSeq, dragState.clipId, dragState.initialStartSec + deltaSec)
      } else if (dragState.mode === 'trim-end') {
        next = trimClipEnd(baseSeq, dragState.clipId, dragState.initialDurationSec + deltaSec)
      }
      setDragState((current) => (current ? { ...current, preview: next } : null))
    }
    const onUp = () => {
      const finalPreview = dragState.preview
      setDragState(null)
      commitSequence(finalPreview)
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
    setSelectedClipId(null)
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
    setSelectedClipId(imported.clips[0]?.id ?? null)
    setStatus(`Imported "${board.name}" (${imported.clips.length} clips).`)
  }

  async function onPickCaptureMedia(file: File | undefined) {
    if (!file) return
    const stored = await storeMediaFile(file, 'previs.mp4')
    setCaptureMediaHash(stored.hash)
    setCaptureMediaCmd({ type: 'add-media', hash: stored.hash, media: stored.media })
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

      const probedDur =
        kind === 'video' || kind === 'audio'
          ? await probeMediaDuration(file, kind)
          : DEFAULT_STILL_DURATION_SEC
      const dur = snapToFrame(Math.max(0.5, probedDur), nextSeq.fps)
      const clipId = newId()
      const clip: PrevisClip = {
        id: clipId,
        trackId: targetTrack.id,
        name: file.name.replace(/\.[^.]+$/, '') || 'Media clip',
        kind,
        mediaHash: stored.hash,
        ...(kind === 'video' || kind === 'audio' ? { sourceDurationSec: dur } : {}),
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
      setSelectedClipId(lastAddedId)
      setInspectorTab('clip')
    }
    setStatus(`Added ${files.length} clip${files.length === 1 ? '' : 's'} to ${nextSeq.name}.`)
  }

  function addClipFromBin(options: {
    name: string
    kind: PrevisClipKind
    mediaHash?: string
    sceneId?: string
    shotNumber?: string
    shotSize?: string
    notes?: string
    slateText?: string
    durationSec?: number
    storyboardFrameId?: string
    ideaId?: string
    targetTrackId?: string
  }) {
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
    const dur = snapToFrame(options.durationSec ?? DEFAULT_STILL_DURATION_SEC, nextSeq.fps)
    const clip: PrevisClip = {
      id: clipId,
      trackId: targetTrack.id,
      name: options.name.trim() || copy.previsSlateDefaultTitle,
      kind: options.kind,
      ...(options.mediaHash ? { mediaHash: options.mediaHash } : {}),
      sourceInSec: 0,
      startSec: trackEndSec(nextSeq, targetTrack.id),
      durationSec: Math.max(oneFrameSec(nextSeq.fps), dur),
      ...(options.sceneId ? { sceneId: options.sceneId } : {}),
      ...(options.shotNumber ? { shotNumber: options.shotNumber } : {}),
      ...(options.shotSize ? { shotSize: options.shotSize } : {}),
      notes: options.notes ?? '',
      ...(options.slateText ? { slateText: options.slateText } : {}),
      ...(options.storyboardFrameId ? { storyboardFrameId: options.storyboardFrameId } : {}),
      ...(options.ideaId ? { ideaId: options.ideaId } : {}),
      ...(options.kind === 'audio' || options.kind === 'video' ? { volume: 1, muted: false } : {}),
      ...(options.kind !== 'audio' ? { opacity: 1, scale: 1 } : {}),
    }
    nextSeq = { ...nextSeq, clips: [...nextSeq.clips, clip] }
    if (isNew) {
      onCommand({ type: 'add-previs-sequence', sequence: nextSeq })
    } else {
      commitSequence(nextSeq)
    }
    setSelectedClipId(clipId)
    setInspectorTab('clip')
    setStatus(`Added "${clip.name}" to ${targetTrack.name}.`)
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
      setSelectedClipId(sequence.clips[0]?.id ?? null)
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
    mode: DragState['mode'],
  ) {
    if (!activeSeq) return
    const track = activeSeq.tracks.find((item) => item.id === clip.trackId)
    if (track?.locked) return
    event.stopPropagation()
    const lane = event.currentTarget.closest('.previs-track-lane')
    const rect = lane?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return
    setSelectedClipId(clip.id)
    setInspectorTab('clip')
    setDragState({
      clipId: clip.id,
      mode,
      originClientX: event.clientX,
      laneWidth: rect.width,
      spanSec: timelineSpanSec,
      initialStartSec: clip.startSec,
      initialDurationSec: clip.durationSec,
      initialTrackId: clip.trackId,
      preview: activeSeq,
    })
  }

  function seekFromRulerPointer(event: ReactPointerEvent<HTMLDivElement>) {
    if (!activeSeq) return
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0) return
    const frac = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
    seekTo(frac * timelineSpanSec)
  }

  async function runNleExport(kind: 'bundle' | 'fcpxml' | 'premiere' | 'otio' | 'edl') {
    if (!project || !activeSeq || exportingNle) return
    setExportingNle(true)
    markExporting(true)
    try {
      let result: 'saved' | 'aborted' = 'aborted'
      if (kind === 'bundle') {
        result = await saveNleBundleZip(project, activeSeq)
        if (result === 'saved') setStatus(copy.previsBundleSaved)
      } else if (kind === 'fcpxml') {
        result = await saveFcpxmlFile(exportFcpxml(project, activeSeq), project.title, activeSeq.name)
        if (result === 'saved') setStatus(copy.previsExportSaved)
      } else if (kind === 'premiere') {
        result = await savePremiereXmlFile(exportPremiereXml(project, activeSeq), project.title, activeSeq.name)
        if (result === 'saved') setStatus(copy.previsExportSaved)
      } else if (kind === 'otio') {
        result = await saveOtioFile(exportOtio(project, activeSeq), project.title, activeSeq.name)
        if (result === 'saved') setStatus(copy.previsExportSaved)
      } else if (kind === 'edl') {
        result = await savePrevisEdlFile(exportPrevisEdl(project, activeSeq), project.title, activeSeq.name)
        if (result === 'saved') setStatus(copy.previsExportSaved)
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
          className="element-form"
          onSubmit={(event) => {
            event.preventDefault()
            createSequence()
          }}
        >
          <label>
            {copy.previsNewSequenceName}
            <input
              type="text"
              value={newSeqName}
              placeholder="Act 1 Assembly"
              onChange={(event) => setNewSeqName(event.target.value)}
            />
          </label>
          <button type="submit" className="primary">
            {copy.previsCreateSequence}
          </button>
        </form>

        {sequences.length > 0 && activeSeq ? (
          <div className="element-form">
            <label>
              {copy.previsSelectSequence}
              <select
                value={activeSeq.id}
                onChange={(event) => {
                  stopPlayback()
                  setActiveSeqId(event.target.value)
                  setSelectedClipId(null)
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
              onClick={() => {
                stopPlayback()
                onCommand({ type: 'remove-previs-sequence', sequenceId: activeSeq.id })
                setActiveSeqId('')
                setSelectedClipId(null)
              }}
            >
              {copy.previsDeleteSequence}
            </button>
          </div>
        ) : null}

        {storyboards.length > 0 ? (
          <div className="element-form">
            <label>
              {copy.previsImportStoryboard}
              <select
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
        <label className="previs-otio-import-btn">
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
        {/* Left: Media Bin & Quick Field Capture */}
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
            <button
              type="button"
              onClick={() =>
                addClipFromBin({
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

          {/* Quick Pre-vis Capture Form (preserves field capture parity & UX2 workflow) */}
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
              <select value={captureSceneId} onChange={(event) => setCaptureSceneId(event.target.value)}>
                <option value="">{copy.captureNoScene}</option>
                {project.scenes.map((scene) => (
                  <option key={scene.id} value={scene.id}>
                    {`${scene.number} · ${scene.heading}`}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {copy.capturePrevisPickMedia}
              <input
                type="file"
                accept="image/*,video/*,audio/*"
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

          {/* Bin: Captured Pre-vis clips */}
          {capturedPrevis.length > 0 ? (
            <div className="previs-bin-group">
              <h3>{`${copy.previsBinCaptured} (${capturedPrevis.length})`}</h3>
              <ul className="previs-bin-list">
                {[...capturedPrevis].reverse().map((idea) => {
                  const mediaRef = idea.mediaHash ? project.media[idea.mediaHash] : undefined
                  const mime = mediaRef?.mime.toLowerCase() ?? ''
                  const kind: PrevisClipKind = mime.startsWith('video/')
                    ? 'video'
                    : mime.startsWith('audio/')
                      ? 'audio'
                      : idea.mediaHash
                        ? 'image'
                        : 'slate'
                  return (
                    <li key={idea.id} className="previs-bin-item">
                      {idea.mediaHash && mime.startsWith('image/') ? (
                        <MediaThumb hash={idea.mediaHash} alt={idea.title} className="previs-bin-thumb" />
                      ) : null}
                      <div className="previs-bin-meta">
                        <strong>{idea.title}</strong>
                        <span className="help">{kind}</span>
                      </div>
                      <button
                        type="button"
                        aria-label={`${copy.previsAddToTimeline} ${idea.title}`}
                        onClick={() =>
                          addClipFromBin({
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
                    <li key={frame.id} className="previs-bin-item">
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
                          addClipFromBin({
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
                    <li key={item.id} className="previs-bin-item">
                      <MediaThumb hash={item.image} alt={item.caption || mb.name} className="previs-bin-thumb" />
                      <div className="previs-bin-meta">
                        <strong>{item.caption || mb.name}</strong>
                        <span className="help">{mb.name}</span>
                      </div>
                      <button
                        type="button"
                        aria-label={`${copy.previsAddToTimeline} ${item.caption || mb.name}`}
                        onClick={() =>
                          addClipFromBin({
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
        </aside>

        {/* Center: Program Monitor + Transport */}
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
                </span>
                <span className="project-group-badge">
                  {`${activeSeq.fps} fps · ${Math.round(totalSec * activeSeq.fps)}f (${formatFeetFrames(Math.round(totalSec * activeSeq.fps))}) · ${activeSeq.aspectRatio}`}
                </span>
              </div>

              <div className="previs-edit-bar">
                <button type="button" onClick={handleRazorSplit} disabled={activeSeq.clips.length === 0}>
                  {copy.previsSplitAtPlayhead}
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
              </div>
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
            selectedClip ? (
              <div className="previs-inspector-body">
                <label>
                  {copy.previsClipName}
                  <input
                    type="text"
                    key={`${selectedClip.id}:name:${selectedClip.name}`}
                    defaultValue={selectedClip.name}
                    onBlur={(event) => {
                      const val = event.target.value.trim()
                      if (!val || val === selectedClip.name) return
                      updateSelectedClip((clip) => ({ ...clip, name: val }))
                    }}
                  />
                </label>

                <label>
                  {copy.previsClipTrack}
                  <select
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
                        commitSequence(trimClipEnd(activeSeq, selectedClip.id, val))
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
                        updateSelectedClip((clip) => ({ ...clip, sourceInSec: snapToFrame(val, activeSeq.fps) }))
                      }}
                    />
                  </label>
                ) : null}

                <div className="previs-field-row">
                  <label>
                    {copy.previsClipTransIn}
                    <select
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
                          {type}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {copy.previsClipTransOut}
                    <select
                      value={selectedClip.transitionOut?.type ?? 'cut'}
                      onChange={(event) => {
                        const type = event.target.value as PrevisTransitionType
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
                    >
                      {previsTransitionTypes.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </select>
                  </label>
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

                {selectedClip.kind !== 'audio' ? (
                  <div className="previs-field-row">
                    <label>
                      {copy.previsClipOpacity}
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
                    </label>
                    <label>
                      {copy.previsClipScale}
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
                    </label>
                  </div>
                ) : null}

                {selectedClip.kind === 'audio' || selectedClip.kind === 'video' ? (
                  <div className="previs-field-row">
                    <label>
                      {copy.previsClipVolume}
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
                    </label>
                    <label className="choice">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedClip.muted)}
                        onChange={(event) =>
                          updateSelectedClip((clip) => ({ ...clip, muted: event.target.checked }))
                        }
                      />
                      {copy.previsClipMuted}
                    </label>
                  </div>
                ) : null}

                {selectedClip.kind === 'slate' ? (
                  <label>
                    {copy.previsClipSlateText}
                    <input
                      type="text"
                      key={`${selectedClip.id}:slate:${selectedClip.slateText ?? ''}`}
                      defaultValue={selectedClip.slateText ?? selectedClip.name}
                      onBlur={(event) =>
                        updateSelectedClip((clip) => ({ ...clip, slateText: event.target.value }))
                      }
                    />
                  </label>
                ) : null}

                {scenes.length > 0 ? (
                  <label>
                    {copy.previsClipScene}
                    <select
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
                  <label>
                    {copy.previsClipShotNumber}
                    <input
                      type="text"
                      key={`${selectedClip.id}:shot:${selectedClip.shotNumber ?? ''}`}
                      defaultValue={selectedClip.shotNumber ?? ''}
                      onBlur={(event) => {
                        const val = event.target.value.trim()
                        updateSelectedClip((clip) => {
                          const next = { ...clip }
                          if (val) next.shotNumber = val
                          else delete next.shotNumber
                          return next
                        })
                      }}
                    />
                  </label>
                  <label>
                    {copy.previsClipShotSize}
                    <select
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

                <label>
                  {copy.previsClipNotes}
                  <textarea
                    rows={2}
                    key={`${selectedClip.id}:notes:${selectedClip.notes}`}
                    defaultValue={selectedClip.notes}
                    onBlur={(event) =>
                      updateSelectedClip((clip) => ({ ...clip, notes: event.target.value }))
                    }
                  />
                </label>

                <div className="previs-clip-actions">
                  <button
                    type="button"
                    onClick={() => {
                      const res = duplicateClip(activeSeq, selectedClip.id)
                      commitSequence(res.sequence)
                      if (res.duplicateId) setSelectedClipId(res.duplicateId)
                    }}
                  >
                    {copy.previsClipDuplicate}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      commitSequence(deleteClip(activeSeq, selectedClip.id, 'lift'))
                      setSelectedClipId(null)
                    }}
                  >
                    {copy.previsClipLiftDelete}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      commitSequence(deleteClip(activeSeq, selectedClip.id, 'ripple'))
                      setSelectedClipId(null)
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
              <label>
                {copy.previsNewSequenceName}
                <input
                  type="text"
                  key={`${activeSeq.id}:seqname:${activeSeq.name}`}
                  defaultValue={activeSeq.name}
                  onBlur={(event) => {
                    const val = event.target.value.trim()
                    if (!val || val === activeSeq.name) return
                    commitSequence({ ...activeSeq, name: val })
                  }}
                />
              </label>
              <label>
                {copy.previsSeqFps}
                <select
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
              <label>
                {copy.previsSeqResolution}
                <select
                  value={activeSeq.resolution}
                  onChange={(event) =>
                    commitSequence({ ...activeSeq, resolution: event.target.value as PrevisResolution })
                  }
                >
                  {previsResolutions.map((res) => (
                    <option key={res} value={res}>
                      {res}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {copy.previsSeqAspect}
                <select
                  value={activeSeq.aspectRatio}
                  onChange={(event) =>
                    commitSequence({ ...activeSeq, aspectRatio: event.target.value as AspectRatio })
                  }
                >
                  {aspectRatios.map((ratio) => (
                    <option key={ratio} value={ratio}>
                      {ratio}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {copy.previsSeqStartTc}
                <input
                  type="number"
                  min={0}
                  step={60}
                  key={`${activeSeq.id}:tc:${activeSeq.startTimecodeSec}`}
                  defaultValue={String(activeSeq.startTimecodeSec)}
                  onBlur={(event) => {
                    const val = Number(event.target.value)
                    if (!Number.isFinite(val) || val < 0) return
                    commitSequence({ ...activeSeq, startTimecodeSec: val })
                  }}
                />
              </label>
              <label>
                {copy.previsSeqNotes}
                <textarea
                  rows={3}
                  key={`${activeSeq.id}:seqnotes:${activeSeq.notes ?? ''}`}
                  defaultValue={activeSeq.notes ?? ''}
                  onBlur={(event) => commitSequence({ ...activeSeq, notes: event.target.value })}
                />
              </label>
            </div>
          ) : inspectorTab === 'markers' ? (
            <div className="previs-inspector-body">
              <form
                className="previs-marker-form"
                onSubmit={(event) => {
                  event.preventDefault()
                  handleQuickMarker()
                }}
              >
                <label>
                  {copy.previsMarkerLabel}
                  <input
                    type="text"
                    value={markerLabel}
                    placeholder="VFX plate handoff"
                    onChange={(event) => setMarkerLabel(event.target.value)}
                  />
                </label>
                <label>
                  {copy.previsMarkerNotes}
                  <input
                    type="text"
                    value={markerNotes}
                    placeholder="Match 35mm crane arc"
                    onChange={(event) => setMarkerNotes(event.target.value)}
                  />
                </label>
                <button type="submit" className="primary">
                  {copy.previsMarkerAddAction}
                </button>
              </form>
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
                <label>
                  {copy.previsVideoFormat}
                  <select
                    value={videoFormat}
                    onChange={(event) => setVideoFormat(event.target.value as ScreeningVideoFormat)}
                  >
                    <option value="auto">{copy.previsVideoFormatAuto}</option>
                    <option value="mp4" disabled={!videoCaps.mp4Mime}>
                      {copy.previsVideoFormatMp4}
                    </option>
                    <option value="webm" disabled={!videoCaps.webmMime}>
                      {copy.previsVideoFormatWebm}
                    </option>
                  </select>
                </label>
                <label>
                  {copy.previsVideoResolution}
                  <select
                    value={videoResolution}
                    onChange={(event) => setVideoResolution(event.target.value as PrevisResolution)}
                  >
                    <option value="1280x720">1280x720 (720p)</option>
                    <option value="1920x1080">1920x1080 (1080p)</option>
                  </select>
                </label>
                <label className="choice">
                  <input
                    type="checkbox"
                    checked={videoIncludeSlate}
                    onChange={(event) => setVideoIncludeSlate(event.target.checked)}
                  />
                  {copy.previsVideoIncludeSlate}
                </label>
                <label className="choice">
                  <input
                    type="checkbox"
                    checked={videoIncludeBurnIn}
                    onChange={(event) => setVideoIncludeBurnIn(event.target.checked)}
                  />
                  {copy.previsVideoIncludeBurnIn}
                </label>
                <label className="choice">
                  <input
                    type="checkbox"
                    checked={videoIncludeAudio}
                    onChange={(event) => setVideoIncludeAudio(event.target.checked)}
                  />
                  {copy.previsVideoIncludeAudio}
                </label>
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
            <label className="previs-zoom-control">
              <span>{copy.previsZoomLabel}</span>
              <input
                type="range"
                min={1}
                max={6}
                step={0.5}
                value={zoom}
                aria-label={copy.previsZoomLabel}
                onChange={(event) => setZoom(Number(event.target.value))}
              />
            </label>
          </div>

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
                        data-locked={track.locked ? 'true' : 'false'}
                        data-muted={track.muted ? 'true' : 'false'}
                        style={{ width: `${zoom * 100}%` }}
                        onClick={() => setSelectedClipId(null)}
                      >
                        <div
                          className="previs-playhead-line"
                          style={{ left: `${playheadPercent}%` }}
                          aria-hidden="true"
                        />
                        {trackClips.map((clip) => {
                          const leftPct = (clip.startSec / timelineSpanSec) * 100
                          const widthPct = Math.max(1.2, (clip.durationSec / timelineSpanSec) * 100)
                          const isSelected = selectedClipId === clip.id
                          const linkedScene = clip.sceneId ? sceneById.get(clip.sceneId) : undefined
                          return (
                            <div
                              key={clip.id}
                              className="previs-clip"
                              data-kind={clip.kind}
                              data-selected={isSelected ? 'true' : 'false'}
                              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                              onClick={(event) => {
                                event.stopPropagation()
                                setSelectedClipId(clip.id)
                                setInspectorTab('clip')
                              }}
                            >
                              <button
                                type="button"
                                className="previs-trim-handle previs-trim-start"
                                aria-label={`Trim start of ${clip.name}`}
                                onPointerDown={(event) => startClipDrag(event, clip, 'trim-start')}
                              />
                              <button
                                type="button"
                                className="previs-clip-body"
                                title={`${clip.name} (${track.name}, ${clip.durationSec.toFixed(1)}s)`}
                                onPointerDown={(event) => startClipDrag(event, clip, 'move')}
                              >
                                <span className="previs-clip-title">
                                  {clip.transitionIn ? <span aria-hidden="true">{'◐ '}</span> : null}
                                  {linkedScene ? `Sc ${linkedScene.number} · ` : ''}
                                  {clip.name}
                                  {clip.transitionOut ? <span aria-hidden="true">{' ◑'}</span> : null}
                                </span>
                                <span className="previs-clip-dur">{`${clip.durationSec.toFixed(1)}s`}</span>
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

function probeMediaDuration(file: File, kind: 'video' | 'audio'): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const el = document.createElement(kind)
    el.preload = 'metadata'
    const finish = (dur: number) => {
      el.onloadedmetadata = null
      el.onerror = null
      URL.revokeObjectURL(url)
      resolve(Number.isFinite(dur) && dur > 0 ? dur : DEFAULT_STILL_DURATION_SEC)
    }
    el.onloadedmetadata = () => finish(el.duration)
    el.onerror = () => finish(DEFAULT_STILL_DURATION_SEC)
    el.src = url
  })
}

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import {
  animaticAudioKinds,
  aspectRatios,
  formatFeetFrames,
  newId,
  previsFramerates,
  type AnimaticAudioKind,
  type AnimaticAudioTrack,
  type AspectRatio,
  type Command,
  type PrevisFramerate,
  type Project,
  type Storyboard,
  type StoryboardFrame,
} from '../model'
import { getMedia } from '../store/db'
import {
  DEFAULT_FPS,
  animaticTimeline,
  cameraMoveFromPreset,
  cameraMovePresetIds,
  cameraRectToCssTransform,
  computeMatteBars,
  detectCameraMovePreset,
  formatTimecode,
  frameDurationSec,
  interpolateCameraRect,
  renderAnimaticWebm,
  saveEdlFile,
  saveWebmFile,
  segmentAtTime,
  storyboardToEdl,
  totalDurationSec,
  webmExportSupported,
  type CameraMovePresetId,
} from '../visual/animatic'
import { importStoryboardToSequence } from '../visual/previs-timeline'
import { copy } from './copy'
import { SegmentedControl, ToggleSwitch } from './controls'
import { MediaThumb } from './media'
import { storeMediaFile } from './media-store'
import { setExporting as markExporting } from './update'

function audioKindLabel(kind: AnimaticAudioKind): string {
  switch (kind) {
    case 'dialogue':
      return copy.animaticAudioDialogue
    case 'music':
      return copy.animaticAudioMusic
    case 'sfx':
      return copy.animaticAudioSfx
  }
}

function cameraPresetLabel(id: CameraMovePresetId): string {
  switch (id) {
    case 'truck-in':
      return copy.animaticCameraTruckIn
    case 'truck-out':
      return copy.animaticCameraTruckOut
    case 'pan-right':
      return copy.animaticCameraPanRight
    case 'pan-left':
      return copy.animaticCameraPanLeft
    case 'tilt-up':
      return copy.animaticCameraTiltUp
    case 'tilt-down':
      return copy.animaticCameraTiltDown
    case 'none':
    default:
      return copy.animaticCameraNone
  }
}

export function AnimaticPlayer({
  project,
  board,
  onCommand,
  onStatus,
}: {
  project: Project
  board: Storyboard
  onCommand: (command: Command) => void
  onStatus: (message: string) => void
}) {
  const [playing, setPlaying] = useState(false)
  const [currentSec, setCurrentSec] = useState(0)
  const [showOverlay, setShowOverlay] = useState(true)
  const [audioKind, setAudioKind] = useState<AnimaticAudioKind>('dialogue')
  const [exportingVideo, setExportingVideo] = useState(false)

  const audioCtxRef = useRef<AudioContext | null>(null)
  const decodedCacheRef = useRef<Map<string, AudioBuffer>>(new Map())
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([])
  const rafRef = useRef<number | null>(null)
  const playOriginRef = useRef<{ wallMs: number; timelineSec: number }>({ wallMs: 0, timelineSec: 0 })

  const segments = useMemo(() => animaticTimeline(board.frames), [board.frames])
  const totalSec = useMemo(() => totalDurationSec(board.frames), [board.frames])
  const clampedSec = Math.min(currentSec, totalSec)
  const activeSegment = useMemo(() => segmentAtTime(segments, clampedSec), [clampedSec, segments])
  const aspectRatio: AspectRatio = board.aspectRatio ?? '16:9'
  const fps: PrevisFramerate = board.fps ?? DEFAULT_FPS
  const tracks = useMemo(() => board.audioTracks ?? [], [board.audioTracks])

  const sceneById = useMemo(
    () => new Map(project.scenes.map((scene) => [scene.id, scene])),
    [project.scenes],
  )

  const stopAudio = useCallback(() => {
    for (const source of activeSourcesRef.current) {
      try {
        source.stop()
      } catch {
        // Source may have already ended.
      }
      source.disconnect()
    }
    activeSourcesRef.current = []
  }, [])

  const startAudioFrom = useCallback(
    async (offsetSec: number) => {
      stopAudio()
      const playable = tracks.filter((track) => !track.muted && track.volume > 0)
      if (playable.length === 0 || typeof window === 'undefined') return
      const Ctor = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return
      if (!audioCtxRef.current) audioCtxRef.current = new Ctor()
      const ctx = audioCtxRef.current
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => undefined)
      }

      const now = ctx.currentTime
      for (const track of playable) {
        let buffer = decodedCacheRef.current.get(track.mediaHash)
        if (!buffer) {
          const stored = await getMedia(track.mediaHash)
          if (!stored) continue
          try {
            buffer = await ctx.decodeAudioData(stored.data.slice(0))
            decodedCacheRef.current.set(track.mediaHash, buffer)
          } catch {
            continue
          }
        }
        const trackEnd = track.startSec + buffer.duration
        if (offsetSec >= trackEnd) continue
        const source = ctx.createBufferSource()
        source.buffer = buffer
        const gain = ctx.createGain()
        gain.gain.value = Math.max(0, Math.min(2, track.volume))
        source.connect(gain)
        gain.connect(ctx.destination)
        if (offsetSec >= track.startSec) {
          source.start(now, offsetSec - track.startSec)
        } else {
          source.start(now + (track.startSec - offsetSec), 0)
        }
        activeSourcesRef.current.push(source)
      }
    },
    [stopAudio, tracks],
  )

  const stopPlayback = useCallback(() => {
    setPlaying(false)
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    stopAudio()
  }, [stopAudio])

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
      stopAudio()
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => undefined)
        audioCtxRef.current = null
      }
    }
  }, [stopAudio])

  useEffect(() => {
    if (!playing) return
    const tick = () => {
      if (totalSec <= 0) {
        stopPlayback()
        return
      }
      const elapsed = (performance.now() - playOriginRef.current.wallMs) / 1000
      const next = playOriginRef.current.timelineSec + elapsed
      if (next >= totalSec) {
        setCurrentSec(totalSec)
        stopPlayback()
        return
      }
      setCurrentSec(next)
      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
    }
  }, [playing, stopPlayback, totalSec])

  function togglePlay() {
    if (playing) {
      stopPlayback()
      return
    }
    if (totalSec <= 0) return
    const startAt = clampedSec >= totalSec ? 0 : clampedSec
    setCurrentSec(startAt)
    playOriginRef.current = { wallMs: performance.now(), timelineSec: startAt }
    setPlaying(true)
    void startAudioFrom(startAt)
  }

  function seekTo(nextSec: number) {
    const target = Math.max(0, Math.min(totalSec, nextSec))
    setCurrentSec(target)
    if (playing) {
      playOriginRef.current = { wallMs: performance.now(), timelineSec: target }
      void startAudioFrom(target)
    }
  }

  function stepFrame(delta: -1 | 1) {
    if (segments.length === 0) return
    const currentIndex = activeSegment?.index ?? 0
    const nextIndex = Math.max(0, Math.min(segments.length - 1, currentIndex + delta))
    const seg = segments[nextIndex]
    if (seg) seekTo(seg.startSec)
  }

  function updateFrameDuration(frameId: string, raw: string) {
    const parsed = Number(raw)
    if (!Number.isFinite(parsed) || parsed <= 0) return
    const nextFrames: StoryboardFrame[] = board.frames.map((frame) =>
      frame.id === frameId ? { ...frame, durationSec: parsed } : frame,
    )
    onCommand({ type: 'update-storyboard', storyboardId: board.id, patch: { frames: nextFrames } })
  }

  function updateFrameCount(frameId: string, rawFrames: string) {
    const parsed = Math.round(Number(rawFrames))
    if (!Number.isFinite(parsed) || parsed <= 0) return
    const sec = Number((parsed / fps).toFixed(4))
    const nextFrames: StoryboardFrame[] = board.frames.map((frame) =>
      frame.id === frameId ? { ...frame, durationSec: sec } : frame,
    )
    onCommand({ type: 'update-storyboard', storyboardId: board.id, patch: { frames: nextFrames } })
  }

  function updateFrameCameraMove(frameId: string, preset: CameraMovePresetId) {
    const move = cameraMoveFromPreset(preset)
    const nextFrames: StoryboardFrame[] = board.frames.map((frame) => {
      if (frame.id !== frameId) return frame
      const next: StoryboardFrame = { ...frame }
      if (move) next.cameraMove = move
      else delete next.cameraMove
      return next
    })
    onCommand({ type: 'update-storyboard', storyboardId: board.id, patch: { frames: nextFrames } })
  }

  function updateTracks(nextTracks: AnimaticAudioTrack[]) {
    onCommand({
      type: 'update-storyboard',
      storyboardId: board.id,
      patch: { audioTracks: nextTracks },
    })
  }

  async function onUploadAudio(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const stored = await storeMediaFile(file, 'audio.wav')
    const track: AnimaticAudioTrack = {
      id: newId(),
      name: file.name.replace(/\.[^.]+$/, '') || 'Audio track',
      kind: audioKind,
      mediaHash: stored.hash,
      startSec: Math.round(clampedSec * 10) / 10,
      volume: 1,
      muted: false,
    }
    onCommand({
      type: 'batch',
      commands: [
        { type: 'add-media', hash: stored.hash, media: stored.media },
        {
          type: 'update-storyboard',
          storyboardId: board.id,
          patch: { audioTracks: [...tracks, track] },
        },
      ],
    })
  }

  async function exportEdl() {
    const edl = storyboardToEdl(project, board)
    const saved = await saveEdlFile(edl, project.title, board.name)
    if (saved === 'saved') onStatus(copy.animaticEdlSaved)
  }

  async function exportWebm() {
    if (exportingVideo) return
    if (!webmExportSupported()) {
      onStatus(copy.animaticWebmUnsupported)
      return
    }
    stopPlayback()
    setExportingVideo(true)
    markExporting(true)
    try {
      const imagesByHash = new Map<string, HTMLImageElement>()
      for (const frame of board.frames) {
        if (!frame.image || imagesByHash.has(frame.image)) continue
        const stored = await getMedia(frame.image)
        if (!stored) continue
        const img = await loadMediaImage(stored.data, stored.mime)
        if (img) imagesByHash.set(frame.image, img)
      }
      const sceneLabels = new Map(project.scenes.map((scene) => [scene.id, `Sc ${scene.number}`]))
      const blob = await renderAnimaticWebm({
        board,
        sceneLabels,
        imagesByHash,
        showOverlay,
      })
      const saved = await saveWebmFile(blob, project.title, board.name)
      if (saved === 'saved') onStatus(copy.animaticWebmSaved)
    } catch (error) {
      onStatus(error instanceof Error ? error.message : copy.animaticWebmUnsupported)
    } finally {
      setExportingVideo(false)
      markExporting(false)
    }
  }

  if (board.frames.length === 0) {
    return (
      <div className="animatic-panel">
        <p>{copy.animaticEmpty}</p>
      </div>
    )
  }

  const matte = computeMatteBars(100, 56.25, aspectRatio)
  const activeFrame = activeSegment?.frame
  const activeScene = activeFrame?.sceneId ? sceneById.get(activeFrame.sceneId) : undefined
  const currentFrames = Math.round(clampedSec * fps)
  const totalFrames = Math.round(totalSec * fps)
  const activeProgress =
    activeSegment && activeSegment.durationSec > 0
      ? Math.max(0, Math.min(1, (clampedSec - activeSegment.startSec) / activeSegment.durationSec))
      : 0
  const activeCameraTransform = activeFrame?.cameraMove
    ? cameraRectToCssTransform(interpolateCameraRect(activeFrame.cameraMove, activeProgress))
    : undefined

  return (
    <div className="animatic-panel">
      <div className="element-form ui-row-flex">
        <label>
          <span className="ui-inline-label-muted">{copy.animaticAspectRatio}</span>
          <select
            className="ui-select-pill"
            value={aspectRatio}
            onChange={(event) =>
              onCommand({
                type: 'update-storyboard',
                storyboardId: board.id,
                patch: { aspectRatio: event.target.value as AspectRatio },
              })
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
          <span className="ui-inline-label-muted">{copy.animaticFpsLabel}</span>
          <select
            className="ui-select-pill"
            value={String(fps)}
            onChange={(event) =>
              onCommand({
                type: 'update-storyboard',
                storyboardId: board.id,
                patch: { fps: Number(event.target.value) as PrevisFramerate },
              })
            }
          >
            {previsFramerates.map((rate) => (
              <option key={rate} value={String(rate)}>
                {rate} fps
              </option>
            ))}
          </select>
        </label>
        <ToggleSwitch
          checked={showOverlay}
          label={copy.animaticShowOverlay}
          onChange={setShowOverlay}
        />
        <button type="button" onClick={() => void exportEdl()}>
          {copy.animaticExportEdl}
        </button>
        <button type="button" disabled={exportingVideo} onClick={() => void exportWebm()}>
          {copy.animaticExportWebm}
        </button>
        <button
          type="button"
          className="primary"
          onClick={() => {
            const seq = importStoryboardToSequence(board, project)
            onCommand({ type: 'add-previs-sequence', sequence: seq })
            window.location.hash = '#/previs'
          }}
        >
          {copy.previsOpenFromStoryboard}
        </button>
      </div>

      <div className="animatic-viewport" data-aspect={aspectRatio}>
        <div className="animatic-stage">
          {activeFrame?.image ? (
            <div
              className="animatic-camera-frame"
              style={
                activeCameraTransform
                  ? { transform: activeCameraTransform, transformOrigin: '0 0' }
                  : undefined
              }
            >
              <MediaThumb
                hash={activeFrame.image}
                alt={activeFrame.title || `Frame ${activeFrame.number}`}
                className="animatic-frame-img"
              />
            </div>
          ) : (
            <div className="animatic-slate">
              <span className="shot-badge">{`#${activeFrame?.number ?? '1'}`}</span>
              <p>{activeFrame?.title ?? ''}</p>
            </div>
          )}

          {matte.bars.map((bar, index) => (
            <div
              key={index}
              className="animatic-matte-bar"
              aria-hidden="true"
              style={{
                left: `${bar.x}%`,
                top: `${(bar.y / 56.25) * 100}%`,
                width: `${bar.w}%`,
                height: `${(bar.h / 56.25) * 100}%`,
              }}
            />
          ))}

          {showOverlay && activeFrame ? (
            <div className="animatic-overlay">
              <span>
                {[`#${activeFrame.number}`, activeScene ? `Sc ${activeScene.number}` : '', activeFrame.shotSize ?? '', activeFrame.title]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <span className="animatic-timecode-group">
                <span className="animatic-timecode" data-testid="animatic-timecode">
                  {formatTimecode(clampedSec, fps)}
                </span>
                <span className="animatic-footage" data-testid="animatic-footage">
                  {`${currentFrames}f · ${formatFeetFrames(currentFrames)}`}
                </span>
              </span>
            </div>
          ) : null}
        </div>
      </div>

      <div className="animatic-transport">
        <button type="button" className="primary" onClick={togglePlay}>
          {playing ? copy.animaticPause : copy.animaticPlay}
        </button>
        <button type="button" onClick={() => seekTo(0)}>
          {copy.animaticRewind}
        </button>
        <button type="button" onClick={() => stepFrame(-1)}>
          {copy.animaticPrevFrame}
        </button>
        <button type="button" onClick={() => stepFrame(1)}>
          {copy.animaticNextFrame}
        </button>
        <span className="animatic-timecode-readout" aria-live="off">
          {`${formatTimecode(clampedSec, fps)} / ${formatTimecode(totalSec, fps)} · ${currentFrames}/${totalFrames}f (${formatFeetFrames(totalFrames)} ft)`}
        </span>
      </div>

      <label className="animatic-scrubber-label">
        <span>{copy.animaticScrub}</span>
        <input
          type="range"
          min={0}
          max={Math.max(0.1, totalSec)}
          step={0.05}
          value={clampedSec}
          aria-label={copy.animaticScrub}
          onChange={(event) => seekTo(Number(event.target.value))}
        />
      </label>

      <ol className="animatic-timeline" aria-label={copy.animaticScrub}>
        {segments.map((segment) => {
          const isCurrent = activeSegment?.frame.id === segment.frame.id
          return (
            <li
              key={segment.frame.id}
              className="animatic-tile"
              data-active={isCurrent ? 'true' : 'false'}
            >
              <button
                type="button"
                className="animatic-tile-jump"
                onClick={() => seekTo(segment.startSec)}
              >
                <span className="shot-badge">{segment.frame.number}</span>
                <span className="animatic-tile-title">{segment.frame.title}</span>
                <span className="help">
                  {`${formatTimecode(segment.startSec, fps)} · ${Math.round(segment.durationSec * fps)}f`}
                </span>
              </button>
              <label className="animatic-duration-field">
                <span className="ui-prop-label">{copy.animaticDurationSec}</span>
                <input
                  type="number"
                  className="ui-inline-input ui-cell-num"
                  min={0.1}
                  step={0.5}
                  aria-label={`${copy.animaticDurationSec} ${segment.frame.number}`}
                  key={`${segment.frame.id}:dur:${frameDurationSec(segment.frame)}`}
                  defaultValue={String(frameDurationSec(segment.frame))}
                  onBlur={(event) => updateFrameDuration(segment.frame.id, event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      updateFrameDuration(segment.frame.id, event.currentTarget.value)
                      event.currentTarget.blur()
                    }
                  }}
                />
              </label>
              <label className="animatic-duration-field">
                <span className="ui-prop-label">{copy.pipelineFrames}</span>
                <input
                  type="number"
                  className="ui-inline-input ui-cell-num"
                  min={1}
                  step={1}
                  aria-label={`${copy.pipelineFrames} ${segment.frame.number}`}
                  key={`${segment.frame.id}:frames:${Math.round(frameDurationSec(segment.frame) * fps)}`}
                  defaultValue={String(Math.round(frameDurationSec(segment.frame) * fps))}
                  onBlur={(event) => updateFrameCount(segment.frame.id, event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      updateFrameCount(segment.frame.id, event.currentTarget.value)
                      event.currentTarget.blur()
                    }
                  }}
                />
              </label>
              <label className="animatic-duration-field">
                <span className="ui-prop-label">{copy.animaticCameraMove}</span>
                <select
                  className="ui-select-pill"
                  aria-label={`${copy.animaticCameraMove} ${segment.frame.number}`}
                  value={detectCameraMovePreset(segment.frame.cameraMove)}
                  onChange={(event) =>
                    updateFrameCameraMove(segment.frame.id, event.target.value as CameraMovePresetId)
                  }
                >
                  {cameraMovePresetIds.map((presetId) => (
                    <option key={presetId} value={presetId}>
                      {cameraPresetLabel(presetId)}
                    </option>
                  ))}
                </select>
              </label>
            </li>
          )
        })}
      </ol>

      <section className="animatic-audio-section">
        <h2>{copy.animaticAudioHeading}</h2>
        <div className="element-form ui-row-flex">
          <SegmentedControl<AnimaticAudioKind>
            size="sm"
            ariaLabel={copy.animaticAudioKind}
            value={audioKind}
            options={animaticAudioKinds.map((kind) => ({
              value: kind,
              label: audioKindLabel(kind),
            }))}
            onChange={setAudioKind}
          />
          <label className="ui-drop-tile">
            <span>{copy.animaticAudioUpload}</span>
            <input type="file" accept="audio/*" onChange={(event) => void onUploadAudio(event)} />
          </label>
        </div>

        {tracks.length > 0 ? (
          <ul className="animatic-track-list">
            {tracks.map((track) => (
              <li key={track.id} className="animatic-track-row">
                <span className="project-group-badge">{audioKindLabel(track.kind)}</span>
                <span className="animatic-track-name">{track.name}</span>
                <div className="ui-row-flex">
                  <label>
                    <span className="ui-inline-label-muted">{copy.animaticAudioStart}</span>
                    <input
                      type="number"
                      className="ui-inline-input ui-cell-num"
                      min={0}
                      step={0.5}
                      aria-label={`${copy.animaticAudioStart} ${track.name}`}
                      key={`${track.id}:start:${track.startSec}`}
                      defaultValue={String(track.startSec)}
                      onBlur={(event) => {
                        const parsed = Number(event.target.value)
                        if (!Number.isFinite(parsed) || parsed < 0) return
                        updateTracks(
                          tracks.map((item) => (item.id === track.id ? { ...item, startSec: parsed } : item)),
                        )
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className="ui-now-btn"
                    title="Set start to current playhead"
                    onClick={() => {
                      const snapped = Math.round(clampedSec * 10) / 10
                      updateTracks(
                        tracks.map((item) => (item.id === track.id ? { ...item, startSec: snapped } : item)),
                      )
                    }}
                  >
                    Playhead
                  </button>
                </div>
                <label>
                  <span className="ui-inline-label-muted">{copy.animaticAudioVolume}</span>
                  <div className="ui-range-row">
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      aria-label={`${copy.animaticAudioVolume} ${track.name}`}
                      value={track.volume}
                      onChange={(event) =>
                        updateTracks(
                          tracks.map((item) =>
                            item.id === track.id ? { ...item, volume: Number(event.target.value) } : item,
                          ),
                        )
                      }
                    />
                    <span className="ui-range-val">{`${Math.round(track.volume * 100)}%`}</span>
                  </div>
                </label>
                <button
                  type="button"
                  aria-pressed={track.muted}
                  onClick={() =>
                    updateTracks(
                      tracks.map((item) => (item.id === track.id ? { ...item, muted: !item.muted } : item)),
                    )
                  }
                >
                  {track.muted ? copy.animaticAudioUnmute : copy.animaticAudioMute}
                </button>
                <button
                  type="button"
                  aria-label={`${copy.animaticAudioRemove} ${track.name}`}
                  onClick={() => updateTracks(tracks.filter((item) => item.id !== track.id))}
                >
                  {copy.animaticAudioRemove}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  )
}

function loadMediaImage(data: ArrayBuffer, mime: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([data], { type: mime }))
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(null)
    }
    img.src = url
  })
}

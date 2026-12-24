import { fileSave } from 'browser-fs-access'
import { reportFileName } from '../files/name'
import type { PrevisResolution, PrevisSequence, Project } from '../model'
import { getMedia } from '../store/db'
import { copy } from '../ui/copy'
import { computeMatteBars } from './animatic'
import {
  activeVideoClipsAt,
  clipPlaybackSpeed,
  formatSmpteTimecode,
  isTrackActive,
  resolutionDimensions,
  secToFrames,
  sequenceDurationSec,
  sliceSequenceToRange,
} from './previs-timeline'

export type ScreeningVideoFormat = 'auto' | 'mp4' | 'webm'
export type MonitorGuideMode = 'none' | 'thirds' | 'crosshair' | 'safe' | 'scope239'

export interface VideoExportCapabilities {
  supported: boolean
  mp4Mime: string | null
  webmMime: string | null
}

export interface ScreeningRenderOptions {
  project: Project
  sequence: PrevisSequence
  format: ScreeningVideoFormat
  resolution: PrevisResolution
  includeSlate: boolean
  includeBurnIn: boolean
  includeAudio: boolean
  range?: { inSec: number; outSec: number } | null
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
}

export interface ScreeningRenderResult {
  blob: Blob
  mimeType: string
  ext: 'mp4' | 'webm'
}

export interface CompositeFrameInput {
  ctx: CanvasRenderingContext2D
  width: number
  height: number
  projectTitle: string
  sequence: PrevisSequence
  sceneLabels: ReadonlyMap<string, string>
  timeSec: number
  imagesByHash: ReadonlyMap<string, HTMLImageElement>
  videosByHash: ReadonlyMap<string, HTMLVideoElement>
  videosByClipId?: ReadonlyMap<string, HTMLVideoElement>
  showBurnIn: boolean
  guideOverlay?: MonitorGuideMode
  slateMode?: boolean
  uiFont?: string
  scriptFont?: string
}

const MP4_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1.4D401E,mp4a.40.2',
  'video/mp4;codecs=avc1.42E01E',
  'video/mp4',
]

const WEBM_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
]

/** Inspect browser MediaRecorder support for MP4 and WebM screening video exports. */
export function detectVideoExportCapabilities(): VideoExportCapabilities {
  if (
    typeof window === 'undefined' ||
    typeof MediaRecorder === 'undefined' ||
    typeof HTMLCanvasElement === 'undefined' ||
    typeof HTMLCanvasElement.prototype.captureStream !== 'function'
  ) {
    return { supported: false, mp4Mime: null, webmMime: null }
  }
  const mp4Mime = MP4_CANDIDATES.find((mime) => {
    try {
      return MediaRecorder.isTypeSupported(mime)
    } catch {
      return false
    }
  }) ?? null
  const webmMime = WEBM_CANDIDATES.find((mime) => {
    try {
      return MediaRecorder.isTypeSupported(mime)
    } catch {
      return false
    }
  }) ?? null
  return {
    supported: Boolean(mp4Mime || webmMime),
    mp4Mime,
    webmMime,
  }
}

/** Pick the best supported MIME type and file extension for the requested format. */
export function resolveVideoMime(
  format: ScreeningVideoFormat,
  caps: VideoExportCapabilities = detectVideoExportCapabilities(),
): { mimeType: string; ext: 'mp4' | 'webm' } | null {
  if (format === 'mp4') {
    if (caps.mp4Mime) return { mimeType: caps.mp4Mime, ext: 'mp4' }
    return null
  }
  if (format === 'webm') {
    if (caps.webmMime) return { mimeType: caps.webmMime, ext: 'webm' }
    return null
  }
  if (caps.mp4Mime) return { mimeType: caps.mp4Mime, ext: 'mp4' }
  if (caps.webmMime) return { mimeType: caps.webmMime, ext: 'webm' }
  return null
}

/** Read CSS font tokens for canvas text rendering without hardcoding font names. */
export function readCanvasFonts(): { uiFont: string; scriptFont: string } {
  if (typeof document === 'undefined') return { uiFont: 'inherit', scriptFont: 'inherit' }
  const style = getComputedStyle(document.documentElement)
  const uiFont = style.getPropertyValue('--font-ui').trim() || 'inherit'
  const scriptFont = style.getPropertyValue('--font-script').trim() || uiFont
  return { uiFont, scriptFont }
}

/** Render a single composited frame of the nonlinear pre-vis sequence onto a 2D canvas. */
export function drawCompositeFrame(input: CompositeFrameInput): void {
  const {
    ctx,
    width,
    height,
    projectTitle,
    sequence,
    sceneLabels,
    timeSec,
    imagesByHash,
    videosByHash,
    videosByClipId,
    showBurnIn,
    guideOverlay = 'none',
    slateMode = false,
  } = input
  const uiFont = input.uiFont || 'inherit'
  const scriptFont = input.scriptFont || uiFont

  ctx.save()
  ctx.fillStyle = 'rgb(12, 12, 14)'
  ctx.fillRect(0, 0, width, height)

  const matte = computeMatteBars(width, height, sequence.aspectRatio)
  const unit = Math.max(12, Math.round(height / 36))

  if (slateMode) {
    drawScreeningSlate(ctx, width, height, matte, projectTitle, sequence, uiFont, scriptFont, unit)
  } else {
    const layers = activeVideoClipsAt(sequence, timeSec)
    for (const layer of layers) {
      const { clip } = layer
      ctx.save()
      ctx.beginPath()
      ctx.rect(matte.contentX, matte.contentY, matte.contentW, matte.contentH)
      ctx.clip()
      ctx.globalAlpha = layer.effectiveOpacity

      const scale = clip.scale ?? 1
      const panX = (clip.panX ?? 0) * matte.contentW * 0.25
      const panY = (clip.panY ?? 0) * matte.contentH * 0.25
      const fitMode = clip.fit ?? 'contain'
      const rotation = clip.rotation ?? 0
      const flipH = Boolean(clip.flipH)

      if (clip.kind === 'image' && clip.mediaHash) {
        const img = imagesByHash.get(clip.mediaHash)
        if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
          drawMediaFramed(ctx, img, img.naturalWidth, img.naturalHeight, matte, scale, panX, panY, fitMode, rotation, flipH)
        } else {
          drawClipSlateCard(ctx, matte, clip.name, clip.notes, uiFont, unit)
        }
      } else if (clip.kind === 'video' && clip.mediaHash) {
        const video = videosByClipId?.get(clip.id) ?? videosByHash.get(clip.mediaHash)
        if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
          drawMediaFramed(ctx, video, video.videoWidth, video.videoHeight, matte, scale, panX, panY, fitMode, rotation, flipH)
        } else {
          drawClipSlateCard(ctx, matte, clip.name, clip.notes || 'Video clip', uiFont, unit)
        }
      } else {
        drawClipSlateCard(ctx, matte, clip.slateText || clip.name, clip.notes, uiFont, unit)
      }

      if (layer.fadeBlackAlpha > 0) {
        ctx.globalAlpha = Math.max(0, Math.min(1, layer.fadeBlackAlpha))
        ctx.fillStyle = 'rgb(0, 0, 0)'
        ctx.fillRect(matte.contentX, matte.contentY, matte.contentW, matte.contentH)
      }
      ctx.restore()
    }

    // Aspect-ratio matte bars
    ctx.fillStyle = 'rgb(0, 0, 0)'
    for (const bar of matte.bars) {
      ctx.fillRect(bar.x, bar.y, bar.w, bar.h)
    }

    // Non-exported monitor composition guides
    if (guideOverlay !== 'none') {
      drawMonitorGuides(ctx, matte, guideOverlay)
    }

    // Screening burn-in overlay (includes scene, shot, technical test-footage metadata, speed/hold)
    if (showBurnIn) {
      const topLayer = [...layers].reverse().find((l) => !l.isTransitionOutgoing) ?? layers[layers.length - 1]
      const sceneTag = topLayer?.clip.sceneId ? sceneLabels.get(topLayer.clip.sceneId) ?? '' : ''
      const speed = topLayer ? clipPlaybackSpeed(topLayer.clip) : 1
      const speedTag = topLayer?.clip.freezeFrame
        ? 'HOLD'
        : Math.abs(speed - 1) > 0.001
          ? `${Math.round(speed * 100)}%`
          : ''
      const leftCaption = topLayer
        ? [
            sceneTag,
            topLayer.clip.shotNumber ? `Shot ${topLayer.clip.shotNumber}` : '',
            topLayer.clip.shotSize ?? '',
            topLayer.clip.camera ? `Cam ${topLayer.clip.camera}` : '',
            topLayer.clip.lens ?? '',
            topLayer.clip.take ? (/^(?:tk|take)\b/i.test(topLayer.clip.take.trim()) ? topLayer.clip.take.trim() : `Tk ${topLayer.clip.take.trim()}`) : '',
            speedTag,
            topLayer.clip.name,
          ]
            .filter(Boolean)
            .join(' · ')
        : sequence.name

      const barH = Math.round(unit * 2.1)
      const padX = Math.round(unit * 1.1)
      const padY = Math.round(unit * 0.7)

      // Top-right screening watermark
      const badgeFontSize = Math.max(10, Math.round(unit * 0.68))
      ctx.font = `600 ${badgeFontSize}pt ${scriptFont}`
      const watermark = `PRE-VIS SCREENING · ${sequence.name}`
      const wmW = ctx.measureText(watermark).width + padX * 1.4
      ctx.fillStyle = 'rgba(0, 0, 0, 0.62)'
      ctx.fillRect(width - wmW - padX, padY, wmW, Math.round(unit * 1.5))
      ctx.fillStyle = 'rgba(242, 242, 240, 0.88)'
      ctx.textAlign = 'right'
      ctx.textBaseline = 'middle'
      ctx.fillText(watermark, width - padX * 1.7, padY + Math.round(unit * 0.75))

      // Bottom timecode + clip metadata strip
      ctx.fillStyle = 'rgba(0, 0, 0, 0.72)'
      ctx.fillRect(padX, height - barH - padY, width - padX * 2, barH)

      const labelFontSize = Math.max(11, Math.round(unit * 0.8))
      ctx.fillStyle = 'rgb(248, 248, 246)'
      ctx.font = `600 ${labelFontSize}pt ${uiFont}`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillText(leftCaption, padX * 1.8, height - padY - barH / 2, width * 0.62)

      const tc = formatSmpteTimecode(timeSec, sequence.fps, sequence.startTimecodeSec)
      const frameIndex = secToFrames(timeSec, sequence.fps)
      ctx.font = `700 ${labelFontSize}pt ${scriptFont}`
      ctx.textAlign = 'right'
      ctx.fillText(`${tc}  F${String(frameIndex).padStart(4, '0')}`, width - padX * 1.8, height - padY - barH / 2)
    }
  }

  ctx.restore()
}

function drawMediaFramed(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  matte: { contentX: number; contentY: number; contentW: number; contentH: number },
  scale: number,
  panX: number,
  panY: number,
  fitMode: 'contain' | 'cover',
  rotation: 0 | 90 | 180 | 270,
  flipH: boolean,
) {
  const rotated90 = rotation === 90 || rotation === 270
  const effW = rotated90 ? srcH : srcW
  const effH = rotated90 ? srcW : srcH
  const ratioW = matte.contentW / effW
  const ratioH = matte.contentH / effH
  const fit = (fitMode === 'cover' ? Math.max(ratioW, ratioH) : Math.min(ratioW, ratioH)) * scale
  const drawW = srcW * fit
  const drawH = srcH * fit
  const cx = matte.contentX + matte.contentW / 2 + panX
  const cy = matte.contentY + matte.contentH / 2 + panY

  ctx.save()
  ctx.translate(cx, cy)
  if (rotation !== 0) {
    ctx.rotate((rotation * Math.PI) / 180)
  }
  if (flipH) {
    ctx.scale(-1, 1)
  }
  ctx.drawImage(source, -drawW / 2, -drawH / 2, drawW, drawH)
  ctx.restore()
}

function drawMonitorGuides(
  ctx: CanvasRenderingContext2D,
  matte: { contentX: number; contentY: number; contentW: number; contentH: number },
  mode: MonitorGuideMode,
) {
  ctx.save()
  ctx.strokeStyle = 'rgba(255, 224, 130, 0.55)'
  ctx.lineWidth = 1.25
  const { contentX: x, contentY: y, contentW: w, contentH: h } = matte

  if (mode === 'thirds') {
    ctx.beginPath()
    ctx.moveTo(x + w / 3, y)
    ctx.lineTo(x + w / 3, y + h)
    ctx.moveTo(x + (2 * w) / 3, y)
    ctx.lineTo(x + (2 * w) / 3, y + h)
    ctx.moveTo(x, y + h / 3)
    ctx.lineTo(x + w, y + h / 3)
    ctx.moveTo(x, y + (2 * h) / 3)
    ctx.lineTo(x + w, y + (2 * h) / 3)
    ctx.stroke()
  } else if (mode === 'crosshair') {
    const cx = x + w / 2
    const cy = y + h / 2
    const arm = Math.min(w, h) * 0.08
    ctx.beginPath()
    ctx.moveTo(cx - arm, cy)
    ctx.lineTo(cx + arm, cy)
    ctx.moveTo(cx, cy - arm)
    ctx.lineTo(cx, cy + arm)
    ctx.stroke()
  } else if (mode === 'safe') {
    // Action safe (90%) and Title safe (80%)
    ctx.strokeRect(x + w * 0.05, y + h * 0.05, w * 0.9, h * 0.9)
    ctx.setLineDash([6, 4])
    ctx.strokeRect(x + w * 0.1, y + h * 0.1, w * 0.8, h * 0.8)
  } else if (mode === 'scope239') {
    // 2.39:1 extraction framelines inside 16:9 / open-gate test footage
    const targetH = w / 2.39
    if (targetH < h) {
      const barH = (h - targetH) / 2
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)'
      ctx.fillRect(x, y, w, barH)
      ctx.fillRect(x, y + h - barH, w, barH)
      ctx.strokeRect(x, y + barH, w, targetH)
    }
  }
  ctx.restore()
}

function drawClipSlateCard(
  ctx: CanvasRenderingContext2D,
  matte: { contentX: number; contentY: number; contentW: number; contentH: number },
  headline: string,
  subtext: string,
  uiFont: string,
  unit: number,
) {
  ctx.fillStyle = 'rgb(22, 22, 26)'
  ctx.fillRect(matte.contentX, matte.contentY, matte.contentW, matte.contentH)

  ctx.strokeStyle = 'rgba(255, 180, 84, 0.45)'
  ctx.lineWidth = Math.max(1, Math.round(unit * 0.12))
  const inset = Math.round(unit * 1.4)
  ctx.strokeRect(
    matte.contentX + inset,
    matte.contentY + inset,
    Math.max(1, matte.contentW - inset * 2),
    Math.max(1, matte.contentH - inset * 2),
  )

  const cx = matte.contentX + matte.contentW / 2
  const cy = matte.contentY + matte.contentH / 2
  const titlePt = Math.max(14, Math.round(unit * 1.55))
  ctx.fillStyle = 'rgb(245, 245, 242)'
  ctx.font = `700 ${titlePt}pt ${uiFont}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const lines = wrapText(ctx, headline || 'Pre-vis Slate', matte.contentW - inset * 3)
  const lineH = Math.round(titlePt * 1.5)
  const startY = cy - ((lines.length - 1) * lineH) / 2 - (subtext ? lineH * 0.35 : 0)
  lines.forEach((line, idx) => {
    ctx.fillText(line, cx, startY + idx * lineH)
  })

  if (subtext.trim()) {
    const subPt = Math.max(10, Math.round(unit * 0.85))
    ctx.fillStyle = 'rgb(176, 176, 170)'
    ctx.font = `400 ${subPt}pt ${uiFont}`
    ctx.fillText(subtext.trim(), cx, startY + lines.length * lineH + Math.round(unit * 0.6), matte.contentW - inset * 3)
  }
}

function drawScreeningSlate(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  matte: { contentX: number; contentY: number; contentW: number; contentH: number; bars: Array<{ x: number; y: number; w: number; h: number }> },
  projectTitle: string,
  sequence: PrevisSequence,
  uiFont: string,
  scriptFont: string,
  unit: number,
) {
  ctx.fillStyle = 'rgb(16, 16, 19)'
  ctx.fillRect(0, 0, width, height)

  const cx = width / 2
  const cy = height / 2
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  ctx.fillStyle = 'rgb(255, 180, 84)'
  ctx.font = `700 ${Math.max(10, Math.round(unit * 0.85))}pt ${scriptFont}`
  ctx.fillText('PRE-PRODUCTION SCREENING', cx, cy - unit * 4.2)

  ctx.fillStyle = 'rgb(245, 245, 242)'
  ctx.font = `700 ${Math.max(18, Math.round(unit * 2.1))}pt ${uiFont}`
  ctx.fillText(projectTitle || 'Untitled Project', cx, cy - unit * 1.6, matte.contentW * 0.85)

  ctx.fillStyle = 'rgb(212, 212, 206)'
  ctx.font = `600 ${Math.max(13, Math.round(unit * 1.2))}pt ${uiFont}`
  ctx.fillText(sequence.name, cx, cy + unit * 0.9, matte.contentW * 0.85)

  const runtime = formatSmpteTimecode(sequenceDurationSec(sequence), sequence.fps, 0)
  const meta = `${sequence.fps} FPS  ·  ${sequence.aspectRatio}  ·  TRT ${runtime}  ·  ${new Date().toISOString().slice(0, 10)}`
  ctx.fillStyle = 'rgb(160, 160, 156)'
  ctx.font = `500 ${Math.max(10, Math.round(unit * 0.8))}pt ${scriptFont}`
  ctx.fillText(meta, cx, cy + unit * 3.6)

  ctx.fillStyle = 'rgb(0, 0, 0)'
  for (const bar of matte.bars) {
    ctx.fillRect(bar.x, bar.y, bar.w, bar.h)
  }
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/)
  if (words.length === 0) return ['']
  const lines: string[] = []
  let current = words[0]!
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]!}`
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate
    } else {
      lines.push(current)
      current = words[i]!
    }
  }
  lines.push(current)
  return lines.slice(0, 4)
}

/**
 * Render a full nonlinear PrevisSequence to a screening video file (MP4 or WebM)
 * with composited multi-track video, transitions, aspect mattes, optional pre-roll slate & burn-in,
 * and mixed multi-track Web Audio.
 */
const MAX_AUDIO_DECODE_BYTES = 128 * 1024 * 1024 // Guard against OOM on massive camera MP4s

export async function renderScreeningVideo(options: ScreeningRenderOptions): Promise<ScreeningRenderResult> {
  const { project, format, resolution, includeSlate, includeBurnIn, includeAudio, range, onProgress, signal } =
    options
  const sequence =
    range && range.outSec > range.inSec
      ? sliceSequenceToRange(options.sequence, range.inSec, range.outSec)
      : options.sequence

  const picked = resolveVideoMime(format)
  if (!picked) {
    throw new Error(copy.previsVideoUnsupported)
  }

  const timelineSec = sequenceDurationSec(sequence)
  if (sequence.clips.length === 0 || timelineSec <= 0) {
    throw new Error(copy.previsEmptyTimeline)
  }

  const preRollSec = includeSlate ? 2 : 0
  const totalRenderSec = preRollSec + timelineSec
  const dims = resolutionDimensions(resolution)
  // Cap canvas dimensions to 1920x1080 for smooth real-time browser MediaRecorder encoding
  const width = Math.min(dims.width, 1920)
  const height = Math.min(dims.height, 1080)

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error(copy.previsVideoUnsupported)

  const objectUrls: string[] = []
  const imagesByHash = new Map<string, HTMLImageElement>()
  const videosByHash = new Map<string, HTMLVideoElement>()
  const videosByClipId = new Map<string, HTMLVideoElement>()
  const rawAudioBuffers = new Map<string, ArrayBuffer>()

  let audioCtx: AudioContext | null = null
  const audioSources: AudioBufferSourceNode[] = []

  try {
    // 1. Preload all referenced media blobs from IndexedDB (per-clip video instances prevent simultaneous collision)
    const neededHashes = new Set<string>()
    const audibleHashes = new Set<string>()
    const videoClipsByHash = new Map<string, string[]>()
    for (const clip of sequence.clips) {
      if (!clip.mediaHash) continue
      neededHashes.add(clip.mediaHash)
      if (clip.kind === 'video') {
        const list = videoClipsByHash.get(clip.mediaHash) ?? []
        list.push(clip.id)
        videoClipsByHash.set(clip.mediaHash, list)
      }
      if (includeAudio && !clip.muted && !clip.freezeFrame && clip.hasAudio !== false && (clip.kind === 'audio' || clip.kind === 'video')) {
        audibleHashes.add(clip.mediaHash)
      }
    }

    for (const hash of neededHashes) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
      const stored = await getMedia(hash)
      if (!stored) continue
      const mime = stored.mime.toLowerCase()
      if (mime.startsWith('image/')) {
        const loaded = await loadImageFromBuffer(stored.data, stored.mime)
        if (loaded) imagesByHash.set(hash, loaded)
      } else if (mime.startsWith('video/')) {
        const url = URL.createObjectURL(new Blob([stored.data], { type: stored.mime }))
        objectUrls.push(url)
        const clipIds = videoClipsByHash.get(hash) ?? []
        for (let i = 0; i < Math.max(1, clipIds.length); i += 1) {
          const loadedVid = await loadVideoFromUrl(url)
          if (loadedVid) {
            if (i === 0) videosByHash.set(hash, loadedVid)
            const cid = clipIds[i]
            if (cid) videosByClipId.set(cid, loadedVid)
          }
        }
        if (audibleHashes.has(hash) && stored.data.byteLength <= MAX_AUDIO_DECODE_BYTES) {
          rawAudioBuffers.set(hash, stored.data)
        }
      } else if (mime.startsWith('audio/') && audibleHashes.has(hash) && stored.data.byteLength <= MAX_AUDIO_DECODE_BYTES) {
        rawAudioBuffers.set(hash, stored.data)
      }
    }

    // Pre-seek each video clip to its initial sourceInSec so frame 1 on cuts is decoded and crisp
    for (const clip of sequence.clips) {
      if (clip.kind !== 'video') continue
      const vid = videosByClipId.get(clip.id)
      if (vid && vid.readyState >= 1) {
        await seekVideoOnce(vid, Math.max(0, Math.min(vid.duration || clip.sourceInSec, clip.sourceInSec)))
      }
    }

    // 2. Build combined video + mixed audio MediaStream
    const fps = Math.round(sequence.fps)
    const canvasStream = canvas.captureStream(fps)
    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()]

    if (includeAudio && rawAudioBuffers.size > 0) {
      const AudioCtor =
        window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (AudioCtor) {
        audioCtx = new AudioCtor()
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => undefined)
        }
        const dest = audioCtx.createMediaStreamDestination()
        const decoded = new Map<string, AudioBuffer>()

        for (const [hash, buf] of rawAudioBuffers.entries()) {
          try {
            const audioBuf = await audioCtx.decodeAudioData(buf.slice(0))
            decoded.set(hash, audioBuf)
          } catch {
            // Video files without an audio stream or unsupported codec are skipped silently.
          }
        }

        const trackById = new Map(sequence.tracks.map((track) => [track.id, track]))
        const origin = audioCtx.currentTime + 0.05
        for (const clip of sequence.clips) {
          if (clip.muted || clip.freezeFrame || clip.hasAudio === false || !clip.mediaHash) continue
          if (clip.kind !== 'audio' && clip.kind !== 'video') continue
          const track = trackById.get(clip.trackId)
          if (!track || !isTrackActive(sequence, track)) continue
          const audioBuf = decoded.get(clip.mediaHash)
          if (!audioBuf) continue

          const speed = clipPlaybackSpeed(clip)
          const source = audioCtx.createBufferSource()
          source.buffer = audioBuf
          source.playbackRate.value = speed
          const gainNode = audioCtx.createGain()
          const targetGain = Math.max(0, Math.min(2, (clip.volume ?? 1) * track.volume))
          const clipWhen = origin + preRollSec + clip.startSec
          const offset = Math.max(0, Math.min(audioBuf.duration, clip.sourceInSec))
          const maxSourceDur = Math.max(0, audioBuf.duration - offset)
          const dur = Math.max(0.05, Math.min(clip.durationSec, maxSourceDur / Math.max(0.1, speed)))

          gainNode.gain.setValueAtTime(targetGain, clipWhen)
          if (clip.transitionIn && clip.transitionIn.type !== 'cut' && clip.transitionIn.durationSec > 0) {
            const fade = Math.min(clip.transitionIn.durationSec, dur / 2)
            gainNode.gain.setValueAtTime(0, clipWhen)
            gainNode.gain.linearRampToValueAtTime(targetGain, clipWhen + fade)
          }
          if (clip.transitionOut && clip.transitionOut.type !== 'cut' && clip.transitionOut.durationSec > 0) {
            const fade = Math.min(clip.transitionOut.durationSec, dur / 2)
            gainNode.gain.setValueAtTime(targetGain, clipWhen + dur - fade)
            gainNode.gain.linearRampToValueAtTime(0, clipWhen + dur)
          }

          source.connect(gainNode)
          gainNode.connect(dest)
          source.start(clipWhen, offset, dur * speed)
          audioSources.push(source)
        }

        if (audioSources.length > 0) {
          for (const audioTrack of dest.stream.getAudioTracks()) {
            tracks.push(audioTrack)
          }
        }
      }
    }

    const combinedStream = new MediaStream(tracks)
    const recorder = new MediaRecorder(combinedStream, {
      mimeType: picked.mimeType,
      videoBitsPerSecond: width >= 1920 ? 6_000_000 : 3_500_000,
    })
    const chunks: Blob[] = []
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data)
    }

    const recorded = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: picked.mimeType }))
      recorder.onerror = () => reject(new Error(copy.previsVideoUnsupported))
    })

    const sceneLabels = new Map(project.scenes.map((scene) => [scene.id, `Sc ${scene.number}`]))
    const { uiFont, scriptFont } = readCanvasFonts()

    recorder.start(250)
    const startedAt = performance.now()

    await new Promise<void>((resolve, reject) => {
      let finished = false
      const cleanupAndStop = (aborted: boolean) => {
        if (finished) return
        finished = true
        for (const video of videosByClipId.values()) {
          video.pause()
        }
        for (const video of videosByHash.values()) {
          video.pause()
        }
        if (recorder.state !== 'inactive') {
          recorder.stop()
        }
        if (aborted) reject(new DOMException('Aborted', 'AbortError'))
        else resolve()
      }

      if (signal) {
        signal.addEventListener('abort', () => cleanupAndStop(true), { once: true })
      }

      const tick = () => {
        if (finished) return
        if (signal?.aborted) {
          cleanupAndStop(true)
          return
        }
        const elapsedSec = (performance.now() - startedAt) / 1000
        onProgress?.(Math.min(1, elapsedSec / totalRenderSec))

        if (elapsedSec < preRollSec) {
          drawCompositeFrame({
            ctx,
            width,
            height,
            projectTitle: project.title,
            sequence,
            sceneLabels,
            timeSec: 0,
            imagesByHash,
            videosByHash,
            videosByClipId,
            showBurnIn: includeBurnIn,
            slateMode: true,
            uiFont,
            scriptFont,
          })
        } else {
          const timelineTime = Math.min(timelineSec, elapsedSec - preRollSec)
          const layers = activeVideoClipsAt(sequence, timelineTime)
          const activeClipIds = new Set<string>()
          for (const layer of layers) {
            if (layer.clip.kind === 'video' && layer.clip.mediaHash) {
              activeClipIds.add(layer.clip.id)
              const vid = videosByClipId.get(layer.clip.id) ?? videosByHash.get(layer.clip.mediaHash)
              if (vid) {
                const speed = clipPlaybackSpeed(layer.clip)
                if (layer.clip.freezeFrame || speed === 0) {
                  if (!vid.paused) vid.pause()
                  if (Math.abs(vid.currentTime - layer.sourceSec) > 0.05) {
                    try {
                      vid.currentTime = Math.max(0, Math.min(vid.duration || layer.sourceSec, layer.sourceSec))
                    } catch {
                      // Ignore seek error
                    }
                  }
                } else {
                  if (Math.abs(vid.playbackRate - speed) > 0.02) {
                    try {
                      vid.playbackRate = Math.max(0.1, Math.min(8, speed))
                    } catch {
                      // Browser playbackRate bounds
                    }
                  }
                  if (Math.abs(vid.currentTime - layer.sourceSec) > 0.2) {
                    try {
                      vid.currentTime = Math.max(0, Math.min(vid.duration || layer.sourceSec, layer.sourceSec))
                    } catch {
                      // Ignore out-of-range seek on streaming media.
                    }
                  }
                  if (vid.paused) {
                    void vid.play().catch(() => undefined)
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

          drawCompositeFrame({
            ctx,
            width,
            height,
            projectTitle: project.title,
            sequence,
            sceneLabels,
            timeSec: timelineTime,
            imagesByHash,
            videosByHash,
            videosByClipId,
            showBurnIn: includeBurnIn,
            slateMode: false,
            uiFont,
            scriptFont,
          })
        }

        if (elapsedSec >= totalRenderSec) {
          onProgress?.(1)
          cleanupAndStop(false)
          return
        }
        requestAnimationFrame(tick)
      }

      requestAnimationFrame(tick)
    })

    for (const track of combinedStream.getTracks()) {
      track.stop()
    }
    const blob = await recorded
    return { blob, mimeType: picked.mimeType, ext: picked.ext }
  } finally {
    for (const src of audioSources) {
      try {
        src.stop()
      } catch {
        // Already stopped.
      }
      src.disconnect()
    }
    if (audioCtx) {
      void audioCtx.close().catch(() => undefined)
    }
    for (const url of objectUrls) {
      URL.revokeObjectURL(url)
    }
  }
}

export async function saveScreeningVideoFile(
  result: ScreeningRenderResult,
  projectTitle: string,
  sequenceName: string,
): Promise<'saved' | 'aborted'> {
  try {
    await fileSave(result.blob, {
      description: copy.fullName,
      extensions: [`.${result.ext}`],
      mimeTypes: [result.ext === 'mp4' ? 'video/mp4' : 'video/webm'],
      id: `avps-previs-screening-${result.ext}`,
      fileName: reportFileName(projectTitle, `previs screening ${sequenceName}`, result.ext),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

function loadImageFromBuffer(data: ArrayBuffer, mime: string): Promise<HTMLImageElement | null> {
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

function loadVideoFromUrl(url: string): Promise<HTMLVideoElement | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    const done = (ok: boolean) => {
      video.onloadeddata = null
      video.onerror = null
      resolve(ok ? video : null)
    }
    video.onloadeddata = () => done(true)
    video.onerror = () => done(false)
    video.src = url
    video.load()
  })
}

function seekVideoOnce(video: HTMLVideoElement, targetSec: number): Promise<void> {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - targetSec) < 0.02) {
      resolve()
      return
    }
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      video.removeEventListener('seeked', finish)
      resolve()
    }
    const timer = window.setTimeout(finish, 250)
    video.addEventListener(
      'seeked',
      () => {
        window.clearTimeout(timer)
        finish()
      },
      { once: true },
    )
    try {
      video.currentTime = targetSec
    } catch {
      window.clearTimeout(timer)
      finish()
    }
  })
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}

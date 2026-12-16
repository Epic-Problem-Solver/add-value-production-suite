import { fileSave } from 'browser-fs-access'
import { reportFileName } from '../files/name'
import {
  formatFeetFrames,
  type AspectRatio,
  type CameraRect,
  type Project,
  type Storyboard,
  type StoryboardCameraMove,
  type StoryboardFrame,
} from '../model'
import { copy } from '../ui/copy'

export const DEFAULT_FRAME_DURATION_SEC = 3
export const DEFAULT_FPS = 24

export const cameraMovePresetIds = [
  'none',
  'truck-in',
  'truck-out',
  'pan-right',
  'pan-left',
  'tilt-up',
  'tilt-down',
] as const
export type CameraMovePresetId = (typeof cameraMovePresetIds)[number]

export function cameraMoveFromPreset(preset: CameraMovePresetId): StoryboardCameraMove | undefined {
  switch (preset) {
    case 'truck-in':
      return {
        start: { x: 0, y: 0, w: 1, h: 1 },
        end: { x: 0.12, y: 0.12, w: 0.76, h: 0.76 },
        easing: 'ease-in-out',
      }
    case 'truck-out':
      return {
        start: { x: 0.12, y: 0.12, w: 0.76, h: 0.76 },
        end: { x: 0, y: 0, w: 1, h: 1 },
        easing: 'ease-in-out',
      }
    case 'pan-right':
      return {
        start: { x: 0, y: 0.08, w: 0.84, h: 0.84 },
        end: { x: 0.16, y: 0.08, w: 0.84, h: 0.84 },
        easing: 'ease-in-out',
      }
    case 'pan-left':
      return {
        start: { x: 0.16, y: 0.08, w: 0.84, h: 0.84 },
        end: { x: 0, y: 0.08, w: 0.84, h: 0.84 },
        easing: 'ease-in-out',
      }
    case 'tilt-up':
      return {
        start: { x: 0.08, y: 0.16, w: 0.84, h: 0.84 },
        end: { x: 0.08, y: 0, w: 0.84, h: 0.84 },
        easing: 'ease-in-out',
      }
    case 'tilt-down':
      return {
        start: { x: 0.08, y: 0, w: 0.84, h: 0.84 },
        end: { x: 0.08, y: 0.16, w: 0.84, h: 0.84 },
        easing: 'ease-in-out',
      }
    case 'none':
    default:
      return undefined
  }
}

export function detectCameraMovePreset(move: StoryboardCameraMove | undefined): CameraMovePresetId {
  if (!move) return 'none'
  const eps = 0.005
  for (const id of cameraMovePresetIds) {
    if (id === 'none') continue
    const candidate = cameraMoveFromPreset(id)
    if (!candidate) continue
    const match =
      Math.abs(move.start.x - candidate.start.x) < eps &&
      Math.abs(move.start.y - candidate.start.y) < eps &&
      Math.abs(move.start.w - candidate.start.w) < eps &&
      Math.abs(move.end.x - candidate.end.x) < eps &&
      Math.abs(move.end.y - candidate.end.y) < eps &&
      Math.abs(move.end.w - candidate.end.w) < eps
    if (match) return id
  }
  return 'truck-in'
}

/** Interpolate a normalized 2D camera crop rect at progress t in [0, 1]. */
export function interpolateCameraRect(move: StoryboardCameraMove, rawProgress: number): CameraRect {
  const clamped = Math.max(0, Math.min(1, rawProgress))
  const t =
    move.easing === 'linear'
      ? clamped
      : clamped < 0.5
        ? 2 * clamped * clamped
        : 1 - Math.pow(-2 * clamped + 2, 2) / 2
  const lerp = (a: number, b: number) => a + (b - a) * t
  const w = Math.max(0.05, Math.min(1, lerp(move.start.w, move.end.w)))
  const h = Math.max(0.05, Math.min(1, lerp(move.start.h, move.end.h)))
  const x = Math.max(0, Math.min(1 - w, lerp(move.start.x, move.end.x)))
  const y = Math.max(0, Math.min(1 - h, lerp(move.start.y, move.end.y)))
  return { x, y, w, h }
}

export function cameraRectToCssTransform(rect: CameraRect): string {
  const scale = 1 / Math.max(0.1, Math.min(rect.w, rect.h))
  return `scale(${scale.toFixed(4)}) translate(${(-rect.x * 100).toFixed(3)}%, ${(-rect.y * 100).toFixed(3)}%)`
}

export interface AnimaticSegment {
  frame: StoryboardFrame
  index: number
  startSec: number
  endSec: number
  durationSec: number
}

export interface MatteGeometry {
  contentX: number
  contentY: number
  contentW: number
  contentH: number
  bars: Array<{ x: number; y: number; w: number; h: number }>
}

/** Return a positive duration in seconds for a storyboard frame (defaults to 3s). */
export function frameDurationSec(frame: Pick<StoryboardFrame, 'durationSec'>): number {
  const value = frame.durationSec
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  return DEFAULT_FRAME_DURATION_SEC
}

/** Build ordered start/end segments for every frame on a storyboard. */
export function animaticTimeline(frames: readonly StoryboardFrame[]): AnimaticSegment[] {
  let cursor = 0
  return frames.map((frame, index) => {
    const durationSec = frameDurationSec(frame)
    const startSec = cursor
    const endSec = cursor + durationSec
    cursor = endSec
    return { frame, index, startSec, endSec, durationSec }
  })
}

/** Compute total animatic runtime in seconds. */
export function totalDurationSec(frames: readonly StoryboardFrame[]): number {
  return frames.reduce((sum, frame) => sum + frameDurationSec(frame), 0)
}

/** Find the active segment at a given playback timestamp. */
export function segmentAtTime(
  segments: readonly AnimaticSegment[],
  timeSec: number,
): AnimaticSegment | undefined {
  if (segments.length === 0) return undefined
  const clamped = Math.max(0, timeSec)
  for (const segment of segments) {
    if (clamped < segment.endSec) return segment
  }
  return segments[segments.length - 1]
}

/** Format seconds into SMPTE non-drop-frame timecode (HH:MM:SS:FF). */
export function formatTimecode(seconds: number, fps = DEFAULT_FPS): string {
  const safeFps = Math.max(1, Math.round(fps))
  const totalFrames = Math.max(0, Math.round(Math.max(0, seconds) * safeFps))
  const ff = totalFrames % safeFps
  const totalSeconds = Math.floor(totalFrames / safeFps)
  const ss = totalSeconds % 60
  const totalMinutes = Math.floor(totalSeconds / 60)
  const mm = totalMinutes % 60
  const hh = Math.floor(totalMinutes / 60)
  return [hh, mm, ss, ff].map((part) => String(part).padStart(2, '0')).join(':')
}

/** Numeric width/height ratio for a storyboard aspect ratio preset. */
export function aspectRatioValue(ratio: AspectRatio = '16:9'): number {
  switch (ratio) {
    case '2.39:1':
      return 2.39
    case '1.85:1':
      return 1.85
    case '4:3':
      return 4 / 3
    case '16:9':
    default:
      return 16 / 9
  }
}

/** Compute letterbox or pillarbox matte bar rectangles inside a canvas viewport. */
export function computeMatteBars(
  viewportW: number,
  viewportH: number,
  ratio: AspectRatio = '16:9',
): MatteGeometry {
  const target = aspectRatioValue(ratio)
  const current = viewportW / viewportH
  if (Math.abs(target - current) < 0.01) {
    return { contentX: 0, contentY: 0, contentW: viewportW, contentH: viewportH, bars: [] }
  }
  if (target > current) {
    // Letterbox (top & bottom matte bars)
    const contentH = viewportW / target
    const barH = (viewportH - contentH) / 2
    return {
      contentX: 0,
      contentY: barH,
      contentW: viewportW,
      contentH,
      bars: [
        { x: 0, y: 0, w: viewportW, h: barH },
        { x: 0, y: viewportH - barH, w: viewportW, h: barH },
      ],
    }
  }
  // Pillarbox (left & right matte bars)
  const contentW = viewportH * target
  const barW = (viewportW - contentW) / 2
  return {
    contentX: barW,
    contentY: 0,
    contentW,
    contentH: viewportH,
    bars: [
      { x: 0, y: 0, w: barW, h: viewportH },
      { x: viewportW - barW, y: 0, w: barW, h: viewportH },
    ],
  }
}

/** Export a storyboard sequence as a CMX 3600 EDL for DaVinci Resolve / Premiere Pro. */
export function storyboardToEdl(project: Project, board: Storyboard, fps = board.fps ?? DEFAULT_FPS): string {
  const title = sanitizeEdlText(`${project.title} ${board.name}`.trim() || 'ANIMATIC').slice(0, 64)
  const sceneById = new Map(project.scenes.map((scene) => [scene.id, scene]))
  const segments = animaticTimeline(board.frames)
  const lines: string[] = [`TITLE: ${title}`, 'FCM: NON-DROP FRAME', '']

  let eventNumber = 1
  for (const segment of segments) {
    const num = String(eventNumber).padStart(3, '0')
    eventNumber += 1
    const srcIn = formatTimecode(0, fps)
    const srcOut = formatTimecode(segment.durationSec, fps)
    const recIn = formatTimecode(segment.startSec, fps)
    const recOut = formatTimecode(segment.endSec, fps)
    lines.push(`${num}  AX       V     C        ${srcIn} ${srcOut} ${recIn} ${recOut}`)
    const clipName = sanitizeEdlText(
      `Frame ${segment.frame.number || String(segment.index + 1)} - ${segment.frame.title || 'Untitled'}`,
    )
    lines.push(`* FROM CLIP NAME: ${clipName}`)
    const scene = segment.frame.sceneId ? sceneById.get(segment.frame.sceneId) : undefined
    const commentParts = [
      scene ? `SC ${scene.number}` : '',
      segment.frame.shotSize ?? '',
      segment.frame.notes,
    ]
      .map((part) => sanitizeEdlText(part))
      .filter((part) => part.length > 0)
    if (commentParts.length > 0) {
      lines.push(`* COMMENT: ${commentParts.join(' | ')}`)
    }
  }

  for (const track of board.audioTracks ?? []) {
    if (track.muted) continue
    const num = String(eventNumber).padStart(3, '0')
    eventNumber += 1
    const recIn = formatTimecode(track.startSec, fps)
    const recOut = formatTimecode(Math.max(track.startSec + 1, totalDurationSec(board.frames)), fps)
    const srcIn = formatTimecode(0, fps)
    const srcOut = formatTimecode(Math.max(1, totalDurationSec(board.frames) - track.startSec), fps)
    lines.push(`${num}  AX       AA    C        ${srcIn} ${srcOut} ${recIn} ${recOut}`)
    lines.push(`* FROM CLIP NAME: ${sanitizeEdlText(track.name)} (${track.kind.toUpperCase()})`)
  }

  return `${lines.join('\r\n')}\r\n`
}

export async function saveEdlFile(
  edl: string,
  projectTitle: string,
  boardName: string,
): Promise<'saved' | 'aborted'> {
  try {
    await fileSave(new Blob([edl], { type: 'text/plain;charset=utf-8' }), {
      description: copy.fullName,
      extensions: ['.edl'],
      mimeTypes: ['text/plain'],
      id: 'avps-animatic-edl',
      fileName: reportFileName(projectTitle, `animatic ${boardName}`, 'edl'),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

export async function saveWebmFile(
  blob: Blob,
  projectTitle: string,
  boardName: string,
): Promise<'saved' | 'aborted'> {
  try {
    await fileSave(blob, {
      description: copy.fullName,
      extensions: ['.webm'],
      mimeTypes: ['video/webm'],
      id: 'avps-animatic-webm',
      fileName: reportFileName(projectTitle, `animatic ${boardName}`, 'webm'),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

/** Check whether the browser supports offscreen canvas WebM recording. */
export function webmExportSupported(): boolean {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') return false
  if (typeof HTMLCanvasElement === 'undefined') return false
  if (typeof HTMLCanvasElement.prototype.captureStream !== 'function') return false
  return MediaRecorder.isTypeSupported('video/webm') || MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
}

/** Render a storyboard animatic to a timed WebM Blob using Canvas + MediaRecorder. */
export async function renderAnimaticWebm(options: {
  board: Storyboard
  sceneLabels: ReadonlyMap<string, string>
  imagesByHash: ReadonlyMap<string, HTMLImageElement>
  showOverlay: boolean
  fps?: number
}): Promise<Blob> {
  if (!webmExportSupported()) {
    throw new Error(copy.animaticWebmUnsupported)
  }
  const { board, sceneLabels, imagesByHash, showOverlay, fps = board.fps ?? DEFAULT_FPS } = options
  const segments = animaticTimeline(board.frames)
  const totalSec = totalDurationSec(board.frames)
  if (segments.length === 0 || totalSec <= 0) {
    throw new Error(copy.animaticEmpty)
  }

  const width = 960
  const height = 540
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error(copy.animaticWebmUnsupported)

  const stream = canvas.captureStream(fps)
  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
    ? 'video/webm;codecs=vp8'
    : 'video/webm'
  const recorder = new MediaRecorder(stream, { mimeType })
  const chunks: Blob[] = []
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data)
  }

  const done = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }))
    recorder.onerror = () => reject(new Error(copy.animaticWebmUnsupported))
  })

  const uiFont =
    typeof document !== 'undefined'
      ? getComputedStyle(document.documentElement).getPropertyValue('--font-ui').trim()
      : ''
  const scriptFont =
    typeof document !== 'undefined'
      ? getComputedStyle(document.documentElement).getPropertyValue('--font-script').trim()
      : ''
  const matte = computeMatteBars(width, height, board.aspectRatio ?? '16:9')

  recorder.start()
  const startedAt = performance.now()

  await new Promise<void>((resolve) => {
    const step = () => {
      const elapsedSec = (performance.now() - startedAt) / 1000
      const clampedSec = Math.min(totalSec, elapsedSec)
      const active = segmentAtTime(segments, clampedSec)

      ctx.fillStyle = 'rgb(14, 14, 16)'
      ctx.fillRect(0, 0, width, height)

      if (active) {
        const img = active.frame.image ? imagesByHash.get(active.frame.image) : undefined
        if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
          const progress =
            active.durationSec > 0 ? Math.max(0, Math.min(1, (clampedSec - active.startSec) / active.durationSec)) : 0
          const crop = active.frame.cameraMove
            ? interpolateCameraRect(active.frame.cameraMove, progress)
            : { x: 0, y: 0, w: 1, h: 1 }
          const srcX = crop.x * img.naturalWidth
          const srcY = crop.y * img.naturalHeight
          const srcW = crop.w * img.naturalWidth
          const srcH = crop.h * img.naturalHeight
          const scale = Math.min(matte.contentW / srcW, matte.contentH / srcH)
          const drawW = srcW * scale
          const drawH = srcH * scale
          ctx.drawImage(
            img,
            srcX,
            srcY,
            srcW,
            srcH,
            matte.contentX + (matte.contentW - drawW) / 2,
            matte.contentY + (matte.contentH - drawH) / 2,
            drawW,
            drawH,
          )
        } else {
          ctx.fillStyle = 'rgb(240, 240, 238)'
          ctx.font = `600 1.75rem ${uiFont || 'inherit'}`
          ctx.textAlign = 'center'
          ctx.fillText(
            `Frame ${active.frame.number || String(active.index + 1)} — ${active.frame.title}`,
            width / 2,
            height / 2,
          )
          ctx.textAlign = 'start'
        }

        ctx.fillStyle = 'rgb(0, 0, 0)'
        for (const bar of matte.bars) {
          ctx.fillRect(bar.x, bar.y, bar.w, bar.h)
        }

        if (showOverlay) {
          const sceneTag = active.frame.sceneId ? sceneLabels.get(active.frame.sceneId) ?? '' : ''
          const caption = [`#${active.frame.number}`, sceneTag, active.frame.shotSize ?? '', active.frame.title]
            .filter(Boolean)
            .join(' · ')
          ctx.fillStyle = 'rgba(0, 0, 0, 0.72)'
          ctx.fillRect(16, height - 52, width - 32, 36)
          ctx.fillStyle = 'rgb(255, 255, 255)'
          ctx.font = `600 0.95rem ${uiFont || 'inherit'}`
          ctx.fillText(caption, 28, height - 29)
          const frameCount = Math.round(clampedSec * fps)
          ctx.font = `600 0.95rem ${scriptFont || uiFont || 'inherit'}`
          ctx.textAlign = 'right'
          ctx.fillText(
            `${formatTimecode(clampedSec, fps)} · ${frameCount}f · ${formatFeetFrames(frameCount)}`,
            width - 28,
            height - 29,
          )
          ctx.textAlign = 'start'
        }
      }

      if (elapsedSec >= totalSec) {
        recorder.stop()
        resolve()
        return
      }
      requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  })

  stream.getTracks().forEach((track) => track.stop())
  return done
}

function sanitizeEdlText(value: string): string {
  return value.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim()
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}

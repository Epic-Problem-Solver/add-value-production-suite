import { getMedia } from '../store/db'
import { DEFAULT_STILL_DURATION_SEC } from './previs-timeline'

export interface ProbedMediaInfo {
  durationSec: number
  hasAudio?: boolean
  width?: number
  height?: number
}

const probeCacheByHash = new Map<string, ProbedMediaInfo>()

/** Compute a clip volume gain (clamped 0.1..2.0) that normalizes peak audio amplitude toward `targetPeak` (-1 dBFS default). */
export function computeNormalizeGain(
  channels: readonly Float32Array[],
  targetPeak = 0.89,
): number {
  let maxPeak = 0
  for (const data of channels) {
    for (let i = 0; i < data.length; i += 1) {
      const abs = Math.abs(data[i]!)
      if (abs > maxPeak) maxPeak = abs
    }
  }
  if (maxPeak < 1e-4) return 1
  const raw = targetPeak / maxPeak
  return Number(Math.max(0.1, Math.min(2, raw)).toFixed(2))
}

/** Compute normalize gain directly from a Web Audio `AudioBuffer`. */
export function computeBufferNormalizeGain(buffer: AudioBuffer, targetPeak = 0.89): number {
  const channels: Float32Array[] = []
  for (let ch = 0; ch < buffer.numberOfChannels; ch += 1) {
    channels.push(buffer.getChannelData(ch))
  }
  return computeNormalizeGain(channels, targetPeak)
}

/** Extract compact `[0..1]` peak amplitude bars for rendering timeline clip waveforms. */
export function extractWaveformPeaks(buffer: AudioBuffer, bars = 48): number[] {
  const count = Math.max(8, Math.min(128, Math.round(bars)))
  const data = buffer.numberOfChannels > 0 ? buffer.getChannelData(0) : null
  if (!data || data.length === 0) return new Array<number>(count).fill(0.15)

  const step = Math.max(1, Math.floor(data.length / count))
  const peaks: number[] = []
  let maxPeak = 0.01
  for (let b = 0; b < count; b += 1) {
    const start = b * step
    const end = Math.min(data.length, start + step)
    let localMax = 0
    // Sample stride keeps extraction sub-millisecond even on long scratch dialogue tracks
    const stride = Math.max(1, Math.floor((end - start) / 64))
    for (let i = start; i < end; i += stride) {
      const abs = Math.abs(data[i]!)
      if (abs > localMax) localMax = abs
    }
    if (localMax > maxPeak) maxPeak = localMax
    peaks.push(localMax)
  }
  return peaks.map((val) => Math.max(0.08, Math.min(1, val / maxPeak)))
}

/** Probe duration, dimensions, and audio-track presence of a local video/audio File or Blob. */
export function probeMediaFileInfo(file: Blob, kind: 'video' | 'audio'): Promise<ProbedMediaInfo> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || typeof URL === 'undefined') {
      resolve({ durationSec: DEFAULT_STILL_DURATION_SEC })
      return
    }
    const url = URL.createObjectURL(file)
    const el = document.createElement(kind)
    el.preload = 'metadata'
    const finish = (ok: boolean) => {
      el.onloadedmetadata = null
      el.onerror = null
      const dur = ok && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : DEFAULT_STILL_DURATION_SEC
      let hasAudio: boolean | undefined = kind === 'audio' ? true : undefined
      let width: number | undefined
      let height: number | undefined
      if (ok && kind === 'video') {
        const vid = el as HTMLVideoElement & {
          mozHasAudio?: boolean
          audioTracks?: { length: number }
        }
        if (vid.videoWidth > 0 && vid.videoHeight > 0) {
          width = vid.videoWidth
          height = vid.videoHeight
        }
        if (typeof vid.mozHasAudio === 'boolean') {
          hasAudio = vid.mozHasAudio
        } else if (vid.audioTracks && typeof vid.audioTracks.length === 'number') {
          hasAudio = vid.audioTracks.length > 0
        }
      }
      URL.revokeObjectURL(url)
      resolve({
        durationSec: dur,
        ...(typeof hasAudio === 'boolean' ? { hasAudio } : {}),
        ...(typeof width === 'number' ? { width } : {}),
        ...(typeof height === 'number' ? { height } : {}),
      })
    }
    el.onloadedmetadata = () => finish(true)
    el.onerror = () => finish(false)
    el.src = url
  })
}

/** Cached media probe for IndexedDB blobs by SHA-256 hash so large test takes aren't reloaded repeatedly. */
export async function probeStoredMediaInfo(hash: string, kind: 'video' | 'audio'): Promise<ProbedMediaInfo> {
  const cached = probeCacheByHash.get(hash)
  if (cached) return cached
  const stored = await getMedia(hash)
  if (!stored) return { durationSec: DEFAULT_STILL_DURATION_SEC }
  const info = await probeMediaFileInfo(new Blob([stored.data], { type: stored.mime }), kind)
  probeCacheByHash.set(hash, info)
  return info
}

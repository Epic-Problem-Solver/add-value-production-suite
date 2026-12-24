import { useEffect, useRef, useState, type RefObject } from 'react'
import { getMedia } from '../store/db'

/** Render an image stored in IndexedDB by SHA-256 hash, revoking its object URL on unmount. */
export function MediaThumb({
  hash,
  alt,
  className = 'media-thumb',
}: {
  hash: string | undefined
  alt: string
  className?: string
}) {
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!hash) return
    let cancel = false
    let active: string | null = null
    getMedia(hash)
      .then((item) => {
        if (!item) return
        const next = URL.createObjectURL(new Blob([item.data], { type: item.mime }))
        if (cancel) {
          URL.revokeObjectURL(next)
          return
        }
        active = next
        setUrl(next)
      })
      .catch(() => undefined)
    return () => {
      cancel = true
      if (active) URL.revokeObjectURL(active)
      setUrl(null)
    }
  }, [hash])

  if (!hash || !url) return null
  return <img className={className} src={url} alt={alt} />
}

/** Render a still, hover-scrubbable video poster, or empty slot for previs bin media. */
export function MediaPoster({
  hash,
  mime,
  alt,
  className = 'media-thumb',
}: {
  hash: string | undefined
  mime?: string
  alt: string
  className?: string
}) {
  const [url, setUrl] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const kind = mime?.toLowerCase() ?? ''

  useEffect(() => {
    if (!hash) return
    let cancel = false
    let active: string | null = null
    getMedia(hash)
      .then((item) => {
        if (!item) return
        const next = URL.createObjectURL(new Blob([item.data], { type: item.mime }))
        if (cancel) {
          URL.revokeObjectURL(next)
          return
        }
        active = next
        setUrl(next)
      })
      .catch(() => undefined)
    return () => {
      cancel = true
      if (active) URL.revokeObjectURL(active)
      setUrl(null)
    }
  }, [hash])

  if (!hash || !url) return null
  if (kind.startsWith('video/')) {
    return (
      <video
        ref={videoRef}
        className={className}
        src={url}
        muted
        playsInline
        preload="metadata"
        aria-label={alt}
        onPointerMove={(event) => {
          const vid = videoRef.current
          if (!vid || !Number.isFinite(vid.duration) || vid.duration <= 0) return
          const rect = event.currentTarget.getBoundingClientRect()
          if (rect.width <= 0) return
          const frac = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
          try {
            vid.currentTime = frac * vid.duration
          } catch {
            // Ignore seek while loading metadata
          }
        }}
        onPointerLeave={() => {
          const vid = videoRef.current
          if (!vid || !Number.isFinite(vid.duration) || vid.duration <= 0) return
          try {
            vid.currentTime = 0
          } catch {
            // Ignore reset seek error
          }
        }}
      />
    )
  }
  if (kind.startsWith('audio/')) return null
  return <img className={className} src={url} alt={alt} />
}

/** Render a local video or audio clip stored in IndexedDB by SHA-256 hash. */
export function MediaPlayer({
  hash,
  title,
  className = 'casting-media-player',
  mediaRef,
  onTimeUpdate,
}: {
  hash: string | undefined
  title: string
  className?: string
  mediaRef?: RefObject<HTMLMediaElement | null>
  onTimeUpdate?: (timeSec: number, durationSec: number) => void
}) {
  const [media, setMedia] = useState<{ url: string; mime: string } | null>(null)

  useEffect(() => {
    if (!hash) return
    let cancel = false
    let active: string | null = null
    getMedia(hash)
      .then((item) => {
        if (!item) return
        const next = URL.createObjectURL(new Blob([item.data], { type: item.mime }))
        if (cancel) {
          URL.revokeObjectURL(next)
          return
        }
        active = next
        setMedia({ url: next, mime: item.mime })
      })
      .catch(() => undefined)
    return () => {
      cancel = true
      if (active) URL.revokeObjectURL(active)
      setMedia(null)
    }
  }, [hash])

  if (!hash || !media) return null
  if (media.mime.startsWith('audio/')) {
    return (
      <audio
        ref={mediaRef as RefObject<HTMLAudioElement | null> | undefined}
        className={className}
        src={media.url}
        controls
        aria-label={title}
        onTimeUpdate={(event) =>
          onTimeUpdate?.(event.currentTarget.currentTime, Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)
        }
        onLoadedMetadata={(event) =>
          onTimeUpdate?.(event.currentTarget.currentTime, Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)
        }
      />
    )
  }
  if (media.mime.startsWith('image/')) {
    return <img className={className} src={media.url} alt={title} />
  }
  return (
    <video
      ref={mediaRef as RefObject<HTMLVideoElement | null> | undefined}
      className={className}
      src={media.url}
      controls
      preload="metadata"
      aria-label={title}
      onTimeUpdate={(event) =>
        onTimeUpdate?.(event.currentTarget.currentTime, Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)
      }
      onLoadedMetadata={(event) =>
        onTimeUpdate?.(event.currentTarget.currentTime, Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)
      }
    />
  )
}

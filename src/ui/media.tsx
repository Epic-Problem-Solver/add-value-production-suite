import { useEffect, useState } from 'react'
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

/** Render a local video or audio clip stored in IndexedDB by SHA-256 hash. */
export function MediaPlayer({
  hash,
  title,
  className = 'casting-media-player',
}: {
  hash: string | undefined
  title: string
  className?: string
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
    return <audio className={className} src={media.url} controls aria-label={title} />
  }
  return <video className={className} src={media.url} controls preload="metadata" aria-label={title} />
}

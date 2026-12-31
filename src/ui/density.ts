import { copy } from './copy'

export type DensityMode = 'roomy' | 'compact' | 'compact-touch'
export type DevicePosture = 'phone' | 'tablet' | 'desktop'
export type ViewportOrientation = 'portrait' | 'landscape'

export function densitySentence(mode: DensityMode): string {
  if (mode === 'compact') return copy.densityCompact
  if (mode === 'compact-touch') return copy.densityCompactTouch
  return copy.densityRoomy
}

export function readDensityMode(): DensityMode {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--density-mode').trim()
  if (value === 'compact' || value === 'compact-touch' || value === 'roomy') return value
  return 'roomy'
}

export function phoneLandscapeQuery(): string {
  const token = getComputedStyle(document.documentElement).getPropertyValue('--phone-landscape-max-h').trim()
  const match = /^([\d.]+)([a-z%]+)$/i.exec(token)
  if (!match) return '(max-height: 31.25em) and (orientation: landscape)'
  const height = Number(match[1])
  const unit = match[2] ?? ''
  return `(max-height: ${height}${unit}) and (orientation: landscape)`
}

export function readOrientation(): ViewportOrientation {
  return window.matchMedia('(orientation: landscape)').matches ? 'landscape' : 'portrait'
}

export function readNavMode(): 'side' | 'bottom' {
  const token = getComputedStyle(document.documentElement).getPropertyValue('--nav-collapse').trim()
  const match = /^([\d.]+)([a-z%]+)$/i.exec(token)
  if (!match) return 'side'
  const width = Number(match[1])
  const unit = match[2] ?? ''
  const narrowQuery = `(max-width: ${width - 1}${unit})`
  if (window.matchMedia(narrowQuery).matches || window.matchMedia(phoneLandscapeQuery()).matches) {
    return 'bottom'
  }
  return 'side'
}

export function desktopQuery(): string {
  const token = getComputedStyle(document.documentElement).getPropertyValue('--desktop-min').trim()
  const match = /^([\d.]+)([a-z%]+)$/i.exec(token)
  if (!match) return '(min-width: 67.5em)'
  const width = Number(match[1])
  const unit = match[2] ?? ''
  return `(min-width: ${width}${unit})`
}

export function readDevicePosture(): DevicePosture {
  if (readNavMode() === 'bottom') return 'phone'
  const isWideDesktop = window.matchMedia(desktopQuery()).matches
  const isCoarsePrimary = window.matchMedia('(pointer: coarse)').matches
  if (!isWideDesktop || isCoarsePrimary) return 'tablet'
  return 'desktop'
}

export function navQuery(): string {
  const token = getComputedStyle(document.documentElement).getPropertyValue('--nav-collapse').trim()
  const match = /^([\d.]+)([a-z%]+)$/i.exec(token)
  if (!match) return '(max-width: 0em)'
  const width = Number(match[1])
  const unit = match[2] ?? ''
  return `(max-width: ${width - 1}${unit})`
}

export function subscribeChrome(onChange: () => void): () => void {
  const queries = [
    '(pointer: fine)',
    '(pointer: coarse)',
    '(hover: hover)',
    '(hover: none)',
    '(any-pointer: coarse)',
    '(any-pointer: fine)',
    '(orientation: landscape)',
    desktopQuery(),
    navQuery(),
    phoneLandscapeQuery(),
  ]
  const media = queries.map((query) => window.matchMedia(query))
  const listener = () => onChange()
  for (const item of media) item.addEventListener('change', listener)
  window.addEventListener('resize', listener)
  window.addEventListener('orientationchange', listener)
  return () => {
    for (const item of media) item.removeEventListener('change', listener)
    window.removeEventListener('resize', listener)
    window.removeEventListener('orientationchange', listener)
  }
}

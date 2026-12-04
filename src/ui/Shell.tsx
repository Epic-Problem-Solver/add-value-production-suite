import { useEffect, useRef, useState } from 'react'
import { listenForAppUpdate, reloadReadyUpdate } from '../pwa'
import { copy } from './copy'
import { densitySentence, readDensityMode, readNavMode, subscribeChrome, type DensityMode } from './density'
import { applyTheme, readThemeChoice, subscribeSystemTheme, writeThemeChoice, type ThemeChoice } from './theme'
import { subscribeExporting } from './update'

const sections = [
  ['script', 'Script'],
  ['breakdown', 'Breakdown'],
  ['elements', 'Elements'],
  ['stripboard', 'Stripboard'],
  ['reports', 'Reports'],
  ['call-sheets', 'Call sheets'],
  ['sides', 'Sides'],
  ['contacts', 'Contacts'],
  ['locations', 'Locations'],
  ['settings', 'Settings'],
] as const

type SectionId = (typeof sections)[number][0]

function sectionFromHash(hash: string): SectionId {
  const id = hash.replace(/^#\/?/, '')
  const match = sections.find(([key]) => key === id)
  return match ? match[0] : 'script'
}

function sectionLabel(id: SectionId): string {
  const match = sections.find(([key]) => key === id)
  return match ? match[1] : 'Script'
}

export function Shell() {
  const [section, setSection] = useState<SectionId>(() => sectionFromHash(window.location.hash))
  const [themeChoice, setThemeChoice] = useState<ThemeChoice>(() => readThemeChoice())
  const [density, setDensity] = useState<DensityMode>('roomy')
  const [status, setStatus] = useState('')
  const [updateReady, setUpdateReady] = useState(false)
  const [exporting, setExporting] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const densitySeen = useRef<DensityMode | null>(null)

  useEffect(() => {
    applyTheme(themeChoice)
    return subscribeSystemTheme(() => {
      const applied = applyTheme('system')
      setStatus(applied === 'light' ? copy.themeLight : copy.themeDark)
    })
  }, [themeChoice])

  useEffect(() => {
    const apply = () => {
      const mode = readDensityMode()
      document.documentElement.dataset.nav = readNavMode()
      document.documentElement.dataset.density = mode
      setDensity(mode)
      if (densitySeen.current && densitySeen.current !== mode) setStatus(densitySentence(mode))
      densitySeen.current = mode
    }
    apply()
    return subscribeChrome(apply)
  }, [])

  useEffect(() => {
    const onHash = () => setSection(sectionFromHash(window.location.hash))
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    document.documentElement.dataset.buildId = __BUILD_ID__
    return subscribeExporting(setExporting)
  }, [])

  useEffect(() => {
    listenForAppUpdate(() => {
      setUpdateReady(true)
      setStatus(copy.updateReady)
    })
  }, [])

  useEffect(() => {
    headingRef.current?.focus()
  }, [section])

  function chooseTheme(choice: ThemeChoice) {
    setThemeChoice(choice)
    const applied = writeThemeChoice(choice)
    setStatus(applied === 'light' ? copy.themeLight : copy.themeDark)
  }

  return (
    <div className="app">
      {updateReady && !exporting ? (
        <div className="update-banner">
          <p>{copy.updateReady}</p>
          <button type="button" className="primary" onClick={() => void reloadReadyUpdate()}>
            {copy.reload}
          </button>
        </div>
      ) : null}
      <div className="shell">
      <header className="topbar">
        <p className="brand">{copy.appName}</p>
        <div className="spacer" />
        <p className="status" role="status">
          {status}
        </p>
        <button type="button" className="primary" disabled>
          {copy.saveProjectFile}
        </button>
      </header>
      <nav className="nav" aria-label={copy.appName}>
        {sections.map(([id, label]) => (
          <a key={id} href={`#/${id}`} aria-current={section === id ? 'page' : undefined}>
            {label}
          </a>
        ))}
      </nav>
      <main className="screen">
        <h1 ref={headingRef} tabIndex={-1}>
          {sectionLabel(section)}
        </h1>
        {section === 'settings' ? (
          <Appearance choice={themeChoice} density={density} onChoice={chooseTheme} />
        ) : null}
      </main>
      </div>
    </div>
  )
}

function Appearance({
  choice,
  density,
  onChoice,
}: {
  choice: ThemeChoice
  density: DensityMode
  onChoice: (choice: ThemeChoice) => void
}) {
  const options: { value: ThemeChoice; label: string }[] = [
    { value: 'system', label: copy.themeSystem },
    { value: 'light', label: copy.themeLight },
    { value: 'dark', label: copy.themeDark },
  ]
  return (
    <section>
      <h2>{copy.appearance}</h2>
      <fieldset>
        <legend>{copy.theme}</legend>
        {options.map((option) => (
          <label key={option.value} className="choice">
            <input
              type="radio"
              name="theme"
              value={option.value}
              checked={choice === option.value}
              onChange={() => onChoice(option.value)}
            />
            {option.label}
          </label>
        ))}
      </fieldset>
      <p className="help">{copy.themeHelp}</p>
      <p className="layout-line" data-testid="layout-line">
        {densitySentence(density)}
      </p>
    </section>
  )
}

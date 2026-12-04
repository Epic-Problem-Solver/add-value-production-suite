export type ThemeChoice = 'system' | 'light' | 'dark'

const storageKey = 'avps-theme'

export function readThemeChoice(): ThemeChoice {
  try {
    const stored = localStorage.getItem(storageKey)
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored
  } catch {
    // Private mode can block storage. System remains the default.
  }
  return 'system'
}

export function resolveTheme(choice: ThemeChoice): 'light' | 'dark' {
  if (choice === 'light' || choice === 'dark') return choice
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyTheme(choice: ThemeChoice): 'light' | 'dark' {
  const theme = resolveTheme(choice)
  document.documentElement.dataset.theme = theme
  document.documentElement.dataset.themeChoice = choice
  return theme
}

export function writeThemeChoice(choice: ThemeChoice): 'light' | 'dark' {
  try {
    localStorage.setItem(storageKey, choice)
  } catch {
    // The in-memory choice still applies for this visit.
  }
  return applyTheme(choice)
}

export function subscribeSystemTheme(onChange: () => void): () => void {
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  const listener = () => {
    if (readThemeChoice() === 'system') onChange()
  }
  media.addEventListener('change', listener)
  return () => media.removeEventListener('change', listener)
}

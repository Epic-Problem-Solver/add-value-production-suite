export type ScriptInkMode = 'default' | 'accent-headings' | 'muted-action'
export type SaveReminderMinutes = 0 | 30 | 60
export type SceneBoardViewMode = 'board' | 'grid'
export type SceneBoardDensity = 'detailed' | 'compact'
export type SceneBoardColorMode = 'int-ext' | 'story-tag'
export type SceneBoardFilterMode = 'filter' | 'dim'

export interface SceneBoardPrefs {
  view: SceneBoardViewMode
  density: SceneBoardDensity
  colorMode: SceneBoardColorMode
  filterMode: SceneBoardFilterMode
}

const INK_KEY = 'avps.editor.ink'
const REMINDER_KEY = 'avps.editor.saveReminderMin'
const SCENE_BOARD_PREFS_KEY = 'avps.sceneBoard.prefs'

const DEFAULT_BOARD_PREFS: SceneBoardPrefs = {
  view: 'grid',
  density: 'detailed',
  colorMode: 'int-ext',
  filterMode: 'filter',
}

export function readSceneBoardPrefs(): SceneBoardPrefs {
  try {
    const raw = window.localStorage.getItem(SCENE_BOARD_PREFS_KEY)
    if (!raw) return DEFAULT_BOARD_PREFS
    const parsed = JSON.parse(raw) as Partial<SceneBoardPrefs>
    return {
      view: parsed.view === 'board' || parsed.view === 'grid' ? parsed.view : DEFAULT_BOARD_PREFS.view,
      density:
        parsed.density === 'compact' || parsed.density === 'detailed'
          ? parsed.density
          : DEFAULT_BOARD_PREFS.density,
      colorMode:
        parsed.colorMode === 'story-tag' || parsed.colorMode === 'int-ext'
          ? parsed.colorMode
          : DEFAULT_BOARD_PREFS.colorMode,
      filterMode:
        parsed.filterMode === 'dim' || parsed.filterMode === 'filter'
          ? parsed.filterMode
          : DEFAULT_BOARD_PREFS.filterMode,
    }
  } catch {
    return DEFAULT_BOARD_PREFS
  }
}

export function writeSceneBoardPrefs(prefs: SceneBoardPrefs): SceneBoardPrefs {
  try {
    window.localStorage.setItem(SCENE_BOARD_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Ignore storage write failures.
  }
  return prefs
}

export function readScriptInk(): ScriptInkMode {
  try {
    const raw = window.localStorage.getItem(INK_KEY)
    if (raw === 'accent-headings' || raw === 'muted-action') return raw
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
  return 'default'
}

export function writeScriptInk(mode: ScriptInkMode): ScriptInkMode {
  try {
    window.localStorage.setItem(INK_KEY, mode)
  } catch {
    // Ignore storage write failures.
  }
  return mode
}

export function readSaveReminder(): SaveReminderMinutes {
  try {
    const raw = window.localStorage.getItem(REMINDER_KEY)
    if (raw === '0') return 0
    if (raw === '30') return 30
    if (raw === '60') return 60
  } catch {
    // Ignore storage read failures.
  }
  return 60
}

export function writeSaveReminder(minutes: SaveReminderMinutes): SaveReminderMinutes {
  try {
    window.localStorage.setItem(REMINDER_KEY, String(minutes))
  } catch {
    // Ignore storage write failures.
  }
  return minutes
}

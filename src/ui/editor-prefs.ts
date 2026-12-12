export type ScriptInkMode = 'default' | 'accent-headings' | 'muted-action'
export type SaveReminderMinutes = 0 | 30 | 60

const INK_KEY = 'avps.editor.ink'
const REMINDER_KEY = 'avps.editor.saveReminderMin'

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

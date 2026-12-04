let exporting = false
const exportListeners = new Set<(value: boolean) => void>()

export function setExporting(value: boolean) {
  exporting = value
  for (const listener of exportListeners) listener(value)
}

export function isExporting() {
  return exporting
}

export function subscribeExporting(listener: (value: boolean) => void) {
  exportListeners.add(listener)
  return () => {
    exportListeners.delete(listener)
  }
}

let flush = () => Promise.resolve()

export function registerAutosaveFlush(fn: () => Promise<void>) {
  flush = fn
}

export function flushAutosave() {
  return flush()
}

export async function applyAppUpdate(update: (reloadPage?: boolean) => Promise<void>) {
  if (exporting) return false
  await flush()
  await update(true)
  return true
}

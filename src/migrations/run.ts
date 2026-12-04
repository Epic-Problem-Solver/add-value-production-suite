import { FORMAT_VERSION } from '../model'

export class NewerFormatError extends Error {
  constructor() {
    super('newer')
    this.name = 'NewerFormatError'
  }
}

export interface Migration {
  from: number
  to: number
  migrate: (project: Record<string, unknown>) => void
}

export interface MigrationResult {
  project: unknown
  migrated: boolean
  legacy?: unknown
}

export function readFormatVersion(raw: unknown): number | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const version = (raw as { formatVersion?: unknown }).formatVersion
  return typeof version === 'number' && Number.isInteger(version) ? version : null
}

/**
 * Walks an older document up to the current format, one version at a time.
 * The input object is not changed. A newer document throws before any step runs.
 */
export function runMigrations(
  raw: unknown,
  steps: Migration[],
  target = FORMAT_VERSION,
): MigrationResult {
  const version = readFormatVersion(raw)
  if (version === null) throw new Error('Project format is missing.')
  if (version > target) throw new NewerFormatError()
  if (version === target) return { project: raw, migrated: false }
  const legacy = structuredClone(raw)
  const current = structuredClone(raw) as Record<string, unknown>
  let from = version
  while (from < target) {
    const step = steps.find((item) => item.from === from && item.to === from + 1)
    if (!step) throw new Error(`No migration from format ${from}.`)
    step.migrate(current)
    current.formatVersion = step.to
    from = step.to
  }
  return { project: current, migrated: true, legacy }
}

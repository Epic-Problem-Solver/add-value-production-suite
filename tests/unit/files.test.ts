import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strFromU8, strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { mediaExtension, packArchive, unpackArchive } from '../../src/files/archive'
import { stableStringify } from '../../src/files/json'
import {
  LIBRARY_KIND,
  LIBRARY_VERSION,
  libraryFileName,
  packLibraryArchive,
  unpackLibraryArchive,
} from '../../src/files/library'
import { projectFileName, reportFileName, scriptFileName } from '../../src/files/name'
import { openArchiveBytes } from '../../src/files/open'
import { apply, createProject, validate, type Project } from '../../src/model'
import { runMigrations, type Migration } from '../../src/migrations/run'

const fixturePath = join(dirname(fileURLToPath(import.meta.url)), '../fixtures/format-1.avps')

function formatOne(): Project {
  return createProject({
    title: 'Format One',
    id: 'format-one',
    timeZone: 'UTC',
    scheduleId: 'format-one-schedule',
  })
}

function reverseKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reverseKeys)
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    const next: Record<string, unknown> = {}
    for (const key of Object.keys(record).reverse()) next[key] = reverseKeys(record[key])
    return next
  }
  return value
}

describe('project files', () => {
  it('round-trips project.json with stable key order', () => {
    const project = apply(formatOne(), {
      type: 'set-script',
      script: {
        source: 'fountain',
        fountain: 'INT. KITCHEN - DAY\n',
        titlePage: { title: 'Format One' },
        locked: false,
        importReport: { sceneCount: 1, pageCount: 1, issues: [] },
      },
      scenes: [],
    })
    const withMedia = validate({
      ...project,
      media: {
        abc123: { mime: 'image/png', bytes: 3, name: 'still.png' },
        missing: { mime: 'image/png', bytes: 1, name: 'gone.png' },
      },
    })
    const packed = packArchive({
      project: withMedia,
      media: [{ hash: 'abc123', name: 'still.png', bytes: strToU8('png') }],
      originals: [{ name: 'source.pdf', bytes: strToU8('%PDF') }],
    })
    const unpacked = unpackArchive(packed)
    expect(unpacked).not.toBeNull()
    expect(unpacked?.projectJson).toBe(stableStringify(withMedia))
    expect(unpacked?.fountain).toBe('INT. KITCHEN - DAY\n')
    expect(unpacked?.media).toEqual([{ hash: 'abc123', ext: 'png', bytes: strToU8('png') }])
    expect(unpacked?.originals).toEqual([{ name: 'source.pdf', bytes: strToU8('%PDF') }])

    const reordered = reverseKeys(withMedia) as Project
    const again = unpackArchive(
      packArchive({
        project: reordered,
        media: [{ hash: 'abc123', name: 'still.png', bytes: strToU8('png') }],
      }),
    )
    expect(again?.projectJson).toBe(unpacked?.projectJson)
    expect(stableStringify(reordered)).toBe(stableStringify(withMedia))
  })

  it('opens the format 1 fixture as the same project.json', () => {
    const bytes = new Uint8Array(readFileSync(fixturePath))
    const unpacked = unpackArchive(bytes)
    const opened = openArchiveBytes(bytes)
    expect(opened.kind).toBe('opened')
    if (opened.kind !== 'opened') return
    expect(opened.migrated).toBe(false)
    expect(opened.project.title).toBe('Format One')
    expect(opened.project.formatVersion).toBe(1)
    expect(unpacked?.projectJson).toBe(stableStringify(opened.project))
    expect(unpackArchive(packArchive({ project: opened.project }))?.projectJson).toBe(unpacked?.projectJson)
  })

  it('refuses a newer file before schema validation', () => {
    const bytes = zipSync({ 'project.json': strToU8('{"formatVersion":2}\n') })
    expect(openArchiveBytes(bytes)).toEqual({ kind: 'newer' })
  })

  it('migrates a fake format 0 file to format 1 in memory', () => {
    const raw = { ...formatOne(), formatVersion: 0, title: 'Old' }
    const steps: Migration[] = [
      {
        from: 0,
        to: 1,
        migrate(project) {
          project.title = 'Migrated'
        },
      },
    ]
    const result = runMigrations(raw, steps)
    expect(result.migrated).toBe(true)
    expect(raw.formatVersion).toBe(0)
    expect(raw.title).toBe('Old')
    expect((result.legacy as { formatVersion: number; title: string }).formatVersion).toBe(0)
    expect((result.legacy as { title: string }).title).toBe('Old')
    expect(validate(result.project).formatVersion).toBe(1)
    expect(validate(result.project).title).toBe('Migrated')

    const opened = openArchiveBytes(zipSync({ 'project.json': strToU8(stableStringify(raw)) }), steps)
    expect(opened.kind).toBe('opened')
    if (opened.kind !== 'opened') return
    expect(opened.migrated).toBe(true)
    expect(opened.project.formatVersion).toBe(1)
    expect((opened.legacy as { formatVersion: number }).formatVersion).toBe(0)
    expect(openArchiveBytes(zipSync({ 'project.json': strToU8(stableStringify(raw)) })).kind).toBe('rejected')
  })

  it('names a project file', () => {
    expect(projectFileName('Harvest Moon')).toBe('Harvest Moon.avps')
    expect(projectFileName('a/b:c')).toBe('abc.avps')
    expect(projectFileName('   ')).toBe('project.avps')
    expect(projectFileName('Already.avps')).toBe('Already.avps')
    expect(scriptFileName('Harvest Moon')).toBe('Harvest Moon.pdf')
    expect(scriptFileName('a/b:c')).toBe('abc.pdf')
    expect(scriptFileName('   ')).toBe('script.pdf')
    expect(scriptFileName('Already.pdf')).toBe('Already.pdf')
    expect(reportFileName('Harvest Moon', 'breakdown sheets')).toBe('Harvest Moon breakdown sheets.pdf')
    expect(reportFileName('a/b:c', 'element list')).toBe('abc element list.pdf')
    expect(reportFileName('   ', 'summary')).toBe('project summary.pdf')
    expect(reportFileName('Harvest Moon', 'one-liner', 'csv')).toBe('Harvest Moon one-liner.csv')
    expect(reportFileName('Harvest Moon', 'day out of days')).toBe('Harvest Moon day out of days.pdf')
    expect(mediaExtension('still.PNG')).toBe('png')
    expect(mediaExtension('noext')).toBe('bin')
  })

  it('rejects a zip without a project document', () => {
    expect(openArchiveBytes(zipSync({ 'readme.txt': strToU8('hi') })).kind).toBe('rejected')
    expect(unpackArchive(strToU8('not a project'))).toBeNull()
    expect(strFromU8(strToU8('ok'))).toBe('ok')
  })
})

describe('project library backups', () => {
  it('round-trips every project, including duplicate titles', () => {
    const first = createProject({ title: 'Harvest Moon', id: 'harvest-a', timeZone: 'UTC' })
    const second = createProject({ title: 'Harvest Moon', id: 'harvest-b', timeZone: 'UTC' })
    const packed = packLibraryArchive(
      [
        { project: first, originals: [{ name: 'source.pdf', bytes: strToU8('%PDF') }] },
        { project: second },
      ],
      '2026-12-22T00:00:00.000Z',
    )
    const unpacked = unpackLibraryArchive(packed)
    expect(unpacked.kind).toBe('library')
    if (unpacked.kind !== 'library') return
    expect(unpacked.archives).toHaveLength(2)
    const opened = unpacked.archives.map((bytes) => openArchiveBytes(bytes))
    expect(opened.map((item) => (item.kind === 'opened' ? item.project.id : item.kind))).toEqual([
      'harvest-a',
      'harvest-b',
    ])
    expect(opened[0]?.kind === 'opened' ? opened[0].originals : []).toEqual([
      { name: 'source.pdf', bytes: strToU8('%PDF') },
    ])
    expect(libraryFileName()).toBe('Production Suite projects.zip')
  })

  it('opens a zip of .avps files and a single project archive', () => {
    const project = createProject({ title: 'Night Shoot', id: 'night', timeZone: 'UTC' })
    const archive = packArchive({ project })
    const nested = unpackLibraryArchive(zipSync({ 'Night Shoot.avps': archive, 'notes.txt': strToU8('skip') }))
    expect(nested.kind).toBe('library')
    if (nested.kind !== 'library') return
    expect(nested.archives).toHaveLength(1)
    expect(openArchiveBytes(nested.archives[0]!).kind).toBe('opened')

    const single = unpackLibraryArchive(archive)
    expect(single.kind).toBe('library')
    if (single.kind !== 'library') return
    expect(openArchiveBytes(single.archives[0]!).kind).toBe('opened')
  })

  it('refuses a newer library backup and rejects junk', () => {
    const newer = zipSync({
      'library.json': strToU8(
        stableStringify({
          kind: LIBRARY_KIND,
          version: LIBRARY_VERSION + 1,
          exportedAt: '2026-12-22T00:00:00.000Z',
          projects: [],
        }),
      ),
    })
    expect(unpackLibraryArchive(newer)).toEqual({ kind: 'newer' })
    expect(unpackLibraryArchive(strToU8('not a backup'))).toEqual({ kind: 'rejected' })
    expect(unpackLibraryArchive(zipSync({ 'readme.txt': strToU8('hi') }))).toEqual({ kind: 'rejected' })
  })
})

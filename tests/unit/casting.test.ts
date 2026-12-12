import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  buildCastingBreakdownText,
  candidateInitials,
  candidateScheduleConflicts,
  embeddableVideoUrl,
  estimateCandidateCastCost,
  listCastCharacters,
  safeExternalUrl,
} from '../../src/casting/helpers'
import { buildProjectMerge } from '../../src/files/sync'
import { apply, createProject, validate } from '../../src/model'
import { castingBreakdownPdf, castingLookbookPdf } from '../../src/pdf/casting'
import { searchProject } from '../../src/search/project-search'

const here = dirname(fileURLToPath(import.meta.url))
const fontBytes = new Uint8Array(readFileSync(join(here, '../../src/pdf/script-latin-400.ttf')))
const tinyPng = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00,
  0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00,
  0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00, 0x00, 0x03, 0x01, 0x01, 0x00, 0x18,
  0xdd, 0x8d, 0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
])

function makeProject() {
  let project = createProject({ title: 'Night Watch', id: 'p1', timeZone: 'UTC', scheduleId: 'sch1' })
  project = apply(project, {
    type: 'add-element',
    element: {
      id: 'el-maya',
      name: 'MAYA',
      categoryIds: ['builtin-cast'],
      castId: 1,
      notes: 'Lead detective',
      source: 'script',
      status: 'accepted',
    },
  })
  project = apply(project, {
    type: 'add-element',
    element: {
      id: 'el-jon',
      name: 'JON',
      categoryIds: ['builtin-cast'],
      castId: 2,
      notes: 'Partner',
      source: 'script',
      status: 'accepted',
    },
  })
  project = apply(project, {
    type: 'add-scene',
    scene: {
      id: 'sc1',
      number: '1',
      omitted: false,
      intExt: 'INT',
      set: 'PRECINCT',
      timeOfDay: 'NIGHT',
      heading: 'INT. PRECINCT - NIGHT',
      lineStart: 1,
      lineEnd: 6,
      pageStart: 1,
      eighths: 8,
      synopsis: 'Maya interrogates a suspect.',
      notes: '',
      elementIds: ['el-maya'],
      highlights: [],
    },
  })
  project = apply(project, {
    type: 'update-schedule',
    scheduleId: 'sch1',
    patch: { startDate: '2026-12-15' },
  })
  project = apply(project, {
    type: 'set-strips',
    scheduleId: 'sch1',
    strips: [
      { kind: 'day', id: 'day1', label: 'Day 1', date: '2026-12-15' },
      { kind: 'scene', id: 'strip1', sceneId: 'sc1', dayId: 'day1' },
    ],
  })
  return project
}

describe('Casting model, commands, and helpers', () => {
  it('supports candidate profiles, audition tapes, atomic 1st/2nd/3rd ranking, and schema validation', () => {
    let project = makeProject()
    project = apply(project, {
      type: 'batch',
      commands: [
        {
          type: 'upsert-casting-role',
          role: {
            elementId: 'el-maya',
            roleType: 'lead',
            ageRange: '30-38',
            description: 'Sharp, sleep-deprived detective.',
            targetDayRate: 650,
          },
        },
        {
          type: 'add-casting-candidate',
          candidate: {
            id: 'cand-1',
            name: 'Elena Vance',
            bio: 'Theatre & indie drama lead.',
            demoReelUrl: 'https://vimeo.com/123456789',
            unionStatus: 'sag-aftra',
            dayRate: 700,
            blackoutDates: ['2026-12-15'],
            directorNotes: 'Commanding presence.',
            castingNotes: 'Available except Dec 15.',
          },
        },
        {
          type: 'add-casting-candidate',
          candidate: {
            id: 'cand-2',
            name: 'Sora Takahashi',
            bio: 'Bilingual dramatic actor.',
            demoReelUrl: 'https://youtu.be/dQw4w9WgXcQ',
            unionStatus: 'fi-core',
            dayRate: 550,
            directorNotes: 'Subtle and grounded.',
            castingNotes: 'Wide open availability.',
          },
        },
        {
          type: 'add-casting-consideration',
          consideration: {
            id: 'cons-1',
            elementId: 'el-maya',
            candidateId: 'cand-1',
            stage: 'callback',
            auditionTapes: [
              {
                id: 'tape-1',
                label: 'Self-Tape Take 1',
                round: 'Self-Tape',
                recordedAt: '2026-12-01',
                rating: 5,
                directorNotes: 'Nailed the final turn.',
                castingNotes: 'Strong lighting and sound.',
                timecodeNotes: [
                  { id: 'tn-1', timecode: '0:42', author: 'director', text: 'Great pause before line.' },
                ],
              },
            ],
            directorNotes: 'Top pick for tone.',
            castingNotes: 'Check Dec 15 conflict.',
          },
        },
        {
          type: 'add-casting-consideration',
          consideration: {
            id: 'cons-2',
            elementId: 'el-maya',
            candidateId: 'cand-2',
            stage: 'self-tape',
            auditionTapes: [],
            directorNotes: 'Bring in for callback.',
            castingNotes: 'Local hire.',
          },
        },
        { type: 'set-casting-rank', elementId: 'el-maya', candidateId: 'cand-1', rank: 1 },
        { type: 'set-casting-rank', elementId: 'el-maya', candidateId: 'cand-2', rank: 2 },
      ],
    })

    // Reassigning 1st choice to cand-2 should atomically clear rank 1 from cand-1
    project = apply(project, {
      type: 'set-casting-rank',
      elementId: 'el-maya',
      candidateId: 'cand-2',
      rank: 1,
    })

    expect(() => validate(project)).not.toThrow()
    const chars = listCastCharacters(project)
    const maya = chars.find((ch) => ch.element.id === 'el-maya')!
    expect(maya.firstChoice?.id).toBe('cand-2')
    expect(maya.secondChoice).toBeUndefined()

    // Schedule blackout conflict check works before booking
    const elena = project.castingCandidates!.find((c) => c.id === 'cand-1')!
    const conflicts = candidateScheduleConflicts(maya, elena.blackoutDates)
    expect(conflicts).toEqual([{ date: '2026-12-15', dayLabel: 'Day 1' }])

    // DOOD cast cost preview
    const cost = estimateCandidateCastCost(maya, elena.dayRate)
    expect(cost).toEqual({ workDays: 1, holdDays: 0, paidDays: 1, total: 700 })

    // Breakdown text & URL helpers
    const breakdown = buildCastingBreakdownText(project, 'el-maya')
    expect(breakdown).toContain('#1 · MAYA · [Lead] · Age: 30-38')
    expect(breakdown).toContain('Sharp, sleep-deprived detective.')
    expect(embeddableVideoUrl('https://vimeo.com/123456789')).toBe('https://player.vimeo.com/video/123456789')
    expect(embeddableVideoUrl('https://youtu.be/dQw4w9WgXcQ')).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    )
    expect(safeExternalUrl('javascript:alert(1)')).toBeNull()
    expect(candidateInitials('Elena Vance')).toBe('EV')
  })

  it('cleans up casting data when an element or candidate is removed and indexes in project search & sync', () => {
    const base = makeProject()
    const withCasting = apply(base, {
      type: 'batch',
      commands: [
        {
          type: 'add-casting-candidate',
          candidate: {
            id: 'cand-a',
            name: 'Marcus Bell',
            bio: 'Character actor with stunt driving.',
            directorNotes: 'Great gravitas.',
            castingNotes: '',
          },
        },
        {
          type: 'add-casting-consideration',
          consideration: {
            id: 'cons-a',
            elementId: 'el-jon',
            candidateId: 'cand-a',
            stage: 'pinned',
            rank: 1,
            auditionTapes: [],
            directorNotes: '',
            castingNotes: '',
          },
        },
      ],
    })

    // Full-project search finds casting candidate
    const hits = searchProject(withCasting, 'Marcus')
    expect(hits.some((hit) => hit.moduleId === 'casting' && hit.title === 'Marcus Bell')).toBe(true)

    // Sync merge pulls casting candidates and considerations cleanly
    const plan = buildProjectMerge(base, withCasting)
    expect(plan.commands.some((cmd) => cmd.type === 'add-casting-candidate')).toBe(true)
    expect(plan.commands.some((cmd) => cmd.type === 'add-casting-consideration')).toBe(true)
    const merged = apply(base, { type: 'batch', commands: plan.commands })
    expect(merged.castingCandidates).toHaveLength(1)
    expect(merged.castingConsiderations).toHaveLength(1)

    // Removing cast element cleans up its considerations
    const afterRemove = apply(withCasting, { type: 'remove-element', elementId: 'el-jon' })
    expect(afterRemove.castingConsiderations).toHaveLength(0)
  })

  it('renders valid Casting Lookbook PDF (with headshot) and Breakdown Sheet PDF', async () => {
    let project = makeProject()
    project = apply(project, {
      type: 'batch',
      commands: [
        {
          type: 'add-media',
          hash: 'headshot-1',
          media: { mime: 'image/png', bytes: tinyPng.byteLength, name: 'elena.png' },
        },
        {
          type: 'add-casting-candidate',
          candidate: {
            id: 'cand-pdf',
            name: 'Elena Vance',
            headshot: 'headshot-1',
            bio: 'Lead actor.',
            unionStatus: 'sag-aftra',
            dayRate: 750,
            directorNotes: 'Compelling eyes.',
            castingNotes: 'First call.',
          },
        },
        {
          type: 'add-casting-consideration',
          consideration: {
            id: 'cons-pdf',
            elementId: 'el-maya',
            candidateId: 'cand-pdf',
            stage: 'callback',
            rank: 1,
            auditionTapes: [],
            directorNotes: 'Strong chemistry.',
            castingNotes: 'Pinned.',
          },
        },
      ],
    })

    const images = new Map([['headshot-1', { mime: 'image/png', bytes: tinyPng }]])
    const lookbookBytes = await castingLookbookPdf(project, fontBytes, images, { mode: 'shortlist' })
    expect(new TextDecoder().decode(lookbookBytes.slice(0, 5))).toBe('%PDF-')
    expect(lookbookBytes.byteLength).toBeGreaterThan(500)

    const breakdownBytes = await castingBreakdownPdf(project, fontBytes)
    expect(new TextDecoder().decode(breakdownBytes.slice(0, 5))).toBe('%PDF-')
    expect(breakdownBytes.byteLength).toBeGreaterThan(500)
  })
})

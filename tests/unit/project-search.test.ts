import { describe, expect, it } from 'vitest'
import { apply, createProject } from '../../src/model'
import { searchProject } from '../../src/search/project-search'

describe('searchProject', () => {
  it('returns suggested results with exact section locations across modules', () => {
    let project = createProject({ title: 'Harvest Moon', id: 'p1', scheduleId: 's1' })
    project = apply(project, {
      type: 'batch',
      commands: [
        {
          type: 'add-scene',
          scene: {
            id: 'sc-1',
            number: '2',
            omitted: false,
            intExt: 'INT',
            set: 'BARN',
            timeOfDay: 'NIGHT',
            heading: 'INT. BARN - NIGHT',
            lineStart: 1,
            lineEnd: 10,
            pageStart: 2,
            eighths: 10,
            synopsis: 'Tractor stalls in the rain.',
            notes: '',
            elementIds: [],
            highlights: [],
          },
        },
        {
          type: 'add-location',
          location: {
            id: 'loc-1',
            name: 'Old Mill Barn',
            address: '44 River Rd',
            parking: 'Gravel lot fits 2 grip trucks',
            scoutingNotes: '20A panel on east wall',
            photos: ['hash-photo-1'],
          },
        },
        {
          type: 'add-idea',
          idea: {
            id: 'idea-1',
            kind: 'note',
            title: 'Barn lantern flicker beat',
            text: 'Headlights flicker on when Mara enters.',
            sceneId: 'sc-1',
            tags: ['lighting'],
            createdAt: '2026-12-12T00:00:00.000Z',
          },
        },
        {
          type: 'add-floor-plan',
          floorPlan: {
            id: 'fp-1',
            name: 'Barn Overhead Blocking',
            sceneId: 'sc-1',
            notes: '35mm camera wedge',
            width: 800,
            height: 600,
            items: [],
          },
        },
      ],
    })

    const hits = searchProject(project, 'barn')
    const sections = hits.map((hit) => hit.sectionLabel)
    expect(sections).toContain('Write · Script')
    expect(sections).toContain('Write · Ideas')
    expect(sections).toContain('Plan · Locations')
    expect(sections).toContain('Visualize · Shot designer')

    const locHit = hits.find((hit) => hit.sectionLabel === 'Plan · Locations')
    expect(locHit?.snippet).toContain('1 scout photo')
  })

  it('respects hiddenModules and returns section jump hits', () => {
    let project = createProject({ title: 'Test', id: 'p2', scheduleId: 's2' })
    project = apply(project, { type: 'set-hidden-modules', hiddenModules: ['budget'] })
    const budgetHits = searchProject(project, 'budget')
    expect(budgetHits.some((hit) => hit.moduleId === 'budget')).toBe(false)

    const sidesHits = searchProject(project, 'sides')
    expect(sidesHits.some((hit) => hit.moduleId === 'sides' && hit.sectionLabel === 'Shoot · Sides')).toBe(true)
  })
})

import { describe, expect, it } from 'vitest'
import { apply, createProject } from '../../src/model'
import { buildProjectMerge } from '../../src/files/sync'

describe('buildProjectMerge', () => {
  it('merges phone scout/idea contributions and tablet visuals/set logs without clobbering local data', () => {
    const base = createProject({ title: 'Harvest Moon', id: 'proj-sync', scheduleId: 'sched-1' })

    const desktop = apply(base, {
      type: 'add-location',
      location: {
        id: 'loc-1',
        name: 'Old Mill Barn',
        address: '44 River Rd',
        parking: '',
        scoutingNotes: 'Approved by owner',
      },
    })

    const phone = apply(desktop, {
      type: 'batch',
      commands: [
        { type: 'add-media', hash: 'scout-img-1', media: { mime: 'image/jpeg', bytes: 2048, name: 'barn.jpg' } },
        {
          type: 'update-location',
          locationId: 'loc-1',
          patch: {
            lat: 42.31,
            lon: -71.09,
            parking: 'Gravel lot',
            scoutingNotes: 'Approved by owner\n20A east wall',
            photos: ['scout-img-1'],
          },
        },
        {
          type: 'add-idea',
          idea: {
            id: 'idea-1',
            kind: 'previs',
            title: 'Handheld push test',
            text: '35mm test clip',
            tags: ['previs'],
            createdAt: '2026-12-12T01:00:00.000Z',
          },
        },
        {
          type: 'add-floor-plan',
          floorPlan: {
            id: 'fp-1',
            name: 'Barn Overhead',
            notes: 'From tablet',
            width: 800,
            height: 600,
            items: [],
          },
        },
      ],
    })

    const plan = buildProjectMerge(desktop, phone)
    expect(plan.summary.mediaAdded).toBe(1)
    expect(plan.summary.locationsMerged).toBe(1)
    expect(plan.summary.ideasAdded).toBe(1)
    expect(plan.summary.visualsAdded).toBe(1)

    const merged = apply(desktop, { type: 'batch', commands: plan.commands })
    expect(merged.locations[0]?.lat).toBe(42.31)
    expect(merged.locations[0]?.photos).toEqual(['scout-img-1'])
    expect(merged.locations[0]?.scoutingNotes).toContain('20A east wall')
    expect(merged.ideas?.length).toBe(1)
    expect(merged.floorPlans?.length).toBe(1)
    expect(merged.media['scout-img-1']?.name).toBe('barn.jpg')

    // Merging the same snapshot a second time is a no-op
    const secondPass = buildProjectMerge(merged, phone)
    expect(secondPass.commands).toHaveLength(0)
    expect(secondPass.summary.totalChanges).toBe(0)
  })
})

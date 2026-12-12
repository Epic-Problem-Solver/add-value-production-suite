import { describe, expect, it } from 'vitest'
import { estimate, shootSummary } from '../../src/estimate/estimate'
import { parseFountain } from '../../src/import/fountain'
import { apply, createProject, validate, type AtomicCommand, type Project, type Strip } from '../../src/model'
import { deepEqual } from '../../src/model/equal'
import { resolveHighlightRanges, reviseScript, sceneBody, sliceLineWithRanges } from '../../src/model/tag'
import { paginate } from '../../src/paginate/paginate'
import { a4Profile, letterProfile } from '../../src/paginate/profiles'
import { moveStrip } from '../../src/schedule/move'
import { dayTotals } from '../../src/schedule/totals'

function buildFeatureScript(sceneCount: number): string {
  const parts: string[] = ['Title: Big Feature', 'Author: Test Writer', '']
  for (let index = 1; index <= sceneCount; index += 1) {
    const intExt = index % 2 === 0 ? 'EXT.' : 'INT.'
    const tod = index % 3 === 0 ? 'NIGHT' : 'DAY'
    const set = `LOCATION ${((index - 1) % 20) + 1}`
    parts.push(`${intExt} ${set} - ${tod}`)
    parts.push('')
    parts.push(
      `MAE enters carrying a red umbrella and a heavy lantern as a blue truck rolls past the fence in scene ${index}.`,
    )
    parts.push('')
    parts.push('MAE')
    parts.push(`We have to finish setup ${index} before the storm hits the valley.`)
    parts.push('')
    parts.push('ELI')
    parts.push('Grab the flashlight and check the radio in the barn.')
    parts.push('')
    parts.push('A dog barks near the porch while smoke rises from the engine.')
    parts.push('')
  }
  return parts.join('\n')
}

function buildFeatureProject(sceneCount: number): Project {
  const fountain = buildFeatureScript(sceneCount)
  let seq = 0
  const nextId = () => `f-${(seq += 1)}`
  const parsed = parseFountain(fountain, nextId)
  const map = paginate(fountain, letterProfile)
  const scenes = parsed.scenes.map((scene, index) => {
    const measured = map.scenes[index]
    return measured ? { ...scene, pageStart: measured.pageStart, eighths: measured.eighths } : scene
  })
  const base = createProject({ title: 'Big Feature', id: 'big-feature', timeZone: 'UTC', scheduleId: 'sch-1' })
  return apply(
    base,
    {
      type: 'batch',
      commands: [
        {
          type: 'set-script',
          script: {
            ...parsed.script,
            importReport: { ...parsed.script.importReport, pageCount: map.pageCount },
          },
          scenes,
        },
        { type: 'renumber-cast' },
      ],
    },
    nextId,
  )
}

describe('performance and structural sharing on a 200-scene feature project', () => {
  it('moves strips and computes day totals well under 100 ms while sharing untouched subtrees', () => {
    const project = buildFeatureProject(200)
    const schedule = project.schedules[0]!
    const strips: Strip[] = []
    let dayIndex = 0
    let currentDayId = ''
    schedule.strips.forEach((strip, index) => {
      if (index % 10 === 0) {
        dayIndex += 1
        currentDayId = `day-${dayIndex}`
        strips.push({ kind: 'day', id: currentDayId, label: `Day ${dayIndex}` })
      }
      strips.push(strip.kind === 'scene' ? { ...strip, dayId: currentDayId } : strip)
    })
    const board = apply(project, { type: 'set-strips', scheduleId: schedule.id, strips })
    const movedStrip = board.schedules[0]!.strips[1]!
    const targetStrip = board.schedules[0]!.strips[150]!

    const start = performance.now()
    const moved = moveStrip(board.schedules[0]!.strips, movedStrip.id, targetStrip.id)
    expect(moved.changed).toBe(true)
    const after = apply(board, { type: 'set-strips', scheduleId: schedule.id, strips: moved.strips })
    const totals = dayTotals(after.schedules[0]!.strips, after.scenes, after.settings)
    const elapsed = performance.now() - start

    expect(totals).toHaveLength(20)
    expect(elapsed).toBeLessThan(100)
    // Structural copy-on-write keeps script and scenes untouched by reference.
    expect(after.script).toBe(board.script)
    expect(after.scenes).toBe(board.scenes)
    expect(after.elements).toBe(board.elements)
    expect(validate(after).id).toBe('big-feature')
  })

  it('batches estimator suggestions in one apply step and caches shootSummary', () => {
    const project = buildFeatureProject(120)
    const suggestions = estimate(project)
    expect(suggestions.length).toBeGreaterThan(200)

    const existing = new Map<string, string>()
    const commands: AtomicCommand[] = []
    let seq = 0
    for (const suggestion of suggestions) {
      const key = `${suggestion.categoryId}\0${suggestion.name.toLowerCase()}`
      let elementId = existing.get(key)
      if (!elementId) {
        elementId = `est-${(seq += 1)}`
        existing.set(key, elementId)
        commands.push({
          type: 'add-element',
          element: {
            id: elementId,
            name: suggestion.name,
            categoryIds: [suggestion.categoryId],
            notes: '',
            source: 'estimator',
            status: 'suggested',
          },
        })
      }
      commands.push({
        type: 'tag',
        sceneId: suggestion.sceneId,
        elementId,
        quote: suggestion.quote,
        occurrence: suggestion.occurrence,
      })
    }

    const batchStart = performance.now()
    const tagged = apply(project, { type: 'batch', commands })
    const batchElapsed = performance.now() - batchStart
    expect(batchElapsed).toBeLessThan(250)
    expect(tagged.script).toBe(project.script)
    expect(validate(tagged).elements.length).toBeGreaterThan(project.elements.length)

    // Repeated shootSummary calls reuse cached speaker count instead of re-parsing the full script.
    const first = shootSummary(tagged)
    const summaryStart = performance.now()
    for (let i = 0; i < 50; i += 1) {
      expect(shootSummary(tagged).speakingRoles).toBe(first.speakingRoles)
    }
    expect(performance.now() - summaryStart).toBeLessThan(100)
  })

  it('pre-resolves highlight slices efficiently for a long scene', () => {
    const project = buildFeatureProject(10)
    const scene = project.scenes[0]!
    const body = sceneBody(project.script!.fountain, scene)
    const highlights = Array.from({ length: 20 }, (_, index) => ({
      elementId: `e-${index}`,
      quote: index % 2 === 0 ? 'umbrella' : 'lantern',
      occurrence: 1,
    }))
    const start = performance.now()
    const ranges = resolveHighlightRanges(body, highlights)
    const lines = body.split('\n')
    let offset = 0
    let sliceCount = 0
    for (const line of lines) {
      sliceCount += sliceLineWithRanges(offset, line.length, body, ranges).length
      offset += line.length + 1
    }
    expect(sliceCount).toBeGreaterThan(0)
    expect(performance.now() - start).toBeLessThan(50)
  })

  it('uses A4 layout in reviseScript when project.settings.paper is a4', () => {
    const base = buildFeatureProject(120)
    const a4Project = apply(base, {
      type: 'set-settings',
      settings: { paper: 'a4', linesPerPage: a4Profile.linesPerPage },
    })
    const revised = reviseScript(a4Project, a4Project.script!.fountain)
    const expectedA4 = paginate(a4Project.script!.fountain, a4Profile)
    const expectedLetter = paginate(a4Project.script!.fountain, letterProfile)
    expect(expectedA4.pageCount).not.toBe(expectedLetter.pageCount)
    expect(revised.script.importReport.pageCount).toBe(expectedA4.pageCount)
  })

  it('deepEqual handles shared references and detects nested diffs without JSON.stringify', () => {
    const project = buildFeatureProject(5)
    expect(deepEqual(project, project)).toBe(true)
    const renamed = apply(project, { type: 'rename-project', title: 'Other Title' })
    expect(deepEqual(project, renamed)).toBe(false)
    const reverted = apply(renamed, { type: 'rename-project', title: project.title })
    expect(deepEqual(project, reverted)).toBe(true)
  })
})

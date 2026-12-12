import { estimate, estimateSentence, shootSummary } from '../estimate/estimate'
import { splitLines } from '../import/fountain'
import {
  apply,
  aspectRatios,
  commandSchema,
  newId,
  unusedColor,
  unusedLetter,
  validate,
  type AspectRatio,
  type AtomicCommand,
  type Category,
  type Project,
  type Scene,
  type ScenePatch,
  type Schedule,
  type Shot,
  type StoryboardFrame,
} from '../model'
import { resolveScheduleDates } from '../schedule/calendar'
import { analyzeScheduleConflicts } from '../schedule/conflicts'
import { shootDays } from '../schedule/days'
import { doodChart, doodDetailedTotals } from '../schedule/dood'
import { formatAvgPages, scheduleMetrics } from '../schedule/metrics'
import { sortScheduleStrips, type StripSortKey } from '../schedule/sort'
import type { McpStorage } from './storage'

export interface McpToolDefinition {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  annotations?: {
    readOnlyHint: boolean
    destructiveHint?: boolean
    idempotentHint?: boolean
  }
}

interface ToolSpec {
  definition: McpToolDefinition
  write: boolean
  run: (storage: McpStorage, args: Record<string, unknown>) => Promise<unknown>
}

const VALID_SORT_KEYS: readonly StripSortKey[] = [
  'set',
  'location',
  'int-ext',
  'day-night',
  'cast',
  'story-day',
]

const PROJECT_PROP = {
  project: {
    type: 'string',
    description:
      'Optional .avps project filename from list_projects. Can be omitted when using --file or when --dir has a single project.',
  },
}

const TOOL_SPECS: readonly ToolSpec[] = [
  // ---- Read / Q&A tools ----
  {
    write: false,
    definition: {
      name: 'list_projects',
      description: 'List accessible .avps project archives with title, scene count, shoot days, and modified time.',
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
    },
    run: async (storage) => {
      const projects = await storage.listProjects()
      return {
        mode: storage.mode,
        readOnly: storage.readOnly,
        count: projects.length,
        projects,
      }
    },
  },
  {
    write: false,
    definition: {
      name: 'get_project_summary',
      description:
        'Return project metadata, paper size, script stats and revision info, module counts, and rules-based shoot day estimate.',
      inputSchema: {
        type: 'object',
        properties: { ...PROJECT_PROP },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
    },
    run: async (storage, args) => {
      const loaded = await storage.loadProject(optionalString(args.project))
      return buildProjectSummary(loaded.file, loaded.project)
    },
  },
  {
    write: false,
    definition: {
      name: 'read_script',
      description:
        'Read the Fountain screenplay text (full or filtered by sceneNumber or 1-based startLine/endLine), title page, and active revision metadata.',
      inputSchema: {
        type: 'object',
        properties: {
          ...PROJECT_PROP,
          sceneNumber: { type: 'string', description: 'Optional scene number (e.g. "12" or "12A") to read only that scene.' },
          startLine: { type: 'integer', minimum: 1, description: 'Optional 1-based start line (inclusive).' },
          endLine: { type: 'integer', minimum: 1, description: 'Optional 1-based end line (inclusive).' },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
    },
    run: async (storage, args) => {
      const loaded = await storage.loadProject(optionalString(args.project))
      const project = loaded.project
      if (!project.script) {
        return {
          file: loaded.file,
          present: false,
          text: '',
          titlePage: {},
          totalLines: 0,
        }
      }
      const lines = splitLines(project.script.fountain)
      const totalLines = lines.length
      const sceneNumber = optionalString(args.sceneNumber)
      let startLine = optionalInt(args.startLine, 'startLine')
      let endLine = optionalInt(args.endLine, 'endLine')
      let matchedScene: { id: string; number: string; heading: string } | undefined

      if (sceneNumber) {
        const scene = findSceneByNumber(project.scenes, sceneNumber)
        if (!scene) {
          throw new Error(`Scene "${sceneNumber}" not found in "${project.title}".`)
        }
        startLine = scene.lineStart
        endLine = scene.lineEnd
        matchedScene = { id: scene.id, number: scene.number, heading: scene.heading }
      }

      const clampedStart = Math.max(1, Math.min(startLine ?? 1, Math.max(1, totalLines)))
      const clampedEnd = Math.max(clampedStart, Math.min(endLine ?? totalLines, totalLines))
      const slice = totalLines === 0 ? [] : lines.slice(clampedStart - 1, clampedEnd)

      return {
        file: loaded.file,
        present: true,
        source: project.script.source,
        locked: project.script.locked,
        titlePage: project.script.titlePage,
        revision: {
          color: project.script.revisionColor ?? null,
          date: project.script.revisionDate ?? null,
          baseSnapshotId: project.script.revisionBaseSnapshotId ?? null,
        },
        totalLines,
        returnedRange: { startLine: clampedStart, endLine: totalLines === 0 ? 0 : clampedEnd },
        ...(matchedScene ? { scene: matchedScene } : {}),
        text: slice.join('\n'),
      }
    },
  },
  {
    write: false,
    definition: {
      name: 'list_scenes',
      description:
        'List scenes with number, heading, pages/eighths, synopsis, notes, shoot location, story day, and tagged elements.',
      inputSchema: {
        type: 'object',
        properties: {
          ...PROJECT_PROP,
          includeOmitted: { type: 'boolean', description: 'Include omitted scenes (defaults to false).' },
          search: { type: 'string', description: 'Case-insensitive substring search over heading, synopsis, notes, or elements.' },
          locationId: { type: 'string', description: 'Filter to scenes assigned to this location ID or location name.' },
          storyDay: { type: 'string', description: 'Filter to scenes matching this story day.' },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
    },
    run: async (storage, args) => {
      const loaded = await storage.loadProject(optionalString(args.project))
      const project = loaded.project
      const includeOmitted = Boolean(args.includeOmitted)
      const search = optionalString(args.search)?.toLowerCase()
      const locationFilter = optionalString(args.locationId)?.toLowerCase()
      const storyDayFilter = optionalString(args.storyDay)?.toLowerCase()

      const locationById = new Map(project.locations.map((loc) => [loc.id, loc.name]))
      const elementById = new Map(project.elements.map((elem) => [elem.id, elem]))

      const items = project.scenes
        .filter((scene) => includeOmitted || !scene.omitted)
        .map((scene) => {
          const elemIds = collectSceneElementIds(scene)
          const elementNames = [...elemIds]
            .map((id) => elementById.get(id)?.name)
            .filter((name): name is string => Boolean(name))
          const locationName = scene.locationId ? locationById.get(scene.locationId) ?? null : null
          return {
            id: scene.id,
            number: scene.number,
            omitted: scene.omitted,
            intExt: scene.intExt,
            set: scene.set,
            timeOfDay: scene.timeOfDay,
            heading: scene.heading,
            pageStart: scene.pageStart,
            eighths: scene.eighths,
            pages: formatEighths(scene.eighths),
            synopsis: scene.synopsis,
            notes: scene.notes,
            locationId: scene.locationId ?? null,
            locationName,
            storyDay: scene.storyDay ?? null,
            estPrepMin: scene.estPrepMin ?? null,
            estShootMin: scene.estShootMin ?? null,
            elementNames,
          }
        })
        .filter((scene) => {
          if (locationFilter) {
            const matchesId = scene.locationId?.toLowerCase() === locationFilter
            const matchesName = scene.locationName?.toLowerCase() === locationFilter
            if (!matchesId && !matchesName) return false
          }
          if (storyDayFilter && (scene.storyDay ?? '').toLowerCase() !== storyDayFilter) {
            return false
          }
          if (search) {
            const haystack = [
              scene.number,
              scene.heading,
              scene.set,
              scene.synopsis,
              scene.notes,
              scene.locationName ?? '',
              ...scene.elementNames,
            ]
              .join('\n')
              .toLowerCase()
            if (!haystack.includes(search)) return false
          }
          return true
        })

      return {
        file: loaded.file,
        totalScenes: project.scenes.length,
        returnedCount: items.length,
        scenes: items,
      }
    },
  },
  {
    write: false,
    definition: {
      name: 'list_elements',
      description:
        'List breakdown elements (optionally filtered by category ID/name or search) with castId, blackoutDates, notes, status, source, and scene numbers.',
      inputSchema: {
        type: 'object',
        properties: {
          ...PROJECT_PROP,
          category: { type: 'string', description: 'Filter by category ID or case-insensitive category name.' },
          search: { type: 'string', description: 'Case-insensitive search over element name, notes, or category.' },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
    },
    run: async (storage, args) => {
      const loaded = await storage.loadProject(optionalString(args.project))
      const project = loaded.project
      const categoryFilter = optionalString(args.category)?.toLowerCase()
      const search = optionalString(args.search)?.toLowerCase()

      const categoryById = new Map(project.categories.map((cat) => [cat.id, cat]))
      const scenesByElement = new Map<string, string[]>()
      for (const scene of project.scenes) {
        if (scene.omitted) continue
        for (const elementId of collectSceneElementIds(scene)) {
          const list = scenesByElement.get(elementId)
          if (list) list.push(scene.number)
          else scenesByElement.set(elementId, [scene.number])
        }
      }

      const items = project.elements
        .map((element) => {
          const categories = element.categoryIds
            .map((id) => categoryById.get(id))
            .filter((cat): cat is Category => Boolean(cat))
            .map((cat) => ({ id: cat.id, name: cat.name }))
          const sceneNumbers = scenesByElement.get(element.id) ?? []
          return {
            id: element.id,
            name: element.name,
            castId: element.castId ?? null,
            categories,
            blackoutDates: element.blackoutDates ?? [],
            notes: element.notes,
            status: element.status,
            source: element.source,
            sceneCount: sceneNumbers.length,
            sceneNumbers,
          }
        })
        .filter((item) => {
          if (categoryFilter) {
            const matches = item.categories.some(
              (cat) => cat.id.toLowerCase() === categoryFilter || cat.name.toLowerCase() === categoryFilter,
            )
            if (!matches) return false
          }
          if (search) {
            const haystack = [
              item.name,
              item.notes,
              ...item.categories.map((cat) => cat.name),
            ]
              .join('\n')
              .toLowerCase()
            if (!haystack.includes(search)) return false
          }
          return true
        })

      return {
        file: loaded.file,
        categories: project.categories.map((cat) => ({ id: cat.id, name: cat.name, letter: cat.letter })),
        returnedCount: items.length,
        elements: items,
      }
    },
  },
  {
    write: false,
    definition: {
      name: 'get_schedule',
      description:
        'Read active or named schedule days, strips, resolved dates, non-shoot days, boneyard, what-if metrics, and active conflicts.',
      inputSchema: {
        type: 'object',
        properties: {
          ...PROJECT_PROP,
          scheduleId: { type: 'string', description: 'Optional schedule ID.' },
          scheduleName: { type: 'string', description: 'Optional schedule name (case-insensitive).' },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
    },
    run: async (storage, args) => {
      const loaded = await storage.loadProject(optionalString(args.project))
      const project = loaded.project
      const schedule = resolveSchedule(project, optionalString(args.scheduleId), optionalString(args.scheduleName))
      const sceneById = new Map(project.scenes.map((scene) => [scene.id, scene]))
      const locationById = new Map(project.locations.map((loc) => [loc.id, loc.name]))
      const elementById = new Map(project.elements.map((elem) => [elem.id, elem]))
      const resolvedDates = resolveScheduleDates(schedule)
      const days = shootDays(project, schedule.id).map((day) => ({
        dayId: day.dayId,
        number: day.number,
        label: day.label,
        date: day.date ?? resolvedDates.get(day.dayId) ?? null,
        eighths: day.eighths,
        pages: formatEighths(day.eighths),
        minutes: day.minutes,
        sceneCount: day.scenes,
        items: day.items.map((item) => {
          if (item.kind === 'banner') return item
          if (item.kind === 'manual') {
            return {
              ...item,
              castNames: item.castIds.map((id) => elementById.get(id)?.name ?? id),
            }
          }
          const scene = sceneById.get(item.sceneId)
          return {
            kind: 'scene' as const,
            sceneId: item.sceneId,
            number: scene?.number ?? '',
            heading: scene?.heading ?? '',
            eighths: scene?.eighths ?? 0,
            pages: formatEighths(scene?.eighths ?? 0),
            locationName: scene?.locationId ? locationById.get(scene.locationId) ?? null : null,
            storyDay: scene?.storyDay ?? null,
          }
        }),
      }))

      const boneyard = schedule.strips
        .filter(
          (strip): strip is Extract<(typeof schedule.strips)[number], { kind: 'scene' | 'manual' }> =>
            (strip.kind === 'scene' || strip.kind === 'manual') && strip.dayId === null,
        )
        .map((strip) => {
          if (strip.kind === 'manual') {
            return {
              kind: 'manual' as const,
              stripId: strip.id,
              title: strip.title,
              eighths: strip.eighths,
            }
          }
          const scene = sceneById.get(strip.sceneId)
          return {
            kind: 'scene' as const,
            stripId: strip.id,
            sceneId: strip.sceneId,
            number: scene?.number ?? '',
            heading: scene?.heading ?? '',
            eighths: scene?.eighths ?? 0,
          }
        })

      const metrics = scheduleMetrics(project, schedule.id)
      const analysis = analyzeScheduleConflicts(project, schedule.id)

      return {
        file: loaded.file,
        schedules: project.schedules.map((item) => ({
          id: item.id,
          name: item.name,
          unit: item.unit ?? null,
          isActive: item.id === project.activeScheduleId,
        })),
        schedule: {
          id: schedule.id,
          name: schedule.name,
          isActive: schedule.id === project.activeScheduleId,
          startDate: schedule.startDate ?? null,
          unit: schedule.unit ?? null,
          nonShootDays: schedule.nonShootDays ?? [],
        },
        metrics: {
          ...metrics,
          avgPagesPerDay: formatAvgPages(metrics.avgEighthsPerDay),
        },
        conflicts: analysis.conflicts,
        days,
        boneyard,
      }
    },
  },
  {
    write: false,
    definition: {
      name: 'get_dood',
      description: 'Return the Day Out of Days (DOOD) matrix and work/hold/idle/travel/rehearsal day totals for a schedule.',
      inputSchema: {
        type: 'object',
        properties: {
          ...PROJECT_PROP,
          scheduleId: { type: 'string', description: 'Optional schedule ID.' },
          scheduleName: { type: 'string', description: 'Optional schedule name (case-insensitive).' },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
    },
    run: async (storage, args) => {
      const loaded = await storage.loadProject(optionalString(args.project))
      const project = loaded.project
      const schedule = resolveSchedule(project, optionalString(args.scheduleId), optionalString(args.scheduleName))
      const chart = doodChart(project, schedule.id)
      const totals = doodDetailedTotals(chart)
      return {
        file: loaded.file,
        scheduleId: schedule.id,
        scheduleName: schedule.name,
        days: chart.days,
        rows: chart.rows,
        totals,
      }
    },
  },
  {
    write: false,
    definition: {
      name: 'list_visuals',
      description: 'List shot lists (with shots), storyboards (with frames/durations), mood boards, and 2D floor plans.',
      inputSchema: {
        type: 'object',
        properties: {
          ...PROJECT_PROP,
          kind: {
            type: 'string',
            enum: ['all', 'shot-lists', 'storyboards', 'mood-boards', 'floor-plans'],
            description: 'Optional filter to return only one visual category (defaults to "all").',
          },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
    },
    run: async (storage, args) => {
      const loaded = await storage.loadProject(optionalString(args.project))
      const project = loaded.project
      const kind = optionalString(args.kind) ?? 'all'
      const sceneNumberById = new Map(project.scenes.map((scene) => [scene.id, scene.number]))
      const result: Record<string, unknown> = { file: loaded.file }

      if (kind === 'all' || kind === 'shot-lists') {
        result.shotLists = project.shotLists.map((list) => ({
          id: list.id,
          name: list.name,
          group: list.group ?? null,
          shotCount: list.shots.length,
          shots: list.shots.map((shot) => ({
            ...shot,
            sceneNumber: shot.sceneId ? sceneNumberById.get(shot.sceneId) ?? null : null,
          })),
        }))
      }
      if (kind === 'all' || kind === 'storyboards') {
        result.storyboards = project.storyboards.map((board) => ({
          id: board.id,
          name: board.name,
          aspectRatio: board.aspectRatio ?? null,
          frameCount: board.frames.length,
          totalDurationSec: board.frames.reduce((sum, frame) => sum + (frame.durationSec ?? 0), 0),
          audioTracks: board.audioTracks ?? [],
          frames: board.frames.map((frame) => ({
            ...frame,
            sceneNumber: frame.sceneId ? sceneNumberById.get(frame.sceneId) ?? null : null,
          })),
        }))
      }
      if (kind === 'all' || kind === 'mood-boards') {
        result.moodBoards = (project.moodBoards ?? []).map((board) => ({
          id: board.id,
          name: board.name,
          scope: board.scope,
          targetId: board.targetId ?? null,
          notes: board.notes,
          itemCount: board.items.length,
          items: board.items,
        }))
      }
      if (kind === 'all' || kind === 'floor-plans') {
        result.floorPlans = (project.floorPlans ?? []).map((plan) => ({
          id: plan.id,
          name: plan.name,
          sceneId: plan.sceneId ?? null,
          sceneNumber: plan.sceneId ? sceneNumberById.get(plan.sceneId) ?? null : null,
          notes: plan.notes,
          width: plan.width,
          height: plan.height,
          itemCount: plan.items.length,
          items: plan.items,
        }))
      }
      return result
    },
  },
  {
    write: false,
    definition: {
      name: 'list_locations_and_call_sheets',
      description: 'List shoot locations (address, parking, hospital, blackoutDates) and daily call sheets.',
      inputSchema: {
        type: 'object',
        properties: { ...PROJECT_PROP },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
    },
    run: async (storage, args) => {
      const loaded = await storage.loadProject(optionalString(args.project))
      const project = loaded.project
      const locationById = new Map(project.locations.map((loc) => [loc.id, loc.name]))
      const scenesByLocation = new Map<string, string[]>()
      for (const scene of project.scenes) {
        if (scene.omitted || !scene.locationId) continue
        const list = scenesByLocation.get(scene.locationId)
        if (list) list.push(scene.number)
        else scenesByLocation.set(scene.locationId, [scene.number])
      }

      const scheduleById = new Map(project.schedules.map((sched) => [sched.id, sched]))
      const dayInfoBySchedule = new Map<string, Map<string, { label: string; date?: string }>>()
      for (const sched of project.schedules) {
        const map = new Map<string, { label: string; date?: string }>()
        for (const day of shootDays(project, sched.id)) {
          map.set(day.dayId, { label: day.label, ...(day.date ? { date: day.date } : {}) })
        }
        dayInfoBySchedule.set(sched.id, map)
      }

      return {
        file: loaded.file,
        locations: project.locations.map((loc) => ({
          id: loc.id,
          name: loc.name,
          address: loc.address,
          lat: loc.lat ?? null,
          lon: loc.lon ?? null,
          parking: loc.parking,
          scoutingNotes: loc.scoutingNotes,
          group: loc.group ?? null,
          hospital: loc.hospital ?? null,
          blackoutDates: loc.blackoutDates ?? [],
          sceneNumbers: scenesByLocation.get(loc.id) ?? [],
        })),
        callSheets: project.callSheets.map((sheet) => {
          const dayInfo = dayInfoBySchedule.get(sheet.scheduleId)?.get(sheet.dayId)
          return {
            id: sheet.id,
            scheduleId: sheet.scheduleId,
            scheduleName: scheduleById.get(sheet.scheduleId)?.name ?? null,
            dayId: sheet.dayId,
            dayLabel: dayInfo?.label ?? null,
            dayDate: dayInfo?.date ?? null,
            generalCall: sheet.generalCall,
            forCast: sheet.forCast,
            locationIds: sheet.locationIds,
            locationNames: sheet.locationIds.map((id) => locationById.get(id) ?? id),
            callsCount: sheet.calls.length,
            calls: sheet.calls,
            weather: sheet.weather ?? null,
            notes: sheet.notes,
            links: sheet.links,
          }
        }),
      }
    },
  },
  {
    write: false,
    definition: {
      name: 'run_script_reader',
      description: 'Run the local rules-based script breakdown suggestions and shoot-day estimator on the project.',
      inputSchema: {
        type: 'object',
        properties: { ...PROJECT_PROP },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
    },
    run: async (storage, args) => {
      const loaded = await storage.loadProject(optionalString(args.project))
      const project = loaded.project
      const sceneById = new Map(project.scenes.map((scene) => [scene.id, scene]))
      const categoryById = new Map(project.categories.map((cat) => [cat.id, cat.name]))
      const suggestions = estimate(project).map((item) => {
        const scene = sceneById.get(item.sceneId)
        return {
          ...item,
          sceneNumber: scene?.number ?? '',
          sceneHeading: scene?.heading ?? '',
          categoryName: categoryById.get(item.categoryId) ?? item.categoryId,
        }
      })
      const summary = shootSummary(project)
      return {
        file: loaded.file,
        shootEstimate: {
          ...summary,
          sentence: estimateSentence(summary),
        },
        suggestionCount: suggestions.length,
        suggestions,
      }
    },
  },

  // ---- Validated Write / Action tools ----
  {
    write: true,
    definition: {
      name: 'apply_commands',
      description:
        'Validate an array of AtomicCommand objects with commandSchema, apply them via apply() + validate(), and save atomically with a rolling .bak backup.',
      inputSchema: {
        type: 'object',
        properties: {
          ...PROJECT_PROP,
          commands: {
            type: 'array',
            minItems: 1,
            description: 'Ordered array of schema-valid AtomicCommand objects.',
            items: { type: 'object' },
          },
        },
        required: ['commands'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    run: async (storage, args) => {
      if (!Array.isArray(args.commands) || args.commands.length === 0) {
        throw new Error('commands must be a non-empty array of AtomicCommand objects.')
      }
      const batch = commandSchema.parse({ type: 'batch', commands: args.commands }) as {
        type: 'batch'
        commands: AtomicCommand[]
      }
      const loaded = await storage.loadProject(optionalString(args.project))
      const updated = validate(apply(loaded.project, batch))
      const saved = await storage.saveProject(loaded, updated)
      return {
        ok: true,
        file: saved.file,
        backupPath: saved.backupPath,
        appliedCount: batch.commands.length,
        commandTypes: batch.commands.map((cmd) => cmd.type),
        title: updated.title,
      }
    },
  },
  {
    write: true,
    definition: {
      name: 'add_or_tag_element',
      description:
        'Create or find a breakdown element (matching or creating its category by name) and link or tag it on the specified scene numbers.',
      inputSchema: {
        type: 'object',
        properties: {
          ...PROJECT_PROP,
          name: { type: 'string', description: 'Element name (e.g. "Flashlight" or "MARA").' },
          category: { type: 'string', description: 'Category ID or name (e.g. "Props", "Cast", or a custom category).' },
          sceneNumbers: {
            type: 'array',
            items: { type: 'string' },
            description: 'Scene numbers to link or tag this element onto.',
          },
          notes: { type: 'string', description: 'Optional element notes.' },
          quote: {
            type: 'string',
            description: 'Optional exact script text quote to record as a scene highlight tag.',
          },
          occurrence: {
            type: 'integer',
            minimum: 1,
            description: '1-based occurrence of quote in the scene (defaults to 1).',
          },
          blackoutDates: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional YYYY-MM-DD unavailable dates for this element.',
          },
        },
        required: ['name', 'category', 'sceneNumbers'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    run: async (storage, args) => {
      const name = requireText(args.name, 'name')
      const categoryQuery = requireText(args.category, 'category')
      const sceneNumbers = requireStringArray(args.sceneNumbers, 'sceneNumbers')
      const notes = optionalString(args.notes)
      const quote = optionalString(args.quote)
      const occurrence = optionalInt(args.occurrence, 'occurrence') ?? 1
      const blackoutDates = optionalStringArray(args.blackoutDates, 'blackoutDates')

      const loaded = await storage.loadProject(optionalString(args.project))
      const project = loaded.project
      const commands: AtomicCommand[] = []

      let category = project.categories.find(
        (item) =>
          item.id.toLowerCase() === categoryQuery.toLowerCase() ||
          item.name.trim().toLowerCase() === categoryQuery.toLowerCase(),
      )
      let createdCategory = false
      if (!category) {
        category = {
          id: newId(),
          name: categoryQuery,
          color: unusedColor(project.categories.map((item) => item.color)),
          letter: unusedLetter(
            categoryQuery,
            project.categories.map((item) => item.letter),
          ),
          builtin: false,
        }
        commands.push({ type: 'add-category', category })
        createdCategory = true
      }

      let element = project.elements.find(
        (item) => item.name.trim().toLowerCase() === name.toLowerCase(),
      )
      let createdElement = false
      if (!element) {
        element = {
          id: newId(),
          name,
          categoryIds: [category.id],
          notes: notes ?? '',
          ...(blackoutDates ? { blackoutDates } : {}),
          source: 'manual',
          status: 'accepted',
        }
        commands.push({ type: 'add-element', element })
        createdElement = true
      } else {
        const patch: {
          categoryIds?: string[]
          notes?: string
          blackoutDates?: string[]
        } = {}
        if (!element.categoryIds.includes(category.id)) {
          patch.categoryIds = [...element.categoryIds, category.id]
        }
        if (notes !== undefined && notes !== element.notes) {
          patch.notes = notes
        }
        if (blackoutDates !== undefined) {
          patch.blackoutDates = blackoutDates
        }
        if (Object.keys(patch).length > 0) {
          commands.push({ type: 'update-element', elementId: element.id, patch })
        }
      }

      const taggedScenes: string[] = []
      const seenSceneIds = new Set<string>()
      for (const rawNum of sceneNumbers) {
        const scene = findSceneByNumber(project.scenes, rawNum)
        if (!scene) {
          throw new Error(`Scene "${rawNum}" not found in "${project.title}".`)
        }
        if (seenSceneIds.has(scene.id)) continue
        seenSceneIds.add(scene.id)

        if (quote) {
          const alreadyTagged = scene.highlights.some(
            (h) => h.elementId === element.id && h.quote === quote && h.occurrence === occurrence,
          )
          if (!alreadyTagged) {
            commands.push({
              type: 'tag',
              sceneId: scene.id,
              elementId: element.id,
              quote,
              occurrence,
            })
          }
        } else if (!scene.elementIds.includes(element.id)) {
          commands.push({
            type: 'update-scene',
            sceneId: scene.id,
            patch: { elementIds: [...scene.elementIds, element.id] },
          })
        }
        taggedScenes.push(scene.number)
      }

      if (category.id === 'builtin-cast') {
        commands.push({ type: 'renumber-cast' })
      }

      const updated =
        commands.length > 0 ? validate(apply(project, { type: 'batch', commands })) : project
      const saved = await storage.saveProject(loaded, updated)

      return {
        ok: true,
        file: saved.file,
        backupPath: saved.backupPath,
        elementId: element.id,
        elementName: element.name,
        categoryId: category.id,
        categoryName: category.name,
        createdCategory,
        createdElement,
        taggedScenes,
      }
    },
  },
  {
    write: true,
    definition: {
      name: 'update_scene_details',
      description:
        'Update a scene’s synopsis, notes, locationId/locationName, storyDay, estPrepMin, or estShootMin by sceneNumber or sceneId.',
      inputSchema: {
        type: 'object',
        properties: {
          ...PROJECT_PROP,
          sceneNumber: { type: 'string', description: 'Scene number (e.g. "3" or "12A").' },
          sceneId: { type: 'string', description: 'Scene ID (alternative to sceneNumber).' },
          synopsis: { type: 'string' },
          notes: { type: 'string' },
          locationId: { type: ['string', 'null'], description: 'Existing location ID, or null to clear.' },
          locationName: {
            type: ['string', 'null'],
            description: 'Location name (matches existing location or creates one), or null to clear.',
          },
          storyDay: { type: ['string', 'null'] },
          estPrepMin: { type: ['integer', 'null'], minimum: 0 },
          estShootMin: { type: ['integer', 'null'], minimum: 0 },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    run: async (storage, args) => {
      const loaded = await storage.loadProject(optionalString(args.project))
      const project = loaded.project
      const scene = resolveScene(project.scenes, optionalString(args.sceneId), optionalString(args.sceneNumber))
      const commands: AtomicCommand[] = []
      const patch: ScenePatch = {}

      if (args.synopsis !== undefined) {
        if (typeof args.synopsis !== 'string') throw new Error('synopsis must be a string.')
        patch.synopsis = args.synopsis
      }
      if (args.notes !== undefined) {
        if (typeof args.notes !== 'string') throw new Error('notes must be a string.')
        patch.notes = args.notes
      }
      if (args.storyDay !== undefined) {
        if (args.storyDay !== null && typeof args.storyDay !== 'string') {
          throw new Error('storyDay must be a string or null.')
        }
        patch.storyDay = args.storyDay === '' ? null : args.storyDay
      }
      if (args.estPrepMin !== undefined) {
        patch.estPrepMin = optionalNullableNonNegInt(args.estPrepMin, 'estPrepMin')
      }
      if (args.estShootMin !== undefined) {
        patch.estShootMin = optionalNullableNonNegInt(args.estShootMin, 'estShootMin')
      }

      let createdLocation = false
      if (args.locationId !== undefined) {
        if (args.locationId !== null && typeof args.locationId !== 'string') {
          throw new Error('locationId must be a string or null.')
        }
        patch.locationId = args.locationId === '' ? null : args.locationId
      } else if (args.locationName !== undefined) {
        if (args.locationName === null || (typeof args.locationName === 'string' && args.locationName.trim() === '')) {
          patch.locationId = null
        } else if (typeof args.locationName === 'string') {
          const wanted = args.locationName.trim()
          const existingLoc = project.locations.find(
            (loc) => loc.name.trim().toLowerCase() === wanted.toLowerCase(),
          )
          if (existingLoc) {
            patch.locationId = existingLoc.id
          } else {
            const locId = newId()
            commands.push({
              type: 'add-location',
              location: {
                id: locId,
                name: wanted,
                address: '',
                parking: '',
                scoutingNotes: '',
              },
            })
            patch.locationId = locId
            createdLocation = true
          }
        } else {
          throw new Error('locationName must be a string or null.')
        }
      }

      if (Object.keys(patch).length === 0) {
        throw new Error('Provide at least one scene field to update.')
      }

      commands.push({ type: 'update-scene', sceneId: scene.id, patch })
      const updated = validate(apply(project, { type: 'batch', commands }))
      const saved = await storage.saveProject(loaded, updated)
      const nextScene = updated.scenes.find((item) => item.id === scene.id)!
      const locationName = nextScene.locationId
        ? updated.locations.find((loc) => loc.id === nextScene.locationId)?.name ?? null
        : null

      return {
        ok: true,
        file: saved.file,
        backupPath: saved.backupPath,
        createdLocation,
        scene: {
          id: nextScene.id,
          number: nextScene.number,
          heading: nextScene.heading,
          synopsis: nextScene.synopsis,
          notes: nextScene.notes,
          locationId: nextScene.locationId ?? null,
          locationName,
          storyDay: nextScene.storyDay ?? null,
          estPrepMin: nextScene.estPrepMin ?? null,
          estShootMin: nextScene.estShootMin ?? null,
        },
      }
    },
  },
  {
    write: true,
    definition: {
      name: 'add_shot_list_shots',
      description: 'Create a shot list or append shots (linked to scene numbers) to an existing shot list.',
      inputSchema: {
        type: 'object',
        properties: {
          ...PROJECT_PROP,
          shotListId: { type: 'string', description: 'Optional existing shot list ID.' },
          shotListName: {
            type: 'string',
            description: 'Existing shot list name (case-insensitive) or name for a new shot list.',
          },
          group: { type: 'string', description: 'Optional group label when creating a new shot list.' },
          shots: {
            type: 'array',
            minItems: 1,
            items: {
              type: 'object',
              properties: {
                number: { type: 'string' },
                sceneNumber: { type: 'string' },
                sceneId: { type: 'string' },
                description: { type: 'string' },
                size: { type: 'string' },
                angle: { type: 'string' },
                movement: { type: 'string' },
                lens: { type: 'string' },
                equipment: { type: 'string' },
                group: { type: 'string' },
                color: { type: 'string' },
                notes: { type: 'string' },
                quote: { type: 'string' },
              },
              required: ['description'],
              additionalProperties: false,
            },
          },
        },
        required: ['shots'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    run: async (storage, args) => {
      if (!Array.isArray(args.shots) || args.shots.length === 0) {
        throw new Error('shots must be a non-empty array.')
      }
      const loaded = await storage.loadProject(optionalString(args.project))
      const project = loaded.project
      const listId = optionalString(args.shotListId)
      const listName = optionalString(args.shotListName)
      const listGroup = optionalString(args.group)

      const existing = listId
        ? project.shotLists.find((item) => item.id === listId)
        : listName
          ? project.shotLists.find((item) => item.name.trim().toLowerCase() === listName.toLowerCase())
          : undefined
      if (listId && !existing) {
        throw new Error(`Shot list with id "${listId}" not found.`)
      }

      const startIndex = existing ? existing.shots.length : 0
      const builtShots: Shot[] = args.shots.map((raw, idx) => {
        if (!isRecord(raw)) throw new Error(`shots[${idx}] must be an object.`)
        const description = requireText(raw.description, `shots[${idx}].description`)
        const sceneId = resolveOptionalSceneId(
          project.scenes,
          optionalString(raw.sceneId),
          optionalString(raw.sceneNumber),
        )
        const number = optionalString(raw.number) ?? String(startIndex + idx + 1)
        const shot: Shot = {
          id: newId(),
          number,
          ...(sceneId ? { sceneId } : {}),
          description,
          size: optionalString(raw.size) ?? '',
          angle: optionalString(raw.angle) ?? '',
          movement: optionalString(raw.movement) ?? '',
          lens: optionalString(raw.lens) ?? '',
          equipment: optionalString(raw.equipment) ?? '',
          ...(optionalString(raw.group) ? { group: optionalString(raw.group)! } : {}),
          ...(optionalString(raw.color) ? { color: optionalString(raw.color)! } : {}),
          notes: optionalString(raw.notes) ?? '',
          ...(optionalString(raw.quote) ? { quote: optionalString(raw.quote)! } : {}),
        }
        return shot
      })

      let shotListId: string
      let shotListName: string
      let createdShotList = false
      let command: AtomicCommand

      if (existing) {
        shotListId = existing.id
        shotListName = existing.name
        command = {
          type: 'update-shot-list',
          shotListId: existing.id,
          patch: { shots: [...existing.shots, ...builtShots] },
        }
      } else {
        shotListId = newId()
        shotListName = listName ?? 'Main Shot List'
        createdShotList = true
        command = {
          type: 'add-shot-list',
          shotList: {
            id: shotListId,
            name: shotListName,
            ...(listGroup ? { group: listGroup } : {}),
            shots: builtShots,
          },
        }
      }

      const updated = validate(apply(project, command))
      const saved = await storage.saveProject(loaded, updated)
      const finalList = updated.shotLists.find((item) => item.id === shotListId)!

      return {
        ok: true,
        file: saved.file,
        backupPath: saved.backupPath,
        shotListId,
        shotListName,
        createdShotList,
        addedCount: builtShots.length,
        totalShots: finalList.shots.length,
      }
    },
  },
  {
    write: true,
    definition: {
      name: 'add_storyboard_frames',
      description: 'Create a storyboard or append frames (linked to scene numbers) to an existing storyboard.',
      inputSchema: {
        type: 'object',
        properties: {
          ...PROJECT_PROP,
          storyboardId: { type: 'string', description: 'Optional existing storyboard ID.' },
          storyboardName: {
            type: 'string',
            description: 'Existing storyboard name (case-insensitive) or name for a new storyboard.',
          },
          aspectRatio: {
            type: 'string',
            enum: [...aspectRatios],
            description: 'Optional aspect ratio when creating a storyboard.',
          },
          frames: {
            type: 'array',
            minItems: 1,
            items: {
              type: 'object',
              properties: {
                number: { type: 'string' },
                sceneNumber: { type: 'string' },
                sceneId: { type: 'string' },
                title: { type: 'string' },
                notes: { type: 'string' },
                shotSize: { type: 'string' },
                quote: { type: 'string' },
                durationSec: { type: 'number', exclusiveMinimum: 0 },
              },
              required: ['title'],
              additionalProperties: false,
            },
          },
        },
        required: ['frames'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    run: async (storage, args) => {
      if (!Array.isArray(args.frames) || args.frames.length === 0) {
        throw new Error('frames must be a non-empty array.')
      }
      const loaded = await storage.loadProject(optionalString(args.project))
      const project = loaded.project
      const boardId = optionalString(args.storyboardId)
      const boardName = optionalString(args.storyboardName)
      const aspectRatio = optionalAspectRatio(args.aspectRatio)

      const existing = boardId
        ? project.storyboards.find((item) => item.id === boardId)
        : boardName
          ? project.storyboards.find((item) => item.name.trim().toLowerCase() === boardName.toLowerCase())
          : undefined
      if (boardId && !existing) {
        throw new Error(`Storyboard with id "${boardId}" not found.`)
      }

      const startIndex = existing ? existing.frames.length : 0
      const builtFrames: StoryboardFrame[] = args.frames.map((raw, idx) => {
        if (!isRecord(raw)) throw new Error(`frames[${idx}] must be an object.`)
        const title = requireText(raw.title, `frames[${idx}].title`)
        const sceneId = resolveOptionalSceneId(
          project.scenes,
          optionalString(raw.sceneId),
          optionalString(raw.sceneNumber),
        )
        const number = optionalString(raw.number) ?? String(startIndex + idx + 1)
        const durationSec = optionalPositiveNumber(raw.durationSec, `frames[${idx}].durationSec`)
        const frame: StoryboardFrame = {
          id: newId(),
          number,
          ...(sceneId ? { sceneId } : {}),
          title,
          notes: optionalString(raw.notes) ?? '',
          ...(optionalString(raw.shotSize) ? { shotSize: optionalString(raw.shotSize)! } : {}),
          ...(optionalString(raw.quote) ? { quote: optionalString(raw.quote)! } : {}),
          ...(durationSec !== undefined ? { durationSec } : {}),
        }
        return frame
      })

      let storyboardId: string
      let storyboardName: string
      let createdStoryboard = false
      let command: AtomicCommand

      if (existing) {
        storyboardId = existing.id
        storyboardName = existing.name
        command = {
          type: 'update-storyboard',
          storyboardId: existing.id,
          patch: { frames: [...existing.frames, ...builtFrames] },
        }
      } else {
        storyboardId = newId()
        storyboardName = boardName ?? 'Main Storyboard'
        createdStoryboard = true
        command = {
          type: 'add-storyboard',
          storyboard: {
            id: storyboardId,
            name: storyboardName,
            ...(aspectRatio ? { aspectRatio } : {}),
            frames: builtFrames,
          },
        }
      }

      const updated = validate(apply(project, command))
      const saved = await storage.saveProject(loaded, updated)
      const finalBoard = updated.storyboards.find((item) => item.id === storyboardId)!

      return {
        ok: true,
        file: saved.file,
        backupPath: saved.backupPath,
        storyboardId,
        storyboardName,
        createdStoryboard,
        addedCount: builtFrames.length,
        totalFrames: finalBoard.frames.length,
      }
    },
  },
  {
    write: true,
    definition: {
      name: 'propose_schedule_version',
      description:
        'Duplicate the active (or specified) schedule into a new named schedule version — preserving the user’s primary schedule — and optionally auto-sort it by multi-level sort keys.',
      inputSchema: {
        type: 'object',
        properties: {
          ...PROJECT_PROP,
          name: { type: 'string', description: 'Name for the proposed schedule version (e.g. "Location-Optimized Plan").' },
          sourceScheduleId: { type: 'string', description: 'Optional schedule ID to duplicate (defaults to activeScheduleId).' },
          sortBy: {
            type: 'array',
            items: { type: 'string', enum: [...VALID_SORT_KEYS] },
            description: 'Optional ordered multi-level sort keys (e.g. ["location", "int-ext", "day-night", "cast"]).',
          },
          setActive: {
            type: 'boolean',
            description: 'Whether to make the new version active (defaults to false to preserve the user’s primary schedule).',
          },
        },
        required: ['name'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    run: async (storage, args) => {
      const name = requireText(args.name, 'name')
      const sourceScheduleId = optionalString(args.sourceScheduleId)
      const sortBy = optionalSortKeys(args.sortBy)
      const setActive = Boolean(args.setActive)

      const loaded = await storage.loadProject(optionalString(args.project))
      const project = loaded.project
      const baseSchedule = resolveSchedule(project, sourceScheduleId, undefined)

      let next = apply(project, {
        type: 'duplicate-schedule',
        scheduleId: baseSchedule.id,
        name,
      })
      const created = next.schedules[next.schedules.length - 1]
      if (!created) {
        throw new Error('Failed to duplicate schedule.')
      }

      if (sortBy.length > 0) {
        const sortedStrips = sortScheduleStrips(
          created.strips,
          next.scenes,
          next.elements,
          sortBy,
          next.locations,
        )
        next = apply(next, {
          type: 'set-strips',
          scheduleId: created.id,
          strips: sortedStrips,
        })
      }

      if (setActive) {
        next = apply(next, { type: 'set-active-schedule', scheduleId: created.id })
      }

      const validated = validate(next)
      const saved = await storage.saveProject(loaded, validated)
      const metrics = scheduleMetrics(validated, created.id)
      const conflicts = analyzeScheduleConflicts(validated, created.id).conflicts

      return {
        ok: true,
        file: saved.file,
        backupPath: saved.backupPath,
        scheduleId: created.id,
        name: created.name,
        sourceScheduleId: baseSchedule.id,
        activeScheduleId: validated.activeScheduleId,
        sortBy,
        metrics: {
          ...metrics,
          avgPagesPerDay: formatAvgPages(metrics.avgEighthsPerDay),
        },
        conflictsCount: conflicts.length,
      }
    },
  },
]

const TOOL_MAP = new Map<string, ToolSpec>(TOOL_SPECS.map((spec) => [spec.definition.name, spec]))

export function listTools(readOnly: boolean): McpToolDefinition[] {
  return TOOL_SPECS.map((spec) => {
    if (!readOnly || !spec.write) return spec.definition
    return {
      ...spec.definition,
      description: `[Disabled in --read-only mode] ${spec.definition.description}`,
    }
  })
}

export function hasTool(name: string): boolean {
  return TOOL_MAP.has(name)
}

export async function callTool(
  storage: McpStorage,
  name: string,
  rawArgs: unknown,
): Promise<unknown> {
  const spec = TOOL_MAP.get(name)
  if (!spec) {
    throw new Error(`Unknown tool "${name}".`)
  }
  if (spec.write && storage.readOnly) {
    throw new Error(`Write tool "${name}" is disabled because the server was started with --read-only.`)
  }
  const args = rawArgs === undefined ? {} : rawArgs
  if (!isRecord(args)) {
    throw new Error('Tool arguments must be a JSON object.')
  }
  return spec.run(storage, args)
}

export function buildProjectSummary(file: string, project: Project) {
  const activeScenes = project.scenes.filter((scene) => !scene.omitted)
  const omittedScenes = project.scenes.length - activeScenes.length
  const fountain = project.script?.fountain ?? ''
  const lineCount = project.script ? splitLines(fountain).length : 0
  const wordCount = fountain.trim() ? fountain.trim().split(/\s+/).length : 0
  const summary = shootSummary(project)

  return {
    file,
    id: project.id,
    title: project.title,
    company: project.company ?? null,
    group: project.group ?? null,
    archived: project.archived,
    settings: project.settings,
    script: {
      present: Boolean(project.script),
      source: project.script?.source ?? null,
      locked: project.script?.locked ?? false,
      titlePage: project.script?.titlePage ?? {},
      lineCount,
      wordCount,
      pageCount: project.script?.importReport.pageCount ?? 0,
      importIssuesCount: project.script?.importReport.issues.length ?? 0,
      revisionColor: project.script?.revisionColor ?? null,
      revisionDate: project.script?.revisionDate ?? null,
      revisionBaseSnapshotId: project.script?.revisionBaseSnapshotId ?? null,
      snapshotCount: project.snapshots.length,
    },
    counts: {
      scenes: project.scenes.length,
      activeScenes: activeScenes.length,
      omittedScenes,
      categories: project.categories.length,
      elements: project.elements.length,
      schedules: project.schedules.length,
      shotLists: project.shotLists.length,
      totalShots: project.shotLists.reduce((sum, list) => sum + list.shots.length, 0),
      storyboards: project.storyboards.length,
      totalFrames: project.storyboards.reduce((sum, board) => sum + board.frames.length, 0),
      moodBoards: (project.moodBoards ?? []).length,
      floorPlans: (project.floorPlans ?? []).length,
      locations: project.locations.length,
      callSheets: project.callSheets.length,
      contacts: project.contacts.length,
      media: Object.keys(project.media).length,
    },
    shootEstimate: {
      ...summary,
      sentence: estimateSentence(summary),
    },
  }
}

function collectSceneElementIds(scene: Scene): Set<string> {
  const ids = new Set(scene.elementIds)
  for (const highlight of scene.highlights) {
    if (!highlight.lost) ids.add(highlight.elementId)
  }
  return ids
}

function formatEighths(eighths: number): string {
  const whole = Math.floor(eighths / 8)
  const rem = eighths % 8
  if (whole === 0) return `${rem}/8`
  if (rem === 0) return String(whole)
  return `${whole} ${rem}/8`
}

function findSceneByNumber(scenes: readonly Scene[], sceneNumber: string): Scene | undefined {
  const key = sceneNumber.trim().toLowerCase()
  return scenes.find((scene) => scene.number.trim().toLowerCase() === key)
}

function resolveScene(scenes: readonly Scene[], sceneId?: string, sceneNumber?: string): Scene {
  if (sceneId) {
    const found = scenes.find((scene) => scene.id === sceneId)
    if (!found) throw new Error(`Scene with id "${sceneId}" not found.`)
    return found
  }
  if (sceneNumber) {
    const found = findSceneByNumber(scenes, sceneNumber)
    if (!found) throw new Error(`Scene "${sceneNumber}" not found.`)
    return found
  }
  throw new Error('Specify either sceneNumber or sceneId.')
}

function resolveOptionalSceneId(
  scenes: readonly Scene[],
  sceneId?: string,
  sceneNumber?: string,
): string | undefined {
  if (!sceneId && !sceneNumber) return undefined
  return resolveScene(scenes, sceneId, sceneNumber).id
}

function resolveSchedule(project: Project, scheduleId?: string, scheduleName?: string): Schedule {
  if (scheduleId) {
    const found = project.schedules.find((item) => item.id === scheduleId)
    if (!found) throw new Error(`Schedule with id "${scheduleId}" not found.`)
    return found
  }
  if (scheduleName) {
    const key = scheduleName.trim().toLowerCase()
    const found = project.schedules.find((item) => item.name.trim().toLowerCase() === key)
    if (!found) throw new Error(`Schedule named "${scheduleName}" not found.`)
    return found
  }
  const active = project.schedules.find((item) => item.id === project.activeScheduleId)
  if (!active) throw new Error('Active schedule not found.')
  return active
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function optionalString(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw new Error('Expected a string parameter.')
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function requireText(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${label} must be a non-empty string.`)
  }
  return value.trim()
}

function optionalInt(value: unknown, label: string): number | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new Error(`${label} must be a positive integer.`)
  }
  return value
}

function optionalNullableNonNegInt(value: unknown, label: string): number | null {
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer or null.`)
  }
  return value
}

function optionalPositiveNumber(value: unknown, label: string): number | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new Error(`${label} must be a positive number.`)
  }
  return value
}

function requireStringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw new Error(`${label} must be an array of strings.`)
  }
  return value.map((item) => item.trim()).filter((item) => item.length > 0)
}

function optionalStringArray(value: unknown, label: string): string[] | undefined {
  if (value === undefined) return undefined
  return requireStringArray(value, label)
}

function optionalAspectRatio(value: unknown): AspectRatio | undefined {
  const str = optionalString(value)
  if (!str) return undefined
  if ((aspectRatios as readonly string[]).includes(str)) return str as AspectRatio
  throw new Error(`aspectRatio must be one of: ${aspectRatios.join(', ')}.`)
}

function optionalSortKeys(value: unknown): StripSortKey[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new Error('sortBy must be an array of sort keys.')
  const out: StripSortKey[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !(VALID_SORT_KEYS as readonly string[]).includes(item)) {
      throw new Error(`Invalid sort key "${String(item)}". Valid keys: ${VALID_SORT_KEYS.join(', ')}.`)
    }
    out.push(item as StripSortKey)
  }
  return out
}

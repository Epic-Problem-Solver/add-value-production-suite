import { z } from 'zod'
import { FORMAT_VERSION } from './defaults'
import {
  bannerTypes,
  elementSources,
  elementStatuses,
  importIssueKinds,
  intExts,
  moduleKeys,
  scriptSources,
  shareModes,
  type Project,
  type Strip,
} from './types'

const id = z.string().min(1)
const text = z.string().refine((value) => value.trim().length > 0, 'Text is empty.')
const tokenName = z.string().min(1).refine((value) => !/[#\s]/.test(value), 'Color must be a token name.')

const highlightSchema = z.strictObject({
  elementId: id,
  quote: text,
  occurrence: z.number().int().positive(),
  lost: z.boolean().optional(),
})

const sceneSchema = z.strictObject({
  id,
  number: z.string(),
  omitted: z.boolean(),
  intExt: z.enum(intExts),
  set: z.string(),
  timeOfDay: z.string(),
  heading: z.string(),
  lineStart: z.number().int().nonnegative(),
  lineEnd: z.number().int().nonnegative(),
  pageStart: z.number().int().nonnegative(),
  eighths: z.number().int().nonnegative(),
  synopsis: z.string(),
  notes: z.string(),
  locationId: id.optional(),
  storyDay: z.string().optional(),
  estPrepMin: z.number().int().nonnegative().optional(),
  estShootMin: z.number().int().nonnegative().optional(),
  elementIds: z.array(id),
  highlights: z.array(highlightSchema),
})

const categorySchema = z.strictObject({
  id,
  name: text,
  color: tokenName,
  letter: text,
  builtin: z.boolean(),
})

const elementSchema = z.strictObject({
  id,
  name: text,
  categoryIds: z.array(id),
  castId: z.number().int().positive().optional(),
  notes: z.string(),
  photo: id.optional(),
  source: z.enum(elementSources),
  status: z.enum(elementStatuses),
})

const stripSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('scene'), id, sceneId: id, dayId: id.nullable() }),
  z.strictObject({
    kind: z.literal('manual'),
    id,
    title: text,
    eighths: z.number().int().nonnegative(),
    dayId: id.nullable(),
    castIds: z.array(id),
  }),
  z.strictObject({
    kind: z.literal('day'),
    id,
    date: z.string().optional(),
    label: z.string(),
  }),
  z.strictObject({
    kind: z.literal('banner'),
    id,
    text: z.string(),
    type: z.enum(bannerTypes),
    durationMin: z.number().int().nonnegative().optional(),
  }),
])

const scheduleSchema = z.strictObject({
  id,
  name: text,
  strips: z.array(stripSchema),
  startDate: z.string().optional(),
})

const contactRefSchema = z.strictObject({
  contactId: id,
  departmentId: id,
  role: text,
  castElementId: id.optional(),
})

const departmentSchema = z.strictObject({
  id,
  name: text,
  roles: z.array(text),
})

const hospitalSchema = z.strictObject({
  name: text,
  address: z.string(),
  phone: z.string(),
  source: z.enum(['manual', 'osm']),
})

const locationSchema = z.strictObject({
  id,
  name: text,
  address: z.string(),
  lat: z.number().finite().optional(),
  lon: z.number().finite().optional(),
  parking: z.string(),
  contactId: id.optional(),
  scoutingNotes: z.string(),
  group: z.string().optional(),
  hospital: hospitalSchema.optional(),
})

const weatherSchema = z.strictObject({
  summary: z.string(),
  high: z.string(),
  low: z.string(),
  sunrise: z.string().optional(),
  sunset: z.string().optional(),
  fetchedAt: z.string(),
  source: z.enum(['nws', 'manual']),
})

const callSheetSchema = z.strictObject({
  id,
  dayId: id,
  scheduleId: id,
  generalCall: z.string(),
  calls: z.array(
    z.strictObject({
      contactId: id,
      time: z.string(),
      privateNote: z.string().optional(),
    }),
  ),
  locationIds: z.array(id),
  weather: weatherSchema.optional(),
  notes: z.array(
    z.strictObject({
      departmentId: id.optional(),
      text: z.string(),
    }),
  ),
  links: z.array(
    z.strictObject({
      label: z.string(),
      url: z.string(),
    }),
  ),
  forCast: z.boolean(),
})

const importReportSchema = z.strictObject({
  sceneCount: z.number().int().nonnegative(),
  pageCount: z.number().int().nonnegative(),
  issues: z.array(
    z.strictObject({
      line: z.number().int().nonnegative(),
      kind: z.enum(importIssueKinds),
      text: z.string(),
    }),
  ),
})

const scriptSchema = z.strictObject({
  source: z.enum(scriptSources),
  fountain: z.string(),
  titlePage: z.record(z.string(), z.string()),
  locked: z.boolean(),
  pdfPages: id.optional(),
  importReport: importReportSchema,
})

const settingsSchema = z.strictObject({
  paper: z.enum(['letter', 'a4']),
  timeZone: text,
  linesPerPage: z.number().int().positive(),
  dayLengthHours: z.number().positive(),
  eighthsPerDay: z.number().int().positive(),
})

const shotListSchema = z.strictObject({ id })
const storyboardSchema = z.strictObject({ id })
const snapshotSchema = z.strictObject({
  id,
  fountain: z.string(),
  sceneIds: z.array(id),
})
const mediaRefSchema = z.strictObject({
  mime: z.string(),
  bytes: z.number().int().nonnegative(),
  name: z.string(),
})

export const contactSchema = z.strictObject({
  id,
  name: text,
  phone: z.string().optional(),
  email: z.string().optional(),
  photo: id.optional(),
  notes: z.string(),
  shareOnCallSheet: z.enum(shareModes),
})

function duplicate(values: readonly string[], label: string, ctx: z.RefinementCtx, path: (string | number)[]) {
  const seen = new Set<string>()
  values.forEach((value, index) => {
    if (seen.has(value)) {
      ctx.addIssue({ code: 'custom', message: `Duplicate ${label} ${value}.`, path: [...path, index] })
    }
    seen.add(value)
  })
}

function checkStrips(strips: Strip[], sceneIds: Set<string>, ctx: z.RefinementCtx, path: (string | number)[]) {
  const ids = new Set<string>()
  const dayIds = new Set(strips.filter((strip) => strip.kind === 'day').map((strip) => strip.id))
  strips.forEach((strip, index) => {
    if (ids.has(strip.id)) {
      ctx.addIssue({ code: 'custom', message: `Duplicate strip id ${strip.id}.`, path: [...path, index, 'id'] })
    }
    ids.add(strip.id)
    if ((strip.kind === 'scene' || strip.kind === 'manual') && strip.dayId && !dayIds.has(strip.dayId)) {
      ctx.addIssue({
        code: 'custom',
        message: `Strip ${strip.id} names a missing day.`,
        path: [...path, index, 'dayId'],
      })
    }
    if (strip.kind === 'scene' && !sceneIds.has(strip.sceneId)) {
      ctx.addIssue({
        code: 'custom',
        message: `Strip ${strip.id} names a missing scene.`,
        path: [...path, index, 'sceneId'],
      })
    }
  })
}

export const projectSchema = z
  .strictObject({
    formatVersion: z.literal(FORMAT_VERSION),
    appVersion: text,
    id,
    title: text,
    company: text.optional(),
    group: text.optional(),
    archived: z.boolean(),
    hiddenModules: z.array(z.enum(moduleKeys)),
    settings: settingsSchema,
    script: scriptSchema.nullable(),
    scenes: z.array(sceneSchema),
    categories: z.array(categorySchema),
    elements: z.array(elementSchema),
    schedules: z.array(scheduleSchema).min(1),
    activeScheduleId: id,
    contacts: z.array(contactRefSchema),
    departments: z.array(departmentSchema).optional(),
    locations: z.array(locationSchema),
    callSheets: z.array(callSheetSchema),
    shotLists: z.array(shotListSchema),
    storyboards: z.array(storyboardSchema),
    snapshots: z.array(snapshotSchema),
    media: z.record(z.string().min(1), mediaRefSchema),
  })
  .superRefine((project, ctx) => {
    duplicate(project.hiddenModules, 'module', ctx, ['hiddenModules'])
    duplicate(
      project.scenes.map((scene) => scene.id),
      'scene id',
      ctx,
      ['scenes'],
    )
    duplicate(
      project.categories.map((category) => category.id),
      'category id',
      ctx,
      ['categories'],
    )
    duplicate(
      project.elements.map((element) => element.id),
      'element id',
      ctx,
      ['elements'],
    )
    duplicate(
      project.schedules.map((schedule) => schedule.id),
      'schedule id',
      ctx,
      ['schedules'],
    )
    duplicate(
      project.locations.map((location) => location.id),
      'location id',
      ctx,
      ['locations'],
    )
    duplicate(
      project.callSheets.map((callSheet) => callSheet.id),
      'call sheet id',
      ctx,
      ['callSheets'],
    )
    if (!project.schedules.some((schedule) => schedule.id === project.activeScheduleId)) {
      ctx.addIssue({
        code: 'custom',
        message: 'activeScheduleId does not match a schedule.',
        path: ['activeScheduleId'],
      })
    }
    const sceneIds = new Set(project.scenes.map((scene) => scene.id))
    project.scenes.forEach((scene, index) => {
      if (scene.lineEnd < scene.lineStart) {
        ctx.addIssue({
          code: 'custom',
          message: 'Scene lineEnd is before lineStart.',
          path: ['scenes', index, 'lineEnd'],
        })
      }
      duplicate(scene.elementIds, 'element id on scene', ctx, ['scenes', index, 'elementIds'])
      const tags = new Set<string>()
      scene.highlights.forEach((highlight, highlightIndex) => {
        const key = `${highlight.elementId}\0${highlight.quote}\0${highlight.occurrence}`
        if (tags.has(key)) {
          ctx.addIssue({
            code: 'custom',
            message: 'Duplicate tag on scene.',
            path: ['scenes', index, 'highlights', highlightIndex],
          })
        }
        tags.add(key)
      })
    })
    project.schedules.forEach((schedule, index) => {
      checkStrips(schedule.strips, sceneIds, ctx, ['schedules', index, 'strips'])
    })
    const refs = new Set<string>()
    project.contacts.forEach((ref, index) => {
      const key = `${ref.contactId}\0${ref.departmentId}\0${ref.role}`
      if (refs.has(key)) {
        ctx.addIssue({ code: 'custom', message: 'Duplicate contact role.', path: ['contacts', index] })
      }
      refs.add(key)
    })
    const departments = project.departments ?? []
    duplicate(
      departments.map((department) => department.id),
      'department id',
      ctx,
      ['departments'],
    )
    const departmentNames = new Set<string>()
    departments.forEach((department, index) => {
      const name = department.name.trim().toLowerCase()
      if (departmentNames.has(name)) {
        ctx.addIssue({
          code: 'custom',
          message: 'A department with that name already exists.',
          path: ['departments', index, 'name'],
        })
      }
      departmentNames.add(name)
      const roles = new Set<string>()
      department.roles.forEach((role, roleIndex) => {
        const key = role.trim().toLowerCase()
        if (roles.has(key)) {
          ctx.addIssue({
            code: 'custom',
            message: 'That role is already on this department.',
            path: ['departments', index, 'roles', roleIndex],
          })
        }
        roles.add(key)
      })
    })
  })

const scenePatchSchema = z
  .strictObject({
    number: z.string().optional(),
    omitted: z.boolean().optional(),
    intExt: z.enum(intExts).optional(),
    set: z.string().optional(),
    timeOfDay: z.string().optional(),
    heading: z.string().optional(),
    lineStart: z.number().int().nonnegative().optional(),
    lineEnd: z.number().int().nonnegative().optional(),
    pageStart: z.number().int().nonnegative().optional(),
    eighths: z.number().int().nonnegative().optional(),
    synopsis: z.string().optional(),
    notes: z.string().optional(),
    locationId: id.nullable().optional(),
    storyDay: z.string().nullable().optional(),
    estPrepMin: z.number().int().nonnegative().nullable().optional(),
    estShootMin: z.number().int().nonnegative().nullable().optional(),
    elementIds: z.array(id).optional(),
    highlights: z.array(highlightSchema).optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const categoryPatchSchema = z
  .strictObject({
    name: text.optional(),
    color: tokenName.optional(),
    letter: text.optional(),
    builtin: z.boolean().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const elementPatchSchema = z
  .strictObject({
    name: text.optional(),
    categoryIds: z.array(id).optional(),
    castId: z.number().int().positive().nullable().optional(),
    notes: z.string().optional(),
    photo: id.nullable().optional(),
    source: z.enum(elementSources).optional(),
    status: z.enum(elementStatuses).optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const schedulePatchSchema = z
  .strictObject({
    name: text.optional(),
    startDate: z.string().nullable().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const contactRefPatchSchema = z
  .strictObject({
    contactId: id.optional(),
    departmentId: id.optional(),
    role: text.optional(),
    castElementId: id.nullable().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const departmentPatchSchema = z
  .strictObject({
    name: text.optional(),
    roles: z.array(text).optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const locationPatchSchema = z
  .strictObject({
    name: text.optional(),
    address: z.string().optional(),
    lat: z.number().finite().nullable().optional(),
    lon: z.number().finite().nullable().optional(),
    parking: z.string().optional(),
    contactId: id.nullable().optional(),
    scoutingNotes: z.string().optional(),
    group: z.string().nullable().optional(),
    hospital: hospitalSchema.nullable().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const callSheetPatchSchema = z
  .strictObject({
    dayId: id.optional(),
    scheduleId: id.optional(),
    generalCall: z.string().optional(),
    calls: callSheetSchema.shape.calls.optional(),
    locationIds: z.array(id).optional(),
    weather: weatherSchema.nullable().optional(),
    notes: callSheetSchema.shape.notes.optional(),
    links: callSheetSchema.shape.links.optional(),
    forCast: z.boolean().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const settingsPatchSchema = z
  .strictObject({
    paper: z.enum(['letter', 'a4']).optional(),
    timeZone: text.optional(),
    linesPerPage: z.number().int().positive().optional(),
    dayLengthHours: z.number().positive().optional(),
    eighthsPerDay: z.number().int().positive().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const tagSchema = {
  sceneId: id,
  elementId: id,
  quote: text,
  occurrence: z.number().int().positive(),
}

export const commandSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('rename-project'), title: z.string().min(1) }),
  z
    .strictObject({
      type: z.literal('set-project-meta'),
      company: z.string().nullable().optional(),
      group: z.string().nullable().optional(),
    })
    .refine((command) => command.company !== undefined || command.group !== undefined, 'Patch is empty.'),
  z.strictObject({ type: z.literal('set-archived'), archived: z.boolean() }),
  z.strictObject({
    type: z.literal('set-hidden-modules'),
    hiddenModules: z.array(z.enum(moduleKeys)),
  }),
  z.strictObject({ type: z.literal('set-settings'), settings: settingsPatchSchema }),
  z.strictObject({
    type: z.literal('set-script'),
    script: scriptSchema.nullable(),
    scenes: z.array(sceneSchema).optional(),
  }),
  z.strictObject({ type: z.literal('set-script-locked'), locked: z.boolean() }),
  z.strictObject({ type: z.literal('add-scene'), scene: sceneSchema, afterSceneId: id.optional() }),
  z.strictObject({ type: z.literal('update-scene'), sceneId: id, patch: scenePatchSchema }),
  z.strictObject({ type: z.literal('omit-scene'), sceneId: id, omitted: z.boolean() }),
  z.strictObject({ type: z.literal('add-category'), category: categorySchema }),
  z.strictObject({ type: z.literal('update-category'), categoryId: id, patch: categoryPatchSchema }),
  z.strictObject({ type: z.literal('remove-category'), categoryId: id }),
  z.strictObject({ type: z.literal('add-element'), element: elementSchema }),
  z.strictObject({ type: z.literal('update-element'), elementId: id, patch: elementPatchSchema }),
  z.strictObject({ type: z.literal('remove-element'), elementId: id }),
  z.strictObject({ type: z.literal('renumber-cast') }),
  z.strictObject({
    type: z.literal('merge-elements'),
    keepId: id,
    dropIds: z.array(id).min(1),
  }),
  z.strictObject({ type: z.literal('tag'), ...tagSchema }),
  z.strictObject({ type: z.literal('remove-tag'), ...tagSchema }),
  z.strictObject({ type: z.literal('mark-tag-lost'), ...tagSchema }),
  z.strictObject({ type: z.literal('add-schedule'), schedule: scheduleSchema }),
  z.strictObject({ type: z.literal('update-schedule'), scheduleId: id, patch: schedulePatchSchema }),
  z.strictObject({ type: z.literal('set-active-schedule'), scheduleId: id }),
  z.strictObject({ type: z.literal('duplicate-schedule'), scheduleId: id, name: text.optional() }),
  z.strictObject({ type: z.literal('set-strips'), scheduleId: id, strips: z.array(stripSchema) }),
  z.strictObject({ type: z.literal('add-contact-ref'), ref: contactRefSchema }),
  z.strictObject({
    type: z.literal('update-contact-ref'),
    contactId: id,
    departmentId: id,
    role: text,
    patch: contactRefPatchSchema,
  }),
  z.strictObject({
    type: z.literal('remove-contact-ref'),
    contactId: id,
    departmentId: id,
    role: text,
  }),
  z.strictObject({ type: z.literal('add-department'), department: departmentSchema }),
  z.strictObject({
    type: z.literal('update-department'),
    departmentId: id,
    patch: departmentPatchSchema,
  }),
  z.strictObject({ type: z.literal('remove-department'), departmentId: id }),
  z.strictObject({ type: z.literal('add-location'), location: locationSchema }),
  z.strictObject({ type: z.literal('update-location'), locationId: id, patch: locationPatchSchema }),
  z.strictObject({ type: z.literal('remove-location'), locationId: id }),
  z.strictObject({ type: z.literal('add-call-sheet'), callSheet: callSheetSchema }),
  z.strictObject({ type: z.literal('update-call-sheet'), callSheetId: id, patch: callSheetPatchSchema }),
  z.strictObject({ type: z.literal('remove-call-sheet'), callSheetId: id }),
])

export function validate(input: unknown): Project {
  return projectSchema.parse(input)
}

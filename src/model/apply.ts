import { assignCastIds } from './cast'
import { newId } from './ids'
import { commandSchema, validate } from './schema'
import { syncSceneStrips } from './strips'
import type { Command, ContactRef, Highlight, Id, Project, Scene, Schedule, Strip } from './types'

export class ApplyError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ApplyError'
  }
}

export function apply(project: Project, command: Command, ids: () => string = newId): Project {
  const parsed = commandSchema.parse(command) as Command
  const next = structuredClone(project)
  applyCommand(next, parsed, ids)
  return validate(next)
}

function applyCommand(project: Project, command: Command, ids: () => string): void {
  switch (command.type) {
    case 'rename-project':
      assertText(command.title, 'Title')
      project.title = command.title
      return
    case 'set-project-meta':
      writeOptional(project, 'company', blankToNull(command.company))
      writeOptional(project, 'group', blankToNull(command.group))
      return
    case 'set-archived':
      project.archived = command.archived
      return
    case 'set-hidden-modules':
      assertUnique(command.hiddenModules, 'That module is already hidden.')
      project.hiddenModules = [...command.hiddenModules]
      return
    case 'set-settings':
      project.settings = { ...project.settings, ...command.settings }
      return
    case 'set-script':
      project.script = command.script
      if (command.scenes) {
        assertUnique(
          command.scenes.map((scene) => scene.id),
          'Two scenes share an id.',
        )
        for (const scene of command.scenes) assertScene(scene)
        project.scenes = command.scenes
        syncSceneStrips(project, ids)
      }
      return
    case 'set-script-locked':
      if (!project.script) throw new ApplyError('There is no script to lock.')
      project.script = { ...project.script, locked: command.locked }
      return
    case 'add-scene': {
      assertNewId(project.scenes, command.scene.id, 'scene')
      assertScene(command.scene)
      if (!command.afterSceneId) {
        project.scenes = [...project.scenes, command.scene]
      } else {
        const index = project.scenes.findIndex((scene) => scene.id === command.afterSceneId)
        if (index < 0) throw new ApplyError('There is no scene to insert after.')
        const scenes = project.scenes.slice()
        scenes.splice(index + 1, 0, command.scene)
        project.scenes = scenes
      }
      syncSceneStrips(project, ids)
      return
    }
    case 'update-scene': {
      const scene = requireById(project.scenes, command.sceneId, 'scene')
      if (command.patch.locationId) requireById(project.locations, command.patch.locationId, 'location')
      Object.assign(scene, definedPatch(command.patch))
      writeOptional(scene, 'locationId', command.patch.locationId)
      writeOptional(scene, 'storyDay', command.patch.storyDay)
      writeOptional(scene, 'estPrepMin', command.patch.estPrepMin)
      writeOptional(scene, 'estShootMin', command.patch.estShootMin)
      assertScene(scene)
      return
    }
    case 'omit-scene': {
      const scene = requireById(project.scenes, command.sceneId, 'scene')
      scene.omitted = command.omitted
      syncSceneStrips(project, ids)
      return
    }
    case 'add-category':
      assertNewId(project.categories, command.category.id, 'category')
      project.categories = [...project.categories, command.category]
      return
    case 'update-category': {
      const category = requireById(project.categories, command.categoryId, 'category')
      Object.assign(category, definedPatch(command.patch))
      return
    }
    case 'remove-category':
      requireById(project.categories, command.categoryId, 'category')
      project.categories = project.categories.filter((category) => category.id !== command.categoryId)
      for (const element of project.elements) {
        element.categoryIds = element.categoryIds.filter((categoryId) => categoryId !== command.categoryId)
      }
      return
    case 'add-element':
      assertNewId(project.elements, command.element.id, 'element')
      assertKnownIds(project.categories, command.element.categoryIds, 'category')
      project.elements = [...project.elements, command.element]
      return
    case 'update-element': {
      const element = requireById(project.elements, command.elementId, 'element')
      if (command.patch.categoryIds) assertKnownIds(project.categories, command.patch.categoryIds, 'category')
      Object.assign(element, definedPatch(command.patch))
      writeOptional(element, 'castId', command.patch.castId)
      writeOptional(element, 'photo', command.patch.photo)
      return
    }
    case 'remove-element':
      requireById(project.elements, command.elementId, 'element')
      project.elements = project.elements.filter((element) => element.id !== command.elementId)
      forgetElement(project, command.elementId)
      return
    case 'renumber-cast':
      assignCastIds(project, ids)
      return
    case 'merge-elements':
      mergeElements(project, command.keepId, command.dropIds)
      return
    case 'tag':
      tagScene(project, command)
      return
    case 'remove-tag': {
      const scene = requireById(project.scenes, command.sceneId, 'scene')
      const index = highlightIndex(scene.highlights, command)
      if (index < 0) throw new ApplyError('No tag matches that text.')
      scene.highlights.splice(index, 1)
      return
    }
    case 'mark-tag-lost': {
      const scene = requireById(project.scenes, command.sceneId, 'scene')
      const index = highlightIndex(scene.highlights, command)
      const highlight = scene.highlights[index]
      if (!highlight) throw new ApplyError('No tag matches that text.')
      highlight.lost = true
      return
    }
    case 'add-schedule':
      assertNewId(project.schedules, command.schedule.id, 'schedule')
      assertStrips(command.schedule.strips, project.scenes)
      project.schedules = [...project.schedules, command.schedule]
      return
    case 'update-schedule': {
      const schedule = requireById(project.schedules, command.scheduleId, 'schedule')
      if (command.patch.name !== undefined) assertText(command.patch.name, 'Schedule name')
      Object.assign(schedule, definedPatch(command.patch))
      writeOptional(schedule, 'startDate', command.patch.startDate)
      return
    }
    case 'set-active-schedule':
      requireById(project.schedules, command.scheduleId, 'schedule')
      project.activeScheduleId = command.scheduleId
      return
    case 'duplicate-schedule':
      project.schedules = [...project.schedules, duplicateSchedule(project, command.scheduleId, command.name, ids)]
      return
    case 'set-strips': {
      const schedule = requireById(project.schedules, command.scheduleId, 'schedule')
      assertStrips(command.strips, project.scenes)
      schedule.strips = command.strips
      return
    }
    case 'add-contact-ref':
      assertRefFree(project.contacts, command.ref)
      project.contacts = [...project.contacts, command.ref]
      return
    case 'update-contact-ref': {
      const index = refIndex(project.contacts, command)
      const current = project.contacts[index]
      if (!current) throw new ApplyError('No contact role matches that department.')
      const nextRef: ContactRef = { ...current }
      if (command.patch.contactId !== undefined) nextRef.contactId = command.patch.contactId
      if (command.patch.departmentId !== undefined) nextRef.departmentId = command.patch.departmentId
      if (command.patch.role !== undefined) nextRef.role = command.patch.role
      writeOptional(nextRef, 'castElementId', command.patch.castElementId)
      const clash = project.contacts.findIndex(
        (ref, refAt) => refAt !== index && refKey(ref) === refKey(nextRef),
      )
      if (clash >= 0) throw new ApplyError('That contact already has this role.')
      project.contacts[index] = nextRef
      return
    }
    case 'remove-contact-ref': {
      const index = refIndex(project.contacts, command)
      if (index < 0) throw new ApplyError('No contact role matches that department.')
      project.contacts = project.contacts.filter((_, refAt) => refAt !== index)
      return
    }
    case 'add-department': {
      assertText(command.department.name, 'Department name')
      assertRoles(command.department.roles)
      const departments = project.departments ?? []
      assertNewId(departments, command.department.id, 'department')
      assertDepartmentNameFree(departments, command.department.name)
      project.departments = [...departments, command.department]
      return
    }
    case 'update-department': {
      const departments = project.departments ?? []
      const department = requireById(departments, command.departmentId, 'department')
      if (command.patch.name !== undefined) {
        assertText(command.patch.name, 'Department name')
        assertDepartmentNameFree(departments, command.patch.name, department.id)
        department.name = command.patch.name
      }
      if (command.patch.roles !== undefined) {
        assertRoles(command.patch.roles)
        department.roles = [...command.patch.roles]
      }
      return
    }
    case 'remove-department': {
      const departments = project.departments ?? []
      requireById(departments, command.departmentId, 'department')
      project.departments = departments.filter((department) => department.id !== command.departmentId)
      project.contacts = project.contacts.filter((ref) => ref.departmentId !== command.departmentId)
      for (const callSheet of project.callSheets) {
        callSheet.notes = callSheet.notes.filter((note) => note.departmentId !== command.departmentId)
      }
      return
    }
    case 'add-location':
      assertNewId(project.locations, command.location.id, 'location')
      project.locations = [...project.locations, command.location]
      return
    case 'update-location': {
      const location = requireById(project.locations, command.locationId, 'location')
      if (command.patch.name !== undefined) assertText(command.patch.name, 'Location name')
      Object.assign(location, definedPatch(command.patch))
      writeOptional(location, 'lat', command.patch.lat)
      writeOptional(location, 'lon', command.patch.lon)
      writeOptional(location, 'contactId', command.patch.contactId)
      writeOptional(location, 'group', command.patch.group)
      writeOptional(location, 'hospital', command.patch.hospital)
      return
    }
    case 'remove-location':
      requireById(project.locations, command.locationId, 'location')
      project.locations = project.locations.filter((location) => location.id !== command.locationId)
      for (const scene of project.scenes) {
        if (scene.locationId === command.locationId) delete scene.locationId
      }
      for (const callSheet of project.callSheets) {
        callSheet.locationIds = callSheet.locationIds.filter((locationId) => locationId !== command.locationId)
      }
      return
    case 'add-call-sheet':
      assertNewId(project.callSheets, command.callSheet.id, 'call sheet')
      project.callSheets = [...project.callSheets, command.callSheet]
      return
    case 'update-call-sheet': {
      const callSheet = requireById(project.callSheets, command.callSheetId, 'call sheet')
      Object.assign(callSheet, definedPatch(command.patch))
      writeOptional(callSheet, 'weather', command.patch.weather)
      return
    }
    case 'remove-call-sheet':
      requireById(project.callSheets, command.callSheetId, 'call sheet')
      project.callSheets = project.callSheets.filter((callSheet) => callSheet.id !== command.callSheetId)
      return
    default: {
      const unreachable: never = command
      throw new ApplyError(`Unknown command ${(unreachable as Command).type}.`)
    }
  }
}

function tagScene(project: Project, command: Extract<Command, { type: 'tag' }>) {
  const scene = requireById(project.scenes, command.sceneId, 'scene')
  requireById(project.elements, command.elementId, 'element')
  if (highlightIndex(scene.highlights, command) >= 0) throw new ApplyError('That tag is already on this scene.')
  scene.highlights.push({
    elementId: command.elementId,
    quote: command.quote,
    occurrence: command.occurrence,
  })
  if (!scene.elementIds.includes(command.elementId)) scene.elementIds.push(command.elementId)
}

function mergeElements(project: Project, keepId: Id, dropIds: Id[]) {
  if (dropIds.includes(keepId)) throw new ApplyError('An element cannot merge into itself.')
  assertUnique(dropIds, 'Merge lists the same element twice.')
  const keeper = requireById(project.elements, keepId, 'element')
  const drops = dropIds.map((id) => requireById(project.elements, id, 'element'))
  const dropSet = new Set(dropIds)
  for (const drop of drops) {
    for (const categoryId of drop.categoryIds) {
      if (!keeper.categoryIds.includes(categoryId)) keeper.categoryIds.push(categoryId)
    }
    if (keeper.castId === undefined && drop.castId !== undefined) keeper.castId = drop.castId
    if (keeper.photo === undefined && drop.photo !== undefined) keeper.photo = drop.photo
  }
  project.elements = project.elements.filter((element) => !dropSet.has(element.id))
  for (const scene of project.scenes) {
    scene.elementIds = uniqueInOrder(scene.elementIds.map((id) => (dropSet.has(id) ? keepId : id)))
    for (const highlight of scene.highlights) {
      if (dropSet.has(highlight.elementId)) highlight.elementId = keepId
    }
    scene.highlights = collapseHighlights(scene.highlights)
  }
  for (const ref of project.contacts) {
    if (ref.castElementId && dropSet.has(ref.castElementId)) ref.castElementId = keepId
  }
  for (const schedule of project.schedules) {
    for (const strip of schedule.strips) {
      if (strip.kind === 'manual') strip.castIds = uniqueInOrder(strip.castIds.map((id) => (dropSet.has(id) ? keepId : id)))
    }
  }
}

function forgetElement(project: Project, elementId: Id) {
  for (const scene of project.scenes) {
    scene.elementIds = scene.elementIds.filter((id) => id !== elementId)
    scene.highlights = scene.highlights.filter((highlight) => highlight.elementId !== elementId)
  }
  for (const ref of project.contacts) {
    if (ref.castElementId === elementId) delete ref.castElementId
  }
  for (const schedule of project.schedules) {
    for (const strip of schedule.strips) {
      if (strip.kind === 'manual') strip.castIds = strip.castIds.filter((id) => id !== elementId)
    }
  }
}

function duplicateSchedule(project: Project, scheduleId: Id, name: string | undefined, ids: () => string): Schedule {
  const source = requireById(project.schedules, scheduleId, 'schedule')
  if (name !== undefined) assertText(name, 'Schedule name')
  const idMap = new Map(source.strips.map((strip) => [strip.id, ids()]))
  const strips = source.strips.map((strip) => remapStrip(strip, idMap))
  const copy: Schedule = {
    id: ids(),
    name: name ?? `${source.name} copy`,
    strips,
  }
  if (source.startDate !== undefined) copy.startDate = source.startDate
  return copy
}

function remapStrip(strip: Strip, idMap: Map<string, string>): Strip {
  const id = idMap.get(strip.id)
  if (!id) throw new ApplyError('Missing strip id.')
  if (strip.kind === 'scene' || strip.kind === 'manual') {
    return { ...strip, id, dayId: remapDay(strip.dayId, idMap) }
  }
  return { ...strip, id }
}

function remapDay(dayId: Id | null, idMap: Map<string, string>): Id | null {
  if (dayId === null) return null
  const mapped = idMap.get(dayId)
  if (!mapped) throw new ApplyError('Strip names a missing day.')
  return mapped
}

function assertStrips(strips: Strip[], scenes: Scene[]) {
  const ids = new Set<string>()
  const dayIds = new Set(strips.filter((strip) => strip.kind === 'day').map((strip) => strip.id))
  const sceneIds = new Set(scenes.map((scene) => scene.id))
  for (const strip of strips) {
    if (ids.has(strip.id)) throw new ApplyError(`Duplicate strip id ${strip.id}.`)
    ids.add(strip.id)
    if ((strip.kind === 'scene' || strip.kind === 'manual') && strip.dayId && !dayIds.has(strip.dayId)) {
      throw new ApplyError(`Strip ${strip.id} names a missing day.`)
    }
    if (strip.kind === 'scene' && !sceneIds.has(strip.sceneId)) {
      throw new ApplyError(`Strip ${strip.id} names a missing scene.`)
    }
  }
}

function assertScene(scene: Scene) {
  if (scene.lineEnd < scene.lineStart) throw new ApplyError('Scene lineEnd is before lineStart.')
  assertUnique(scene.elementIds, 'Two elements share a place on this scene.')
  const tags = new Set<string>()
  for (const highlight of scene.highlights) {
    const key = tagKey(highlight)
    if (tags.has(key)) throw new ApplyError('That tag is already on this scene.')
    tags.add(key)
  }
}

function highlightIndex(
  highlights: Highlight[],
  command: { elementId: Id; quote: string; occurrence: number },
): number {
  return highlights.findIndex(
    (highlight) =>
      highlight.elementId === command.elementId &&
      highlight.quote === command.quote &&
      highlight.occurrence === command.occurrence,
  )
}

function tagKey(highlight: Highlight): string {
  return `${highlight.elementId}\0${highlight.quote}\0${highlight.occurrence}`
}

function collapseHighlights(highlights: Highlight[]): Highlight[] {
  const kept = new Map<string, Highlight>()
  for (const highlight of highlights) {
    const key = tagKey(highlight)
    const existing = kept.get(key)
    if (!existing) {
      kept.set(key, { ...highlight })
      continue
    }
    if (highlight.lost) existing.lost = true
  }
  return [...kept.values()]
}

function requireById<T extends { id: Id }>(items: T[], id: Id, label: string): T {
  const found = items.find((item) => item.id === id)
  if (!found) throw new ApplyError(`No ${label} with id ${id}.`)
  return found
}

function assertNewId(items: { id: Id }[], id: Id, label: string) {
  if (items.some((item) => item.id === id)) throw new ApplyError(`A ${label} with id ${id} already exists.`)
}

function assertKnownIds(items: { id: Id }[], ids: Id[], label: string) {
  const known = new Set(items.map((item) => item.id))
  for (const id of ids) {
    if (!known.has(id)) throw new ApplyError(`No ${label} with id ${id}.`)
  }
}

function assertUnique(values: readonly string[], message: string) {
  if (new Set(values).size !== values.length) throw new ApplyError(message)
}

function assertText(value: string, label: string) {
  if (value.trim().length === 0) throw new ApplyError(`${label} is empty.`)
}

function assertDepartmentNameFree(departments: { id: Id; name: string }[], name: string, exceptId?: Id) {
  const key = name.trim().toLowerCase()
  if (departments.some((department) => department.id !== exceptId && department.name.trim().toLowerCase() === key)) {
    throw new ApplyError('A department with that name already exists.')
  }
}

function assertRoles(roles: string[]) {
  const seen = new Set<string>()
  for (const role of roles) {
    assertText(role, 'Role')
    const key = role.trim().toLowerCase()
    if (seen.has(key)) throw new ApplyError('That role is already on this department.')
    seen.add(key)
  }
}

function blankToNull(value: string | null | undefined): string | null | undefined {
  if (typeof value === 'string' && value.trim().length === 0) return null
  return value
}

function uniqueInOrder(values: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    if (seen.has(value)) continue
    seen.add(value)
    result.push(value)
  }
  return result
}

function definedPatch<T extends object>(patch: T): Partial<T> {
  const next: Partial<T> = {}
  for (const key of Object.keys(patch) as (keyof T)[]) {
    const value = patch[key]
    if (value !== undefined && value !== null) next[key] = value
  }
  return next
}

function writeOptional<T extends object, K extends keyof T>(target: T, key: K, value: T[K] | null | undefined) {
  if (value === undefined) return
  if (value === null) {
    delete target[key]
    return
  }
  target[key] = value
}

function refKey(ref: Pick<ContactRef, 'contactId' | 'departmentId' | 'role'>): string {
  return `${ref.contactId}\0${ref.departmentId}\0${ref.role}`
}

function refIndex(refs: ContactRef[], key: Pick<ContactRef, 'contactId' | 'departmentId' | 'role'>): number {
  const wanted = refKey(key)
  return refs.findIndex((ref) => refKey(ref) === wanted)
}

function assertRefFree(refs: ContactRef[], ref: ContactRef) {
  if (refIndex(refs, ref) >= 0) throw new ApplyError('That contact already has this role.')
}

import { assignCastIds } from './cast'
import { newId } from './ids'
import { createDefaultPipeline } from './pipeline'
import { commandSchema } from './schema'
import { syncSceneStrips } from './strips'
import {
  isAnimationPreset,
  normalizeWorkspace,
  resolveHiddenModulesFromWorkspace,
  workspaceFromHiddenModules,
} from './workspace'
import type {
  AnimationPipeline,
  AssetPipelineEntry,
  AtomicCommand,
  BudgetLine,
  CalendarEvent,
  CallSheet,
  CastingAuditionTape,
  CastingCandidate,
  CastingConsideration,
  CastingRoleBrief,
  Category,
  Command,
  ContactRef,
  ContinuityEntry,
  DailyProductionReport,
  Department,
  DoodConfig,
  DoodOverride,
  Element,
  Episode,
  FieldIdea,
  FloorPlan,
  GearItem,
  GeoBoard,
  Highlight,
  Id,
  Location,
  MoodBoard,
  NonShootDay,
  PipelineShot,
  PrepTask,
  PrevisSequence,
  ProductionBlock,
  Project,
  Scene,
  Schedule,
  ShotList,
  Snapshot,
  Storyboard,
  Strip,
  TakeLog,
} from './types'

export class ApplyError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ApplyError'
  }
}

/**
 * Copy-on-write wrapper around a shallow copy of `Project`.
 * Untouched arrays and sub-objects keep their references from the previous document.
 */
class Draft {
  readonly project: Project
  private scenesCloned = false
  private editedScenes = new Set<number>()
  private categoriesCloned = false
  private editedCategories = new Set<number>()
  private elementsCloned = false
  private editedElements = new Set<number>()
  private schedulesCloned = false
  private editedSchedules = new Set<number>()
  private contactsCloned = false
  private departmentsCloned = false
  private editedDepartments = new Set<number>()
  private locationsCloned = false
  private editedLocations = new Set<number>()
  private callSheetsCloned = false
  private editedCallSheets = new Set<number>()
  private shotListsCloned = false
  private editedShotLists = new Set<number>()
  private storyboardsCloned = false
  private editedStoryboards = new Set<number>()
  private moodBoardsCloned = false
  private editedMoodBoards = new Set<number>()
  private floorPlansCloned = false
  private editedFloorPlans = new Set<number>()
  private continuityCloned = false
  private editedContinuity = new Set<number>()
  private calendarEventsCloned = false
  private editedCalendarEvents = new Set<number>()
  private prepTasksCloned = false
  private editedPrepTasks = new Set<number>()
  private budgetCloned = false
  private editedBudget = new Set<number>()
  private productionReportsCloned = false
  private editedProductionReports = new Set<number>()
  private takeLogsCloned = false
  private editedTakeLogs = new Set<number>()
  private gearItemsCloned = false
  private editedGearItems = new Set<number>()
  private ideasCloned = false
  private editedIdeas = new Set<number>()
  private previsSequencesCloned = false
  private editedPrevisSequences = new Set<number>()
  private castingRolesCloned = false
  private castingCandidatesCloned = false
  private editedCastingCandidates = new Set<number>()
  private castingConsiderationsCloned = false
  private editedCastingConsiderations = new Set<number>()
  private mediaCloned = false

  constructor(source: Project) {
    this.project = { ...source }
  }

  replaceScenes(scenes: Scene[]) {
    this.project.scenes = scenes
    this.scenesCloned = true
    this.editedScenes.clear()
  }

  editScene(id: Id): Scene {
    const index = requireIndex(this.project.scenes, id, 'scene')
    return this.editSceneAt(index)
  }

  editSceneAt(index: number): Scene {
    if (!this.scenesCloned) {
      this.project.scenes = this.project.scenes.slice()
      this.scenesCloned = true
    }
    const existing = this.project.scenes[index]!
    if (!this.editedScenes.has(index)) {
      const cloned: Scene = {
        ...existing,
        elementIds: existing.elementIds.slice(),
        highlights: existing.highlights.map((highlight) => ({ ...highlight })),
        ...(existing.storyTagIds ? { storyTagIds: existing.storyTagIds.slice() } : {}),
      }
      this.project.scenes[index] = cloned
      this.editedScenes.add(index)
      return cloned
    }
    return existing
  }

  replaceCategories(categories: Category[]) {
    this.project.categories = categories
    this.categoriesCloned = true
    this.editedCategories.clear()
  }

  editCategory(id: Id): Category {
    const index = requireIndex(this.project.categories, id, 'category')
    if (!this.categoriesCloned) {
      this.project.categories = this.project.categories.slice()
      this.categoriesCloned = true
    }
    const existing = this.project.categories[index]!
    if (!this.editedCategories.has(index)) {
      const cloned: Category = { ...existing }
      this.project.categories[index] = cloned
      this.editedCategories.add(index)
      return cloned
    }
    return existing
  }

  replaceElements(elements: Element[]) {
    this.project.elements = elements
    this.elementsCloned = true
    this.editedElements.clear()
  }

  editElement(id: Id): Element {
    const index = requireIndex(this.project.elements, id, 'element')
    return this.editElementAt(index)
  }

  editElementAt(index: number): Element {
    if (!this.elementsCloned) {
      this.project.elements = this.project.elements.slice()
      this.elementsCloned = true
    }
    const existing = this.project.elements[index]!
    if (!this.editedElements.has(index)) {
      const cloned: Element = {
        ...existing,
        categoryIds: existing.categoryIds.slice(),
        ...(existing.blackoutDates ? { blackoutDates: existing.blackoutDates.slice() } : {}),
      }
      this.project.elements[index] = cloned
      this.editedElements.add(index)
      return cloned
    }
    return existing
  }

  cloneAllElements() {
    this.project.elements = this.project.elements.map((element, index) => {
      if (this.elementsCloned && this.editedElements.has(index)) return element
      return {
        ...element,
        categoryIds: element.categoryIds.slice(),
        ...(element.blackoutDates ? { blackoutDates: element.blackoutDates.slice() } : {}),
      }
    })
    this.elementsCloned = true
    this.editedElements = new Set(this.project.elements.map((_, index) => index))
  }

  replaceSchedules(schedules: Schedule[]) {
    this.project.schedules = schedules
    this.schedulesCloned = true
    this.editedSchedules.clear()
  }

  editSchedule(id: Id): Schedule {
    const index = requireIndex(this.project.schedules, id, 'schedule')
    return this.editScheduleAt(index)
  }

  editScheduleAt(index: number): Schedule {
    if (!this.schedulesCloned) {
      this.project.schedules = this.project.schedules.slice()
      this.schedulesCloned = true
    }
    const existing = this.project.schedules[index]!
    if (!this.editedSchedules.has(index)) {
      const cloned: Schedule = {
        ...existing,
        strips: existing.strips.slice(),
        ...(existing.nonShootDays ? { nonShootDays: existing.nonShootDays.map((day) => ({ ...day })) } : {}),
        ...(existing.geoBoard ? { geoBoard: cloneGeoBoard(existing.geoBoard) } : {}),
        ...(existing.dood ? { dood: cloneDoodConfig(existing.dood) } : {}),
      }
      this.project.schedules[index] = cloned
      this.editedSchedules.add(index)
      return cloned
    }
    return existing
  }

  cloneAllSchedules() {
    this.project.schedules = this.project.schedules.map((schedule, index) => {
      if (this.schedulesCloned && this.editedSchedules.has(index)) return schedule
      return {
        ...schedule,
        strips: schedule.strips.slice(),
        ...(schedule.nonShootDays ? { nonShootDays: schedule.nonShootDays.map((day) => ({ ...day })) } : {}),
        ...(schedule.geoBoard ? { geoBoard: cloneGeoBoard(schedule.geoBoard) } : {}),
        ...(schedule.dood ? { dood: cloneDoodConfig(schedule.dood) } : {}),
      }
    })
    this.schedulesCloned = true
    this.editedSchedules = new Set(this.project.schedules.map((_, index) => index))
  }

  cloneContacts(): ContactRef[] {
    if (!this.contactsCloned) {
      this.project.contacts = this.project.contacts.map((ref) => ({ ...ref }))
      this.contactsCloned = true
    }
    return this.project.contacts
  }

  replaceContacts(contacts: ContactRef[]) {
    this.project.contacts = contacts
    this.contactsCloned = true
  }

  replaceDepartments(departments: Department[]) {
    this.project.departments = departments
    this.departmentsCloned = true
    this.editedDepartments.clear()
  }

  editDepartment(id: Id): Department {
    const departments = this.project.departments ?? []
    const index = requireIndex(departments, id, 'department')
    if (!this.departmentsCloned) {
      this.project.departments = departments.slice()
      this.departmentsCloned = true
    }
    const list = this.project.departments!
    const existing = list[index]!
    if (!this.editedDepartments.has(index)) {
      const cloned: Department = { ...existing, roles: existing.roles.slice() }
      list[index] = cloned
      this.editedDepartments.add(index)
      return cloned
    }
    return existing
  }

  replaceLocations(locations: Location[]) {
    this.project.locations = locations
    this.locationsCloned = true
    this.editedLocations.clear()
  }

  editLocation(id: Id): Location {
    const index = requireIndex(this.project.locations, id, 'location')
    if (!this.locationsCloned) {
      this.project.locations = this.project.locations.slice()
      this.locationsCloned = true
    }
    const existing = this.project.locations[index]!
    if (!this.editedLocations.has(index)) {
      const cloned: Location = {
        ...existing,
        ...(existing.hospital ? { hospital: { ...existing.hospital } } : {}),
        ...(existing.blackoutDates ? { blackoutDates: existing.blackoutDates.slice() } : {}),
      }
      this.project.locations[index] = cloned
      this.editedLocations.add(index)
      return cloned
    }
    return existing
  }

  replaceCallSheets(callSheets: CallSheet[]) {
    this.project.callSheets = callSheets
    this.callSheetsCloned = true
    this.editedCallSheets.clear()
  }

  replaceSnapshots(snapshots: Snapshot[]) {
    this.project.snapshots = snapshots
  }

  replaceShotLists(shotLists: ShotList[]) {
    this.project.shotLists = shotLists
    this.shotListsCloned = true
    this.editedShotLists.clear()
  }

  editShotList(id: Id): ShotList {
    const index = requireIndex(this.project.shotLists, id, 'shot list')
    if (!this.shotListsCloned) {
      this.project.shotLists = this.project.shotLists.slice()
      this.shotListsCloned = true
    }
    const existing = this.project.shotLists[index]!
    if (!this.editedShotLists.has(index)) {
      const cloned: ShotList = { ...existing, shots: existing.shots.map((shot) => ({ ...shot })) }
      this.project.shotLists[index] = cloned
      this.editedShotLists.add(index)
      return cloned
    }
    return existing
  }

  replaceStoryboards(storyboards: Storyboard[]) {
    this.project.storyboards = storyboards
    this.storyboardsCloned = true
    this.editedStoryboards.clear()
  }

  editStoryboard(id: Id): Storyboard {
    const index = requireIndex(this.project.storyboards, id, 'storyboard')
    if (!this.storyboardsCloned) {
      this.project.storyboards = this.project.storyboards.slice()
      this.storyboardsCloned = true
    }
    const existing = this.project.storyboards[index]!
    if (!this.editedStoryboards.has(index)) {
      const cloned: Storyboard = {
        ...existing,
        frames: existing.frames.map((frame) => ({ ...frame })),
        ...(existing.audioTracks ? { audioTracks: existing.audioTracks.map((track) => ({ ...track })) } : {}),
      }
      this.project.storyboards[index] = cloned
      this.editedStoryboards.add(index)
      return cloned
    }
    return existing
  }

  replaceMoodBoards(moodBoards: MoodBoard[]) {
    this.project.moodBoards = moodBoards
    this.moodBoardsCloned = true
    this.editedMoodBoards.clear()
  }

  editMoodBoard(id: Id): MoodBoard {
    const boards = this.project.moodBoards ?? []
    const index = requireIndex(boards, id, 'mood board')
    return this.editMoodBoardAt(index)
  }

  editMoodBoardAt(index: number): MoodBoard {
    const boards = this.project.moodBoards ?? []
    if (!this.moodBoardsCloned) {
      this.project.moodBoards = boards.slice()
      this.moodBoardsCloned = true
    }
    const list = this.project.moodBoards!
    const existing = list[index]!
    if (!this.editedMoodBoards.has(index)) {
      const cloned: MoodBoard = {
        ...existing,
        items: existing.items.map((item) => ({
          ...item,
          ...(item.palette ? { palette: item.palette.map((swatch) => ({ ...swatch })) } : {}),
        })),
      }
      list[index] = cloned
      this.editedMoodBoards.add(index)
      return cloned
    }
    return existing
  }

  replaceFloorPlans(floorPlans: FloorPlan[]) {
    this.project.floorPlans = floorPlans
    this.floorPlansCloned = true
    this.editedFloorPlans.clear()
  }

  editFloorPlan(id: Id): FloorPlan {
    const plans = this.project.floorPlans ?? []
    const index = requireIndex(plans, id, 'floor plan')
    if (!this.floorPlansCloned) {
      this.project.floorPlans = plans.slice()
      this.floorPlansCloned = true
    }
    const list = this.project.floorPlans!
    const existing = list[index]!
    if (!this.editedFloorPlans.has(index)) {
      const cloned: FloorPlan = {
        ...existing,
        items: existing.items.map((item) => ({
          ...item,
          ...(item.path ? { path: item.path.map((wp) => ({ ...wp })) } : {}),
        })),
        ...(existing.axisActorIds ? { axisActorIds: [existing.axisActorIds[0], existing.axisActorIds[1]] } : {}),
        ...(existing.layers ? { layers: { ...existing.layers } } : {}),
        ...(existing.snapshots
          ? {
              snapshots: existing.snapshots.map((snap) => ({
                ...snap,
                items: snap.items.map((item) => ({ ...item })),
              })),
            }
          : {}),
      }
      list[index] = cloned
      this.editedFloorPlans.add(index)
      return cloned
    }
    return existing
  }

  replaceContinuity(entries: ContinuityEntry[]) {
    this.project.continuity = entries
    this.continuityCloned = true
    this.editedContinuity.clear()
  }

  editContinuity(id: Id): ContinuityEntry {
    const entries = this.project.continuity ?? []
    const index = requireIndex(entries, id, 'continuity entry')
    if (!this.continuityCloned) {
      this.project.continuity = entries.slice()
      this.continuityCloned = true
    }
    const list = this.project.continuity!
    const existing = list[index]!
    if (!this.editedContinuity.has(index)) {
      const cloned: ContinuityEntry = {
        ...existing,
        photos: existing.photos.slice(),
      }
      list[index] = cloned
      this.editedContinuity.add(index)
      return cloned
    }
    return existing
  }

  replaceCalendarEvents(events: CalendarEvent[]) {
    this.project.calendarEvents = events
    this.calendarEventsCloned = true
    this.editedCalendarEvents.clear()
  }

  editCalendarEvent(id: Id): CalendarEvent {
    const events = this.project.calendarEvents ?? []
    const index = requireIndex(events, id, 'calendar event')
    return this.editCalendarEventAt(index)
  }

  editCalendarEventAt(index: number): CalendarEvent {
    const events = this.project.calendarEvents ?? []
    if (!this.calendarEventsCloned) {
      this.project.calendarEvents = events.slice()
      this.calendarEventsCloned = true
    }
    const list = this.project.calendarEvents!
    const existing = list[index]!
    if (!this.editedCalendarEvents.has(index)) {
      const cloned: CalendarEvent = { ...existing }
      list[index] = cloned
      this.editedCalendarEvents.add(index)
      return cloned
    }
    return existing
  }

  replacePrepTasks(tasks: PrepTask[]) {
    this.project.prepTasks = tasks
    this.prepTasksCloned = true
    this.editedPrepTasks.clear()
  }

  editPrepTask(id: Id): PrepTask {
    const tasks = this.project.prepTasks ?? []
    const index = requireIndex(tasks, id, 'prep task')
    if (!this.prepTasksCloned) {
      this.project.prepTasks = tasks.slice()
      this.prepTasksCloned = true
    }
    const list = this.project.prepTasks!
    const existing = list[index]!
    if (!this.editedPrepTasks.has(index)) {
      const cloned: PrepTask = { ...existing }
      list[index] = cloned
      this.editedPrepTasks.add(index)
      return cloned
    }
    return existing
  }

  replaceBudget(lines: BudgetLine[]) {
    this.project.budget = lines
    this.budgetCloned = true
    this.editedBudget.clear()
  }

  replaceProductionReports(reports: DailyProductionReport[]) {
    this.project.productionReports = reports
    this.productionReportsCloned = true
    this.editedProductionReports.clear()
  }

  editProductionReport(id: Id): DailyProductionReport {
    const reports = this.project.productionReports ?? []
    const index = requireIndex(reports, id, 'production report')
    if (!this.productionReportsCloned) {
      this.project.productionReports = reports.slice()
      this.productionReportsCloned = true
    }
    const list = this.project.productionReports!
    const existing = list[index]!
    if (!this.editedProductionReports.has(index)) {
      const cloned: DailyProductionReport = {
        ...existing,
        completedSceneIds: existing.completedSceneIds.slice(),
        completedShotIds: existing.completedShotIds.slice(),
      }
      list[index] = cloned
      this.editedProductionReports.add(index)
      return cloned
    }
    return existing
  }

  replaceTakeLogs(takes: TakeLog[]) {
    this.project.takeLogs = takes
    this.takeLogsCloned = true
    this.editedTakeLogs.clear()
  }

  editTakeLog(id: Id): TakeLog {
    const takes = this.project.takeLogs ?? []
    const index = requireIndex(takes, id, 'take log')
    if (!this.takeLogsCloned) {
      this.project.takeLogs = takes.slice()
      this.takeLogsCloned = true
    }
    const list = this.project.takeLogs!
    const existing = list[index]!
    if (!this.editedTakeLogs.has(index)) {
      const cloned: TakeLog = { ...existing }
      list[index] = cloned
      this.editedTakeLogs.add(index)
      return cloned
    }
    return existing
  }

  replaceGearItems(items: GearItem[]) {
    this.project.gearItems = items
    this.gearItemsCloned = true
    this.editedGearItems.clear()
  }

  editGearItem(id: Id): GearItem {
    const items = this.project.gearItems ?? []
    const index = requireIndex(items, id, 'gear item')
    if (!this.gearItemsCloned) {
      this.project.gearItems = items.slice()
      this.gearItemsCloned = true
    }
    const list = this.project.gearItems!
    const existing = list[index]!
    if (!this.editedGearItems.has(index)) {
      const cloned: GearItem = {
        ...existing,
        dayIds: existing.dayIds.slice(),
      }
      list[index] = cloned
      this.editedGearItems.add(index)
      return cloned
    }
    return existing
  }

  replaceIdeas(ideas: FieldIdea[]) {
    this.project.ideas = ideas
    this.ideasCloned = true
    this.editedIdeas.clear()
  }

  replacePrevisSequences(sequences: PrevisSequence[]) {
    this.project.previsSequences = sequences
    this.previsSequencesCloned = true
    this.editedPrevisSequences.clear()
  }

  editPrevisSequence(id: Id): PrevisSequence {
    const sequences = this.project.previsSequences ?? []
    const index = requireIndex(sequences, id, 'previs sequence')
    if (!this.previsSequencesCloned) {
      this.project.previsSequences = sequences.slice()
      this.previsSequencesCloned = true
    }
    const list = this.project.previsSequences!
    const existing = list[index]!
    if (!this.editedPrevisSequences.has(index)) {
      const cloned: PrevisSequence = {
        ...existing,
        tracks: existing.tracks.map((track) => ({ ...track })),
        clips: existing.clips.map((clip) => ({
          ...clip,
          ...(clip.transitionIn ? { transitionIn: { ...clip.transitionIn } } : {}),
          ...(clip.transitionOut ? { transitionOut: { ...clip.transitionOut } } : {}),
          ...(clip.versions ? { versions: clip.versions.map((ver) => ({ ...ver })) } : {}),
        })),
        markers: existing.markers.map((marker) => ({ ...marker })),
      }
      list[index] = cloned
      this.editedPrevisSequences.add(index)
      return cloned
    }
    return existing
  }

  replaceCastingRoles(roles: CastingRoleBrief[]) {
    this.project.castingRoles = roles
    this.castingRolesCloned = true
  }

  cloneCastingRoles(): CastingRoleBrief[] {
    if (!this.castingRolesCloned) {
      this.project.castingRoles = (this.project.castingRoles ?? []).map((role) => ({
        ...role,
        ...(role.auditionSceneIds ? { auditionSceneIds: role.auditionSceneIds.slice() } : {}),
      }))
      this.castingRolesCloned = true
    }
    return this.project.castingRoles!
  }

  replaceCastingCandidates(candidates: CastingCandidate[]) {
    this.project.castingCandidates = candidates
    this.castingCandidatesCloned = true
    this.editedCastingCandidates.clear()
  }

  editCastingCandidate(id: Id): CastingCandidate {
    const list = this.project.castingCandidates ?? []
    const index = requireIndex(list, id, 'casting candidate')
    if (!this.castingCandidatesCloned) {
      this.project.castingCandidates = list.slice()
      this.castingCandidatesCloned = true
    }
    const candidates = this.project.castingCandidates!
    const existing = candidates[index]!
    if (!this.editedCastingCandidates.has(index)) {
      const cloned: CastingCandidate = {
        ...existing,
        ...(existing.gallery ? { gallery: existing.gallery.slice() } : {}),
        ...(existing.blackoutDates ? { blackoutDates: existing.blackoutDates.slice() } : {}),
        ...(existing.tags ? { tags: existing.tags.slice() } : {}),
      }
      candidates[index] = cloned
      this.editedCastingCandidates.add(index)
      return cloned
    }
    return existing
  }

  replaceCastingConsiderations(items: CastingConsideration[]) {
    this.project.castingConsiderations = items
    this.castingConsiderationsCloned = true
    this.editedCastingConsiderations.clear()
  }

  editCastingConsiderationAt(index: number): CastingConsideration {
    const list = this.project.castingConsiderations ?? []
    if (!this.castingConsiderationsCloned) {
      this.project.castingConsiderations = list.slice()
      this.castingConsiderationsCloned = true
    }
    const items = this.project.castingConsiderations!
    const existing = items[index]!
    if (!this.editedCastingConsiderations.has(index)) {
      const cloned: CastingConsideration = {
        ...existing,
        auditionTapes: cloneAuditionTapes(existing.auditionTapes),
        ...(existing.chemistryWithIds ? { chemistryWithIds: existing.chemistryWithIds.slice() } : {}),
      }
      items[index] = cloned
      this.editedCastingConsiderations.add(index)
      return cloned
    }
    return existing
  }

  editCastingConsideration(id: Id): CastingConsideration {
    const list = this.project.castingConsiderations ?? []
    const index = requireIndex(list, id, 'casting consideration')
    return this.editCastingConsiderationAt(index)
  }

  editIdea(id: Id): FieldIdea {
    const ideas = this.project.ideas ?? []
    const index = requireIndex(ideas, id, 'idea')
    if (!this.ideasCloned) {
      this.project.ideas = ideas.slice()
      this.ideasCloned = true
    }
    const list = this.project.ideas!
    const existing = list[index]!
    if (!this.editedIdeas.has(index)) {
      const cloned: FieldIdea = {
        ...existing,
        tags: existing.tags.slice(),
      }
      list[index] = cloned
      this.editedIdeas.add(index)
      return cloned
    }
    return existing
  }

  editBudgetLine(id: Id): BudgetLine {
    const lines = this.project.budget ?? []
    const index = requireIndex(lines, id, 'budget line')
    return this.editBudgetLineAt(index)
  }

  editBudgetLineAt(index: number): BudgetLine {
    const lines = this.project.budget ?? []
    if (!this.budgetCloned) {
      this.project.budget = lines.slice()
      this.budgetCloned = true
    }
    const list = this.project.budget!
    const existing = list[index]!
    if (!this.editedBudget.has(index)) {
      const cloned: BudgetLine = { ...existing }
      list[index] = cloned
      this.editedBudget.add(index)
      return cloned
    }
    return existing
  }

  editMedia() {
    if (!this.mediaCloned) {
      this.project.media = { ...this.project.media }
      this.mediaCloned = true
    }
    return this.project.media
  }

  editCallSheet(id: Id): CallSheet {
    const index = requireIndex(this.project.callSheets, id, 'call sheet')
    return this.editCallSheetAt(index)
  }

  editCallSheetAt(index: number): CallSheet {
    if (!this.callSheetsCloned) {
      this.project.callSheets = this.project.callSheets.slice()
      this.callSheetsCloned = true
    }
    const existing = this.project.callSheets[index]!
    if (!this.editedCallSheets.has(index)) {
      const cloned: CallSheet = {
        ...existing,
        calls: existing.calls.map((call) => ({ ...call })),
        locationIds: existing.locationIds.slice(),
        notes: existing.notes.map((note) => ({ ...note })),
        links: existing.links.map((link) => ({ ...link })),
        ...(existing.weather ? { weather: { ...existing.weather } } : {}),
      }
      this.project.callSheets[index] = cloned
      this.editedCallSheets.add(index)
      return cloned
    }
    return existing
  }
}

export function apply(project: Project, command: Command, ids: () => string = newId): Project {
  const parsed = commandSchema.parse(command) as Command
  const draft = new Draft(project)
  if (parsed.type === 'batch') {
    for (const step of parsed.commands) applyAtomic(draft, step, ids)
  } else {
    applyAtomic(draft, parsed, ids)
  }
  return draft.project
}

function applyAtomic(draft: Draft, command: AtomicCommand, ids: () => string): void {
  const project = draft.project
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
      if (project.workspace) {
        project.workspace = workspaceFromHiddenModules(project, command.hiddenModules)
      }
      return
    case 'set-workspace': {
      if (command.workspace.show) assertUnique(command.workspace.show, 'That module is already shown.')
      if (command.workspace.hide) assertUnique(command.workspace.hide, 'That module is already hidden.')
      const normalized = normalizeWorkspace(command.workspace)
      project.workspace = normalized
      project.hiddenModules = resolveHiddenModulesFromWorkspace(normalized)
      if (normalized.format === 'episodic' && (project.episodes?.length ?? 0) === 0) {
        const epId = ids()
        const initial: Episode = {
          id: epId,
          code: '101',
          title: 'Pilot',
          seasonNumber: 1,
          episodeNumber: 1,
          status: 'draft',
          script: project.script,
          notes: '',
        }
        project.episodes = [initial]
        project.activeEpisodeId = epId
        if (!project.blocks) project.blocks = []
        if (project.scenes.some((scene) => !scene.episodeId)) {
          draft.replaceScenes(
            project.scenes.map((scene) => (scene.episodeId ? scene : { ...scene, episodeId: epId })),
          )
        }
      }
      if (isAnimationPreset(normalized.preset) && !project.pipeline) {
        project.pipeline = createDefaultPipeline(normalized.preset === 'stop-motion' ? 'stop-motion' : '3d')
      }
      return
    }
    case 'set-settings':
      project.settings = { ...project.settings, ...command.settings }
      return
    case 'set-script': {
      project.script = command.script
      const activeEpId = activeEpisodeIdForMutation(project)
      if (activeEpId && project.episodes) {
        project.episodes = project.episodes.map((episode) =>
          episode.id === activeEpId ? { ...episode, script: command.script } : episode,
        )
      }
      if (command.scenes) {
        assertUnique(
          command.scenes.map((scene) => scene.id),
          'Two scenes share an id.',
        )
        for (const scene of command.scenes) assertScene(scene)
        if (activeEpId) {
          const tagged = command.scenes.map((scene) =>
            scene.episodeId ? scene : { ...scene, episodeId: activeEpId },
          )
          const others = project.scenes.filter(
            (scene) => scene.episodeId !== undefined && scene.episodeId !== activeEpId,
          )
          const merged = [...others, ...tagged]
          assertUnique(
            merged.map((scene) => scene.id),
            'Two scenes share an id.',
          )
          draft.replaceScenes(merged)
        } else {
          draft.replaceScenes(command.scenes)
        }
        draft.cloneAllSchedules()
        syncSceneStrips(project, ids)
      }
      return
    }
    case 'set-script-locked': {
      if (!project.script) throw new ApplyError('There is no script to lock.')
      const nextScript = { ...project.script, locked: command.locked }
      project.script = nextScript
      const activeEpId = activeEpisodeIdForMutation(project)
      if (activeEpId && project.episodes) {
        project.episodes = project.episodes.map((episode) =>
          episode.id === activeEpId ? { ...episode, script: nextScript } : episode,
        )
      }
      return
    }
    case 'set-script-revision': {
      if (!project.script) throw new ApplyError('There is no script to update revision settings.')
      const baseId = blankToNull(command.revisionBaseSnapshotId)
      if (typeof baseId === 'string') requireById(project.snapshots, baseId, 'snapshot')
      const nextScript = { ...project.script }
      writeOptional(nextScript, 'revisionColor', command.revisionColor)
      writeOptional(nextScript, 'revisionRound', command.revisionRound)
      writeOptional(nextScript, 'revisionDate', blankToNull(command.revisionDate))
      writeOptional(nextScript, 'revisionBaseSnapshotId', baseId)
      project.script = nextScript
      const activeEpId = activeEpisodeIdForMutation(project)
      if (activeEpId && project.episodes) {
        project.episodes = project.episodes.map((episode) =>
          episode.id === activeEpId ? { ...episode, script: nextScript } : episode,
        )
      }
      return
    }
    case 'add-scene': {
      assertNewId(project.scenes, command.scene.id, 'scene')
      assertScene(command.scene)
      const activeEpId = activeEpisodeIdForMutation(project)
      const sceneToAdd =
        !command.scene.episodeId && activeEpId
          ? { ...command.scene, episodeId: activeEpId }
          : command.scene
      if (sceneToAdd.episodeId && project.episodes) {
        requireById(project.episodes, sceneToAdd.episodeId, 'episode')
      }
      if (!command.afterSceneId) {
        draft.replaceScenes([...project.scenes, sceneToAdd])
      } else {
        const index = project.scenes.findIndex((scene) => scene.id === command.afterSceneId)
        if (index < 0) throw new ApplyError('There is no scene to insert after.')
        const scenes = project.scenes.slice()
        scenes.splice(index + 1, 0, sceneToAdd)
        draft.replaceScenes(scenes)
      }
      draft.cloneAllSchedules()
      syncSceneStrips(project, ids)
      return
    }
    case 'update-scene': {
      const scene = draft.editScene(command.sceneId)
      if (command.patch.locationId) requireById(project.locations, command.patch.locationId, 'location')
      if (command.patch.episodeId && project.episodes) {
        requireById(project.episodes, command.patch.episodeId, 'episode')
      }
      Object.assign(scene, definedPatch(command.patch))
      writeOptional(scene, 'episodeId', blankToNull(command.patch.episodeId))
      writeOptional(scene, 'locationId', command.patch.locationId)
      writeOptional(scene, 'storyDay', command.patch.storyDay)
      writeOptional(scene, 'estPrepMin', command.patch.estPrepMin)
      writeOptional(scene, 'estShootMin', command.patch.estShootMin)
      if (command.patch.storyTagIds !== undefined) {
        const cleaned = uniqueInOrder(command.patch.storyTagIds)
        if (cleaned.length > 0) scene.storyTagIds = cleaned
        else delete scene.storyTagIds
      }
      assertScene(scene)
      return
    }
    case 'omit-scene': {
      const scene = draft.editScene(command.sceneId)
      scene.omitted = command.omitted
      draft.cloneAllSchedules()
      syncSceneStrips(project, ids)
      return
    }
    case 'add-category':
      assertNewId(project.categories, command.category.id, 'category')
      draft.replaceCategories([...project.categories, command.category])
      return
    case 'update-category': {
      const category = draft.editCategory(command.categoryId)
      Object.assign(category, definedPatch(command.patch))
      return
    }
    case 'remove-category':
      requireById(project.categories, command.categoryId, 'category')
      draft.replaceCategories(project.categories.filter((category) => category.id !== command.categoryId))
      for (let index = 0; index < project.elements.length; index += 1) {
        const element = project.elements[index]!
        if (!element.categoryIds.includes(command.categoryId)) continue
        const editable = draft.editElementAt(index)
        editable.categoryIds = editable.categoryIds.filter((categoryId) => categoryId !== command.categoryId)
      }
      return
    case 'add-element':
      assertNewId(project.elements, command.element.id, 'element')
      assertKnownIds(project.categories, command.element.categoryIds, 'category')
      draft.replaceElements([...project.elements, command.element])
      return
    case 'update-element': {
      const element = draft.editElement(command.elementId)
      if (command.patch.categoryIds) assertKnownIds(project.categories, command.patch.categoryIds, 'category')
      Object.assign(element, definedPatch(command.patch))
      writeOptional(element, 'castId', command.patch.castId)
      writeOptional(element, 'castTier', command.patch.castTier)
      writeOptional(element, 'episodeGuarantee', command.patch.episodeGuarantee)
      writeOptional(element, 'photo', command.patch.photo)
      writeOptional(element, 'prepStatus', command.patch.prepStatus)
      writeOptional(element, 'vendor', blankToNull(command.patch.vendor))
      writeOptional(element, 'vendorContactId', blankToNull(command.patch.vendorContactId))
      writeOptional(element, 'blackoutDates', normalizeDates(command.patch.blackoutDates))
      return
    }
    case 'remove-element':
      requireById(project.elements, command.elementId, 'element')
      draft.replaceElements(project.elements.filter((element) => element.id !== command.elementId))
      forgetElement(draft, command.elementId)
      return
    case 'renumber-cast':
      draft.cloneAllElements()
      assignCastIds(project, ids)
      return
    case 'merge-elements':
      mergeElements(draft, command.keepId, command.dropIds)
      return
    case 'tag':
      tagScene(draft, command)
      return
    case 'remove-tag': {
      const scene = draft.editScene(command.sceneId)
      const index = highlightIndex(scene.highlights, command)
      if (index < 0) throw new ApplyError('No tag matches that text.')
      scene.highlights.splice(index, 1)
      return
    }
    case 'mark-tag-lost': {
      const scene = draft.editScene(command.sceneId)
      const index = highlightIndex(scene.highlights, command)
      const highlight = scene.highlights[index]
      if (!highlight) throw new ApplyError('No tag matches that text.')
      highlight.lost = true
      return
    }
    case 'add-schedule':
      assertNewId(project.schedules, command.schedule.id, 'schedule')
      assertStrips(command.schedule.strips, project.scenes)
      draft.replaceSchedules([...project.schedules, command.schedule])
      return
    case 'update-schedule': {
      const schedule = draft.editSchedule(command.scheduleId)
      if (command.patch.name !== undefined) assertText(command.patch.name, 'Schedule name')
      Object.assign(schedule, definedPatch(command.patch))
      writeOptional(schedule, 'startDate', blankToNull(command.patch.startDate))
      writeOptional(schedule, 'unit', blankToNull(command.patch.unit))
      writeOptional(schedule, 'nonShootDays', normalizeNonShootDays(command.patch.nonShootDays))
      writeOptional(
        schedule,
        'geoBoard',
        command.patch.geoBoard === null
          ? null
          : command.patch.geoBoard
            ? cloneGeoBoard(command.patch.geoBoard)
            : undefined,
      )
      writeOptional(schedule, 'dood', normalizeDoodConfig(command.patch.dood))
      return
    }
    case 'set-active-schedule':
      requireById(project.schedules, command.scheduleId, 'schedule')
      project.activeScheduleId = command.scheduleId
      return
    case 'duplicate-schedule': {
      const copied = duplicateSchedule(project, command.scheduleId, command.name, ids)
      assertNewId(project.schedules, copied.id, 'schedule')
      draft.replaceSchedules([...project.schedules, copied])
      return
    }
    case 'set-strips': {
      const schedule = draft.editSchedule(command.scheduleId)
      assertStrips(command.strips, project.scenes)
      schedule.strips = command.strips
      return
    }
    case 'add-contact-ref':
      assertRefFree(project.contacts, command.ref)
      draft.replaceContacts([...project.contacts, command.ref])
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
      const contacts = draft.cloneContacts()
      contacts[index] = nextRef
      return
    }
    case 'remove-contact-ref': {
      const index = refIndex(project.contacts, command)
      if (index < 0) throw new ApplyError('No contact role matches that department.')
      draft.replaceContacts(project.contacts.filter((_, refAt) => refAt !== index))
      return
    }
    case 'add-department': {
      assertText(command.department.name, 'Department name')
      assertRoles(command.department.roles)
      const departments = project.departments ?? []
      assertNewId(departments, command.department.id, 'department')
      assertDepartmentNameFree(departments, command.department.name)
      draft.replaceDepartments([...departments, command.department])
      return
    }
    case 'update-department': {
      const departments = project.departments ?? []
      const department = draft.editDepartment(command.departmentId)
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
      draft.replaceDepartments(departments.filter((department) => department.id !== command.departmentId))
      draft.replaceContacts(project.contacts.filter((ref) => ref.departmentId !== command.departmentId))
      for (let index = 0; index < project.callSheets.length; index += 1) {
        const sheet = project.callSheets[index]!
        if (!sheet.notes.some((note) => note.departmentId === command.departmentId)) continue
        const editable = draft.editCallSheetAt(index)
        editable.notes = editable.notes.filter((note) => note.departmentId !== command.departmentId)
      }
      return
    }
    case 'add-location':
      assertNewId(project.locations, command.location.id, 'location')
      draft.replaceLocations([...project.locations, command.location])
      return
    case 'update-location': {
      const location = draft.editLocation(command.locationId)
      if (command.patch.name !== undefined) assertText(command.patch.name, 'Location name')
      Object.assign(location, definedPatch(command.patch))
      writeOptional(location, 'lat', command.patch.lat)
      writeOptional(location, 'lon', command.patch.lon)
      writeOptional(location, 'contactId', command.patch.contactId)
      writeOptional(location, 'group', command.patch.group)
      writeOptional(location, 'hospital', command.patch.hospital)
      writeOptional(location, 'photos', command.patch.photos === null ? null : command.patch.photos ? uniqueInOrder(command.patch.photos) : undefined)
      writeOptional(location, 'blackoutDates', normalizeDates(command.patch.blackoutDates))
      return
    }
    case 'remove-location': {
      requireById(project.locations, command.locationId, 'location')
      draft.replaceLocations(project.locations.filter((location) => location.id !== command.locationId))
      for (let index = 0; index < project.scenes.length; index += 1) {
        if (project.scenes[index]!.locationId !== command.locationId) continue
        delete draft.editSceneAt(index).locationId
      }
      for (let index = 0; index < project.callSheets.length; index += 1) {
        if (!project.callSheets[index]!.locationIds.includes(command.locationId)) continue
        const editable = draft.editCallSheetAt(index)
        editable.locationIds = editable.locationIds.filter((locationId) => locationId !== command.locationId)
      }
      const locationBoards = project.moodBoards ?? []
      for (let index = 0; index < locationBoards.length; index += 1) {
        const board = locationBoards[index]!
        if (board.scope !== 'location' || board.targetId !== command.locationId) continue
        delete draft.editMoodBoardAt(index).targetId
      }
      const calEvents = project.calendarEvents ?? []
      for (let index = 0; index < calEvents.length; index += 1) {
        if (calEvents[index]!.locationId !== command.locationId) continue
        delete draft.editCalendarEventAt(index).locationId
      }
      const budgetLines = project.budget ?? []
      for (let index = 0; index < budgetLines.length; index += 1) {
        const line = budgetLines[index]!
        if (line.linkedKind !== 'location-days' || line.linkedId !== command.locationId) continue
        delete draft.editBudgetLineAt(index).linkedId
      }
      for (let index = 0; index < project.schedules.length; index += 1) {
        const geo = project.schedules[index]!.geoBoard
        if (!geo) continue
        const hasMatch =
          geo.nodes.some((node) => node.locationId === command.locationId) ||
          (geo.teams ?? []).some((team) => team.nodes.some((node) => node.locationId === command.locationId))
        if (!hasMatch) continue
        const editable = draft.editScheduleAt(index)
        if (editable.geoBoard) {
          const stripLoc = (node: GeoBoard['nodes'][number]) => {
            if (node.locationId !== command.locationId) return node
            const next = { ...node }
            delete next.locationId
            return next
          }
          editable.geoBoard = {
            ...editable.geoBoard,
            nodes: editable.geoBoard.nodes.map(stripLoc),
            ...(editable.geoBoard.teams
              ? {
                  teams: editable.geoBoard.teams.map((team) => ({
                    ...team,
                    nodes: team.nodes.map(stripLoc),
                  })),
                }
              : {}),
          }
        }
      }
      return
    }
    case 'add-call-sheet':
      assertNewId(project.callSheets, command.callSheet.id, 'call sheet')
      draft.replaceCallSheets([...project.callSheets, command.callSheet])
      return
    case 'update-call-sheet': {
      const callSheet = draft.editCallSheet(command.callSheetId)
      Object.assign(callSheet, definedPatch(command.patch))
      writeOptional(callSheet, 'weather', command.patch.weather)
      return
    }
    case 'remove-call-sheet':
      requireById(project.callSheets, command.callSheetId, 'call sheet')
      draft.replaceCallSheets(project.callSheets.filter((callSheet) => callSheet.id !== command.callSheetId))
      return
    case 'add-snapshot':
      assertNewId(project.snapshots, command.snapshot.id, 'snapshot')
      draft.replaceSnapshots([...project.snapshots, command.snapshot])
      return
    case 'remove-snapshot':
      requireById(project.snapshots, command.snapshotId, 'snapshot')
      draft.replaceSnapshots(project.snapshots.filter((snapshot) => snapshot.id !== command.snapshotId))
      if (project.script?.revisionBaseSnapshotId === command.snapshotId) {
        const nextScript = { ...project.script }
        delete nextScript.revisionBaseSnapshotId
        project.script = nextScript
      }
      return
    case 'add-media': {
      const media = draft.editMedia()
      media[command.hash] = command.media
      return
    }
    case 'add-shot-list':
      assertNewId(project.shotLists, command.shotList.id, 'shot list')
      assertUnique(
        command.shotList.shots.map((shot) => shot.id),
        'Two shots share an id.',
      )
      draft.replaceShotLists([...project.shotLists, command.shotList])
      return
    case 'update-shot-list': {
      const list = draft.editShotList(command.shotListId)
      if (command.patch.name !== undefined) assertText(command.patch.name, 'Shot list name')
      if (command.patch.shots !== undefined) {
        assertUnique(
          command.patch.shots.map((shot) => shot.id),
          'Two shots share an id.',
        )
        list.shots = command.patch.shots
      }
      if (command.patch.name !== undefined) list.name = command.patch.name
      writeOptional(list, 'group', blankToNull(command.patch.group))
      return
    }
    case 'remove-shot-list':
      requireById(project.shotLists, command.shotListId, 'shot list')
      draft.replaceShotLists(project.shotLists.filter((list) => list.id !== command.shotListId))
      return
    case 'add-storyboard':
      assertNewId(project.storyboards, command.storyboard.id, 'storyboard')
      assertUnique(
        command.storyboard.frames.map((frame) => frame.id),
        'Two frames share an id.',
      )
      if (command.storyboard.audioTracks) {
        assertUnique(
          command.storyboard.audioTracks.map((track) => track.id),
          'Two audio tracks share an id.',
        )
      }
      draft.replaceStoryboards([...project.storyboards, command.storyboard])
      return
    case 'update-storyboard': {
      const board = draft.editStoryboard(command.storyboardId)
      if (command.patch.name !== undefined) assertText(command.patch.name, 'Storyboard name')
      if (command.patch.frames !== undefined) {
        assertUnique(
          command.patch.frames.map((frame) => frame.id),
          'Two frames share an id.',
        )
        board.frames = command.patch.frames
      }
      if (command.patch.name !== undefined) board.name = command.patch.name
      writeOptional(board, 'aspectRatio', command.patch.aspectRatio)
      writeOptional(board, 'fps', command.patch.fps)
      if (command.patch.audioTracks !== undefined) {
        if (command.patch.audioTracks !== null) {
          assertUnique(
            command.patch.audioTracks.map((track) => track.id),
            'Two audio tracks share an id.',
          )
        }
        writeOptional(board, 'audioTracks', command.patch.audioTracks)
      }
      return
    }
    case 'remove-storyboard':
      requireById(project.storyboards, command.storyboardId, 'storyboard')
      draft.replaceStoryboards(project.storyboards.filter((board) => board.id !== command.storyboardId))
      return
    case 'add-mood-board': {
      const boards = project.moodBoards ?? []
      assertText(command.moodBoard.name, 'Mood board name')
      assertNewId(boards, command.moodBoard.id, 'mood board')
      assertUnique(
        command.moodBoard.items.map((item) => item.id),
        'Two mood board items share an id.',
      )
      draft.replaceMoodBoards([...boards, command.moodBoard])
      return
    }
    case 'update-mood-board': {
      const board = draft.editMoodBoard(command.moodBoardId)
      if (command.patch.name !== undefined) {
        assertText(command.patch.name, 'Mood board name')
        board.name = command.patch.name
      }
      if (command.patch.scope !== undefined) board.scope = command.patch.scope
      if (command.patch.notes !== undefined) board.notes = command.patch.notes
      if (command.patch.items !== undefined) {
        assertUnique(
          command.patch.items.map((item) => item.id),
          'Two mood board items share an id.',
        )
        board.items = command.patch.items
      }
      writeOptional(board, 'targetId', blankToNull(command.patch.targetId))
      return
    }
    case 'remove-mood-board': {
      const boards = project.moodBoards ?? []
      requireById(boards, command.moodBoardId, 'mood board')
      draft.replaceMoodBoards(boards.filter((board) => board.id !== command.moodBoardId))
      return
    }
    case 'add-floor-plan': {
      const plans = project.floorPlans ?? []
      assertText(command.floorPlan.name, 'Floor plan name')
      assertNewId(plans, command.floorPlan.id, 'floor plan')
      assertUnique(
        command.floorPlan.items.map((item) => item.id),
        'Two floor plan items share an id.',
      )
      draft.replaceFloorPlans([...plans, command.floorPlan])
      return
    }
    case 'update-floor-plan': {
      const plan = draft.editFloorPlan(command.floorPlanId)
      if (command.patch.name !== undefined) {
        assertText(command.patch.name, 'Floor plan name')
        plan.name = command.patch.name
      }
      if (command.patch.notes !== undefined) plan.notes = command.patch.notes
      if (command.patch.width !== undefined) plan.width = command.patch.width
      if (command.patch.height !== undefined) plan.height = command.patch.height
      if (command.patch.items !== undefined) {
        assertUnique(
          command.patch.items.map((item) => item.id),
          'Two floor plan items share an id.',
        )
        plan.items = command.patch.items
      }
      writeOptional(plan, 'sceneId', blankToNull(command.patch.sceneId))
      writeOptional(plan, 'shotListId', blankToNull(command.patch.shotListId))
      writeOptional(plan, 'backgroundImage', blankToNull(command.patch.backgroundImage))
      writeOptional(plan, 'backgroundOpacity', command.patch.backgroundOpacity)
      writeOptional(plan, 'unit', command.patch.unit)
      writeOptional(plan, 'gridUnitSize', command.patch.gridUnitSize)
      writeOptional(plan, 'durationSec', command.patch.durationSec)
      writeOptional(plan, 'axisActorIds', command.patch.axisActorIds)
      writeOptional(plan, 'layers', command.patch.layers)
      writeOptional(plan, 'snapshots', command.patch.snapshots)
      return
    }
    case 'remove-floor-plan': {
      const plans = project.floorPlans ?? []
      requireById(plans, command.floorPlanId, 'floor plan')
      draft.replaceFloorPlans(plans.filter((plan) => plan.id !== command.floorPlanId))
      return
    }
    case 'add-continuity': {
      const entries = project.continuity ?? []
      assertNewId(entries, command.entry.id, 'continuity entry')
      requireById(project.elements, command.entry.elementId, 'element')
      assertText(command.entry.storyDay, 'Story day')
      draft.replaceContinuity([
        ...entries,
        {
          ...command.entry,
          storyDay: command.entry.storyDay.trim(),
          photos: uniqueInOrder(command.entry.photos),
        },
      ])
      return
    }
    case 'update-continuity': {
      const entry = draft.editContinuity(command.entryId)
      if (command.patch.elementId !== undefined) {
        requireById(project.elements, command.patch.elementId, 'element')
        entry.elementId = command.patch.elementId
      }
      if (command.patch.episodeId !== undefined) {
        if (command.patch.episodeId && project.episodes) {
          requireById(project.episodes, command.patch.episodeId, 'episode')
        }
        writeOptional(entry, 'episodeId', blankToNull(command.patch.episodeId))
      }
      if (command.patch.storyDay !== undefined) {
        assertText(command.patch.storyDay, 'Story day')
        entry.storyDay = command.patch.storyDay.trim()
      }
      if (command.patch.lookLabel !== undefined) entry.lookLabel = command.patch.lookLabel
      if (command.patch.wardrobe !== undefined) entry.wardrobe = command.patch.wardrobe
      if (command.patch.hairMakeup !== undefined) entry.hairMakeup = command.patch.hairMakeup
      if (command.patch.notes !== undefined) entry.notes = command.patch.notes
      if (command.patch.photos !== undefined) entry.photos = uniqueInOrder(command.patch.photos)
      return
    }
    case 'remove-continuity': {
      const entries = project.continuity ?? []
      requireById(entries, command.entryId, 'continuity entry')
      draft.replaceContinuity(entries.filter((entry) => entry.id !== command.entryId))
      return
    }
    case 'add-calendar-event': {
      const events = project.calendarEvents ?? []
      assertNewId(events, command.event.id, 'calendar event')
      assertText(command.event.title, 'Event title')
      if (command.event.endDate && command.event.endDate < command.event.date) {
        throw new ApplyError('End date is before start date.')
      }
      if (command.event.locationId) requireById(project.locations, command.event.locationId, 'location')
      const nextEvent: CalendarEvent = {
        ...command.event,
        title: command.event.title.trim(),
      }
      draft.replaceCalendarEvents([...events, nextEvent])
      return
    }
    case 'update-calendar-event': {
      const event = draft.editCalendarEvent(command.eventId)
      if (command.patch.locationId) requireById(project.locations, command.patch.locationId, 'location')
      if (command.patch.title !== undefined) {
        assertText(command.patch.title, 'Event title')
        event.title = command.patch.title.trim()
      }
      if (command.patch.date !== undefined) event.date = command.patch.date
      if (command.patch.kind !== undefined) event.kind = command.patch.kind
      if (command.patch.notes !== undefined) event.notes = command.patch.notes
      writeOptional(event, 'endDate', blankToNull(command.patch.endDate))
      writeOptional(event, 'locationId', blankToNull(command.patch.locationId))
      if (event.endDate && event.endDate < event.date) {
        throw new ApplyError('End date is before start date.')
      }
      return
    }
    case 'remove-calendar-event': {
      const events = project.calendarEvents ?? []
      requireById(events, command.eventId, 'calendar event')
      draft.replaceCalendarEvents(events.filter((event) => event.id !== command.eventId))
      return
    }
    case 'add-prep-task': {
      const tasks = project.prepTasks ?? []
      assertNewId(tasks, command.task.id, 'prep task')
      assertText(command.task.title, 'Task title')
      const added: PrepTask = {
        ...command.task,
        title: command.task.title.trim(),
        department: command.task.department.trim(),
      }
      if (added.status !== undefined) {
        added.done = added.status === 'done'
      }
      if (added.assigneeName !== undefined) {
        const trimmedName = added.assigneeName.trim()
        if (trimmedName) added.assigneeName = trimmedName
        else delete added.assigneeName
      }
      if (added.subtasks !== undefined) {
        added.subtasks = added.subtasks.map((sub) => {
          assertText(sub.title, 'Subtask title')
          return { ...sub, title: sub.title.trim() }
        })
      }
      draft.replacePrepTasks([...tasks, added])
      return
    }
    case 'update-prep-task': {
      const task = draft.editPrepTask(command.taskId)
      if (command.patch.title !== undefined) {
        assertText(command.patch.title, 'Task title')
        task.title = command.patch.title.trim()
      }
      if (command.patch.department !== undefined) task.department = command.patch.department.trim()
      if (command.patch.status !== undefined) {
        task.status = command.patch.status
        task.done = command.patch.status === 'done'
      } else if (command.patch.done !== undefined) {
        task.done = command.patch.done
        if (task.status !== undefined) {
          task.status = command.patch.done ? 'done' : task.status === 'done' ? 'todo' : task.status
        }
      }
      if (command.patch.notes !== undefined) task.notes = command.patch.notes
      if (command.patch.subtasks !== undefined) {
        task.subtasks = command.patch.subtasks.map((sub) => {
          assertText(sub.title, 'Subtask title')
          return { ...sub, title: sub.title.trim() }
        })
      }
      writeOptional(task, 'dueDate', blankToNull(command.patch.dueDate))
      writeOptional(task, 'assigneeContactId', blankToNull(command.patch.assigneeContactId))
      writeOptional(task, 'assigneeName', blankToNull(command.patch.assigneeName))
      return
    }
    case 'remove-prep-task': {
      const tasks = project.prepTasks ?? []
      requireById(tasks, command.taskId, 'prep task')
      draft.replacePrepTasks(tasks.filter((task) => task.id !== command.taskId))
      return
    }
    case 'add-budget-line': {
      const lines = project.budget ?? []
      assertNewId(lines, command.line.id, 'budget line')
      assertText(command.line.description, 'Budget line description')
      assertBudgetLink(project, command.line.linkedKind, command.line.linkedId)
      draft.replaceBudget([
        ...lines,
        {
          ...command.line,
          description: command.line.description.trim(),
        },
      ])
      return
    }
    case 'update-budget-line': {
      const line = draft.editBudgetLine(command.lineId)
      if (command.patch.description !== undefined) {
        assertText(command.patch.description, 'Budget line description')
        line.description = command.patch.description.trim()
      }
      if (command.patch.category !== undefined) line.category = command.patch.category
      if (command.patch.rate !== undefined) line.rate = command.patch.rate
      if (command.patch.quantity !== undefined) line.quantity = command.patch.quantity
      if (command.patch.unit !== undefined) line.unit = command.patch.unit
      if (command.patch.notes !== undefined) line.notes = command.patch.notes
      writeOptional(line, 'linkedKind', command.patch.linkedKind)
      if (
        command.patch.linkedId === undefined &&
        (command.patch.linkedKind === null ||
          command.patch.linkedKind === 'manual' ||
          command.patch.linkedKind === 'shoot-days')
      ) {
        delete line.linkedId
      } else {
        writeOptional(line, 'linkedId', blankToNull(command.patch.linkedId))
      }
      writeOptional(line, 'actual', command.patch.actual)
      assertBudgetLink(project, line.linkedKind, line.linkedId)
      return
    }
    case 'remove-budget-line': {
      const lines = project.budget ?? []
      requireById(lines, command.lineId, 'budget line')
      draft.replaceBudget(lines.filter((line) => line.id !== command.lineId))
      return
    }
    case 'set-budget-currency': {
      assertText(command.currency, 'Currency')
      project.budgetCurrency = command.currency.trim().toUpperCase()
      return
    }
    case 'add-dpr': {
      const reports = project.productionReports ?? []
      assertNewId(reports, command.report.id, 'production report')
      const next: DailyProductionReport = {
        ...command.report,
        completedSceneIds: uniqueInOrder(command.report.completedSceneIds),
        completedShotIds: uniqueInOrder(command.report.completedShotIds),
      }
      draft.replaceProductionReports([...reports, next])
      return
    }
    case 'update-dpr': {
      const report = draft.editProductionReport(command.reportId)
      if (command.patch.dayId !== undefined) report.dayId = command.patch.dayId
      if (command.patch.scheduleId !== undefined) report.scheduleId = command.patch.scheduleId
      if (command.patch.completedSceneIds !== undefined) {
        report.completedSceneIds = uniqueInOrder(command.patch.completedSceneIds)
      }
      if (command.patch.completedShotIds !== undefined) {
        report.completedShotIds = uniqueInOrder(command.patch.completedShotIds)
      }
      if (command.patch.delays !== undefined) report.delays = command.patch.delays
      if (command.patch.notes !== undefined) report.notes = command.patch.notes
      writeOptional(report, 'date', blankToNull(command.patch.date))
      writeOptional(report, 'crewCall', blankToNull(command.patch.crewCall))
      writeOptional(report, 'firstShot', blankToNull(command.patch.firstShot))
      writeOptional(report, 'mealIn', blankToNull(command.patch.mealIn))
      writeOptional(report, 'mealOut', blankToNull(command.patch.mealOut))
      writeOptional(report, 'secondMealIn', blankToNull(command.patch.secondMealIn))
      writeOptional(report, 'secondMealOut', blankToNull(command.patch.secondMealOut))
      writeOptional(report, 'cameraWrap', blankToNull(command.patch.cameraWrap))
      return
    }
    case 'remove-dpr': {
      const reports = project.productionReports ?? []
      requireById(reports, command.reportId, 'production report')
      draft.replaceProductionReports(reports.filter((report) => report.id !== command.reportId))
      return
    }
    case 'add-take-log': {
      const takes = project.takeLogs ?? []
      assertNewId(takes, command.take.id, 'take log')
      const next: TakeLog = {
        ...command.take,
        sceneNumber: command.take.sceneNumber.trim(),
        shotNumber: command.take.shotNumber.trim(),
        takeNumber: command.take.takeNumber.trim(),
        lens: command.take.lens.trim(),
        cameraRoll: command.take.cameraRoll.trim(),
        soundRoll: command.take.soundRoll.trim(),
      }
      draft.replaceTakeLogs([...takes, next])
      return
    }
    case 'update-take-log': {
      const take = draft.editTakeLog(command.takeId)
      if (command.patch.sceneNumber !== undefined) take.sceneNumber = command.patch.sceneNumber.trim()
      if (command.patch.shotNumber !== undefined) take.shotNumber = command.patch.shotNumber.trim()
      if (command.patch.takeNumber !== undefined) take.takeNumber = command.patch.takeNumber.trim()
      if (command.patch.circled !== undefined) take.circled = command.patch.circled
      if (command.patch.lens !== undefined) take.lens = command.patch.lens.trim()
      if (command.patch.cameraRoll !== undefined) take.cameraRoll = command.patch.cameraRoll.trim()
      if (command.patch.soundRoll !== undefined) take.soundRoll = command.patch.soundRoll.trim()
      if (command.patch.continuityNotes !== undefined) take.continuityNotes = command.patch.continuityNotes
      writeOptional(take, 'sceneId', blankToNull(command.patch.sceneId))
      writeOptional(take, 'durationSec', command.patch.durationSec)
      writeOptional(take, 'photo', blankToNull(command.patch.photo))
      return
    }
    case 'remove-take-log': {
      const takes = project.takeLogs ?? []
      requireById(takes, command.takeId, 'take log')
      draft.replaceTakeLogs(takes.filter((take) => take.id !== command.takeId))
      return
    }
    case 'add-gear-item': {
      const items = project.gearItems ?? []
      assertNewId(items, command.item.id, 'gear item')
      assertText(command.item.name, 'Gear item name')
      const trimmedVendor = command.item.vendor?.trim()
      const next: GearItem = {
        id: command.item.id,
        name: command.item.name.trim(),
        department: command.item.department.trim(),
        ownership: command.item.ownership,
        ...(trimmedVendor ? { vendor: trimmedVendor } : {}),
        quantity: command.item.quantity,
        dayIds: uniqueInOrder(command.item.dayIds),
        packed: command.item.packed,
        returned: command.item.returned,
        notes: command.item.notes,
      }
      draft.replaceGearItems([...items, next])
      return
    }
    case 'update-gear-item': {
      const item = draft.editGearItem(command.itemId)
      if (command.patch.name !== undefined) {
        assertText(command.patch.name, 'Gear item name')
        item.name = command.patch.name.trim()
      }
      if (command.patch.department !== undefined) item.department = command.patch.department.trim()
      if (command.patch.ownership !== undefined) item.ownership = command.patch.ownership
      if (command.patch.quantity !== undefined) item.quantity = command.patch.quantity
      if (command.patch.dayIds !== undefined) item.dayIds = uniqueInOrder(command.patch.dayIds)
      if (command.patch.packed !== undefined) item.packed = command.patch.packed
      if (command.patch.returned !== undefined) item.returned = command.patch.returned
      if (command.patch.notes !== undefined) item.notes = command.patch.notes
      writeOptional(item, 'vendor', blankToNull(command.patch.vendor))
      return
    }
    case 'remove-gear-item': {
      const items = project.gearItems ?? []
      requireById(items, command.itemId, 'gear item')
      draft.replaceGearItems(items.filter((item) => item.id !== command.itemId))
      return
    }
    case 'add-idea': {
      const ideas = project.ideas ?? []
      assertNewId(ideas, command.idea.id, 'idea')
      assertText(command.idea.title, 'Idea title')
      const voiceMemos = command.idea.voiceMemos?.map((memo) => ({
        id: memo.id,
        mediaHash: memo.mediaHash,
        ...(memo.label?.trim() ? { label: memo.label.trim() } : {}),
        ...(memo.durationSec !== undefined ? { durationSec: memo.durationSec } : {}),
        createdAt: memo.createdAt,
      }))
      const next: FieldIdea = {
        id: command.idea.id,
        kind: command.idea.kind,
        title: command.idea.title.trim(),
        text: command.idea.text,
        ...(command.idea.sceneId ? { sceneId: command.idea.sceneId } : {}),
        ...(command.idea.locationId ? { locationId: command.idea.locationId } : {}),
        ...(command.idea.mediaHash ? { mediaHash: command.idea.mediaHash } : {}),
        ...(voiceMemos && voiceMemos.length > 0 ? { voiceMemos } : {}),
        tags: uniqueInOrder(command.idea.tags.map((tag) => tag.trim()).filter((tag) => tag.length > 0)),
        createdAt: command.idea.createdAt,
        ...(command.idea.updatedAt ? { updatedAt: command.idea.updatedAt } : {}),
      }
      draft.replaceIdeas([...ideas, next])
      return
    }
    case 'update-idea': {
      const idea = draft.editIdea(command.ideaId)
      if (command.patch.kind !== undefined) idea.kind = command.patch.kind
      if (command.patch.title !== undefined) {
        assertText(command.patch.title, 'Idea title')
        idea.title = command.patch.title.trim()
      }
      if (command.patch.text !== undefined) idea.text = command.patch.text
      if (command.patch.tags !== undefined) {
        idea.tags = uniqueInOrder(command.patch.tags.map((tag) => tag.trim()).filter((tag) => tag.length > 0))
      }
      if (command.patch.updatedAt !== undefined) idea.updatedAt = command.patch.updatedAt
      if (command.patch.voiceMemos !== undefined) {
        if (command.patch.voiceMemos === null || command.patch.voiceMemos.length === 0) {
          delete idea.voiceMemos
        } else {
          idea.voiceMemos = command.patch.voiceMemos.map((memo) => ({
            id: memo.id,
            mediaHash: memo.mediaHash,
            ...(memo.label?.trim() ? { label: memo.label.trim() } : {}),
            ...(memo.durationSec !== undefined ? { durationSec: memo.durationSec } : {}),
            createdAt: memo.createdAt,
          }))
        }
      }
      writeOptional(idea, 'sceneId', command.patch.sceneId)
      writeOptional(idea, 'locationId', command.patch.locationId)
      writeOptional(idea, 'mediaHash', command.patch.mediaHash)
      return
    }
    case 'remove-idea': {
      const ideas = project.ideas ?? []
      requireById(ideas, command.ideaId, 'idea')
      draft.replaceIdeas(ideas.filter((idea) => idea.id !== command.ideaId))
      return
    }
    case 'add-previs-sequence': {
      const sequences = project.previsSequences ?? []
      assertNewId(sequences, command.sequence.id, 'previs sequence')
      assertText(command.sequence.name, 'Sequence name')
      assertPrevisSequenceIntegrity(command.sequence.tracks, command.sequence.clips, command.sequence.markers)
      const next: PrevisSequence = {
        ...command.sequence,
        name: command.sequence.name.trim(),
        tracks: command.sequence.tracks.map((track) => ({ ...track, name: track.name.trim() })),
        clips: command.sequence.clips.map((clip) => ({
          ...clip,
          name: clip.name.trim(),
          ...(clip.transitionIn ? { transitionIn: { ...clip.transitionIn } } : {}),
          ...(clip.transitionOut ? { transitionOut: { ...clip.transitionOut } } : {}),
          ...(clip.versions ? { versions: clip.versions.map((ver) => ({ ...ver })) } : {}),
        })),
        markers: command.sequence.markers.map((marker) => ({ ...marker, label: marker.label.trim() })),
      }
      draft.replacePrevisSequences([...sequences, next])
      return
    }
    case 'update-previs-sequence': {
      const seq = draft.editPrevisSequence(command.sequenceId)
      if (command.patch.name !== undefined) {
        assertText(command.patch.name, 'Sequence name')
        seq.name = command.patch.name.trim()
      }
      if (command.patch.fps !== undefined) seq.fps = command.patch.fps
      if (command.patch.resolution !== undefined) seq.resolution = command.patch.resolution
      if (command.patch.aspectRatio !== undefined) seq.aspectRatio = command.patch.aspectRatio
      if (command.patch.startTimecodeSec !== undefined) seq.startTimecodeSec = command.patch.startTimecodeSec
      writeOptional(seq, 'inSec', command.patch.inSec)
      writeOptional(seq, 'outSec', command.patch.outSec)
      const nextTracks = command.patch.tracks
        ? command.patch.tracks.map((track) => ({ ...track, name: track.name.trim() }))
        : seq.tracks
      const nextClips = command.patch.clips
        ? command.patch.clips.map((clip) => ({
            ...clip,
            name: clip.name.trim(),
            ...(clip.transitionIn ? { transitionIn: { ...clip.transitionIn } } : {}),
            ...(clip.transitionOut ? { transitionOut: { ...clip.transitionOut } } : {}),
            ...(clip.versions ? { versions: clip.versions.map((ver) => ({ ...ver })) } : {}),
          }))
        : seq.clips
      const nextMarkers = command.patch.markers
        ? command.patch.markers.map((marker) => ({ ...marker, label: marker.label.trim() }))
        : seq.markers
      assertPrevisSequenceIntegrity(nextTracks, nextClips, nextMarkers)
      if (command.patch.tracks !== undefined) seq.tracks = nextTracks
      if (command.patch.clips !== undefined) seq.clips = nextClips
      if (command.patch.markers !== undefined) seq.markers = nextMarkers
      writeOptional(seq, 'notes', blankToNull(command.patch.notes))
      return
    }
    case 'remove-previs-sequence': {
      const sequences = project.previsSequences ?? []
      requireById(sequences, command.sequenceId, 'previs sequence')
      draft.replacePrevisSequences(sequences.filter((seq) => seq.id !== command.sequenceId))
      return
    }
    case 'upsert-casting-role': {
      requireById(project.elements, command.role.elementId, 'element')
      const roles = draft.cloneCastingRoles()
      const next: CastingRoleBrief = {
        elementId: command.role.elementId,
        description: command.role.description,
      }
      if (command.role.roleType !== undefined) next.roleType = command.role.roleType
      if (command.role.ageRange?.trim()) next.ageRange = command.role.ageRange.trim()
      if (command.role.auditionSceneIds && command.role.auditionSceneIds.length > 0) {
        next.auditionSceneIds = uniqueInOrder(command.role.auditionSceneIds)
      }
      if (command.role.targetDayRate !== undefined) next.targetDayRate = command.role.targetDayRate
      if (command.role.bookedCandidateId) next.bookedCandidateId = command.role.bookedCandidateId
      const idx = roles.findIndex((role) => role.elementId === next.elementId)
      if (idx >= 0) roles[idx] = next
      else roles.push(next)
      return
    }
    case 'add-casting-candidate': {
      const candidates = project.castingCandidates ?? []
      assertNewId(candidates, command.candidate.id, 'casting candidate')
      assertText(command.candidate.name, 'Candidate name')
      const next: CastingCandidate = {
        ...command.candidate,
        name: command.candidate.name.trim(),
        ...(command.candidate.gallery ? { gallery: uniqueInOrder(command.candidate.gallery) } : {}),
        ...(command.candidate.blackoutDates
          ? { blackoutDates: normalizeDates(command.candidate.blackoutDates) ?? [] }
          : {}),
        ...(command.candidate.tags
          ? { tags: uniqueInOrder(command.candidate.tags.map((tag) => tag.trim()).filter(Boolean)) }
          : {}),
      }
      draft.replaceCastingCandidates([...candidates, next])
      return
    }
    case 'update-casting-candidate': {
      const candidate = draft.editCastingCandidate(command.candidateId)
      if (command.patch.name !== undefined) {
        assertText(command.patch.name, 'Candidate name')
        candidate.name = command.patch.name.trim()
      }
      if (command.patch.bio !== undefined) candidate.bio = command.patch.bio
      if (command.patch.directorNotes !== undefined) candidate.directorNotes = command.patch.directorNotes
      if (command.patch.castingNotes !== undefined) candidate.castingNotes = command.patch.castingNotes
      writeOptional(candidate, 'headshot', command.patch.headshot)
      writeOptional(
        candidate,
        'gallery',
        command.patch.gallery === null
          ? null
          : command.patch.gallery
            ? uniqueInOrder(command.patch.gallery)
            : undefined,
      )
      writeOptional(candidate, 'demoReelUrl', blankToNull(command.patch.demoReelUrl))
      writeOptional(candidate, 'demoReelMediaHash', command.patch.demoReelMediaHash)
      writeOptional(candidate, 'imdbUrl', blankToNull(command.patch.imdbUrl))
      writeOptional(candidate, 'profileUrl', blankToNull(command.patch.profileUrl))
      writeOptional(candidate, 'email', blankToNull(command.patch.email))
      writeOptional(candidate, 'phone', blankToNull(command.patch.phone))
      writeOptional(candidate, 'location', blankToNull(command.patch.location))
      writeOptional(candidate, 'localHire', command.patch.localHire)
      writeOptional(candidate, 'unionStatus', command.patch.unionStatus)
      writeOptional(candidate, 'ageRange', blankToNull(command.patch.ageRange))
      writeOptional(candidate, 'representation', blankToNull(command.patch.representation))
      writeOptional(candidate, 'dayRate', command.patch.dayRate)
      writeOptional(candidate, 'skills', blankToNull(command.patch.skills))
      writeOptional(candidate, 'sizes', blankToNull(command.patch.sizes))
      writeOptional(candidate, 'blackoutDates', normalizeDates(command.patch.blackoutDates))
      writeOptional(candidate, 'contactId', command.patch.contactId)
      writeOptional(
        candidate,
        'tags',
        command.patch.tags === null
          ? null
          : command.patch.tags
            ? uniqueInOrder(command.patch.tags.map((tag) => tag.trim()).filter(Boolean))
            : undefined,
      )
      return
    }
    case 'remove-casting-candidate': {
      const candidates = project.castingCandidates ?? []
      requireById(candidates, command.candidateId, 'casting candidate')
      draft.replaceCastingCandidates(candidates.filter((item) => item.id !== command.candidateId))
      const considerations = project.castingConsiderations ?? []
      if (considerations.some((item) => item.candidateId === command.candidateId)) {
        draft.replaceCastingConsiderations(
          considerations.filter((item) => item.candidateId !== command.candidateId),
        )
      }
      if (project.castingRoles?.some((role) => role.bookedCandidateId === command.candidateId)) {
        for (const role of draft.cloneCastingRoles()) {
          if (role.bookedCandidateId === command.candidateId) delete role.bookedCandidateId
        }
      }
      return
    }
    case 'add-casting-consideration': {
      requireById(project.elements, command.consideration.elementId, 'element')
      requireById(project.castingCandidates ?? [], command.consideration.candidateId, 'casting candidate')
      const items = project.castingConsiderations ?? []
      assertNewId(items, command.consideration.id, 'casting consideration')
      if (
        items.some(
          (item) =>
            item.elementId === command.consideration.elementId &&
            item.candidateId === command.consideration.candidateId,
        )
      ) {
        throw new ApplyError('That candidate is already on this character board.')
      }
      assertUnique(
        command.consideration.auditionTapes.map((tape) => tape.id),
        'Two audition tapes share an id.',
      )
      const next: CastingConsideration = {
        ...command.consideration,
        auditionTapes: cloneAuditionTapes(command.consideration.auditionTapes),
        ...(command.consideration.chemistryWithIds
          ? { chemistryWithIds: uniqueInOrder(command.consideration.chemistryWithIds) }
          : {}),
      }
      draft.replaceCastingConsiderations([...items, next])
      return
    }
    case 'update-casting-consideration': {
      const item = draft.editCastingConsideration(command.considerationId)
      if (command.patch.stage !== undefined) item.stage = command.patch.stage
      if (command.patch.directorNotes !== undefined) item.directorNotes = command.patch.directorNotes
      if (command.patch.castingNotes !== undefined) item.castingNotes = command.patch.castingNotes
      if (command.patch.updatedAt !== undefined) item.updatedAt = command.patch.updatedAt
      if (command.patch.auditionTapes !== undefined) {
        assertUnique(
          command.patch.auditionTapes.map((tape) => tape.id),
          'Two audition tapes share an id.',
        )
        item.auditionTapes = cloneAuditionTapes(command.patch.auditionTapes)
      }
      writeOptional(item, 'rank', command.patch.rank)
      writeOptional(
        item,
        'chemistryWithIds',
        command.patch.chemistryWithIds === null
          ? null
          : command.patch.chemistryWithIds
            ? uniqueInOrder(command.patch.chemistryWithIds)
            : undefined,
      )
      return
    }
    case 'remove-casting-consideration': {
      const items = project.castingConsiderations ?? []
      requireById(items, command.considerationId, 'casting consideration')
      draft.replaceCastingConsiderations(items.filter((item) => item.id !== command.considerationId))
      return
    }
    case 'set-casting-rank': {
      const items = project.castingConsiderations ?? []
      const targetIndex = items.findIndex(
        (item) => item.elementId === command.elementId && item.candidateId === command.candidateId,
      )
      if (targetIndex < 0) throw new ApplyError('That candidate is not on this character board.')
      if (command.rank !== null) {
        for (let index = 0; index < items.length; index += 1) {
          const item = items[index]!
          if (item.elementId === command.elementId && index !== targetIndex && item.rank === command.rank) {
            delete draft.editCastingConsiderationAt(index).rank
          }
        }
      }
      const target = draft.editCastingConsiderationAt(targetIndex)
      if (command.rank === null) {
        delete target.rank
      } else {
        target.rank = command.rank
      }
      return
    }
    case 'add-episode': {
      const current = project.episodes ?? []
      assertNewId(current, command.episode.id, 'episode')
      assertText(command.episode.code, 'Episode code')
      assertText(command.episode.title, 'Episode title')
      if (command.episode.blockId) {
        requireById(project.blocks ?? [], command.episode.blockId, 'block')
      }
      project.episodes = [...current, command.episode]
      if (!project.activeEpisodeId) {
        project.activeEpisodeId = command.episode.id
        project.script = command.episode.script
      }
      return
    }
    case 'update-episode': {
      const current = project.episodes ?? []
      const existing = requireById(current, command.episodeId, 'episode')
      if (command.patch.code !== undefined) assertText(command.patch.code, 'Episode code')
      if (command.patch.title !== undefined) assertText(command.patch.title, 'Episode title')
      if (command.patch.blockId) {
        requireById(project.blocks ?? [], command.patch.blockId, 'block')
      }
      const next: Episode = { ...existing }
      if (command.patch.code !== undefined) next.code = command.patch.code
      if (command.patch.title !== undefined) next.title = command.patch.title
      if (command.patch.notes !== undefined) next.notes = command.patch.notes
      writeOptional(next, 'seasonNumber', command.patch.seasonNumber)
      writeOptional(next, 'episodeNumber', command.patch.episodeNumber)
      writeOptional(next, 'blockId', blankToNull(command.patch.blockId))
      writeOptional(next, 'directorContactId', blankToNull(command.patch.directorContactId))
      writeOptional(next, 'writer', blankToNull(command.patch.writer))
      writeOptional(next, 'status', command.patch.status)
      project.episodes = current.map((item) => (item.id === command.episodeId ? next : item))
      return
    }
    case 'remove-episode': {
      const current = project.episodes ?? []
      requireById(current, command.episodeId, 'episode')
      const remaining = current.filter((item) => item.id !== command.episodeId)
      project.episodes = remaining
      const nextScenes = project.scenes.filter((scene) => scene.episodeId !== command.episodeId)
      if (nextScenes.length !== project.scenes.length) {
        draft.replaceScenes(nextScenes)
        draft.cloneAllSchedules()
        syncSceneStrips(project, ids)
      }
      if (project.activeEpisodeId === command.episodeId) {
        const fallback = remaining[0]
        if (fallback) {
          project.activeEpisodeId = fallback.id
          project.script = fallback.script
        } else {
          delete project.activeEpisodeId
          project.script = null
        }
      }
      return
    }
    case 'set-active-episode': {
      const current = project.episodes ?? []
      const target = requireById(current, command.episodeId, 'episode')
      project.activeEpisodeId = target.id
      project.script = target.script
      return
    }
    case 'add-block': {
      const current = project.blocks ?? []
      assertNewId(current, command.block.id, 'block')
      assertText(command.block.name, 'Block name')
      project.blocks = [...current, command.block]
      return
    }
    case 'update-block': {
      const current = project.blocks ?? []
      const existing = requireById(current, command.blockId, 'block')
      if (command.patch.name !== undefined) assertText(command.patch.name, 'Block name')
      const next: ProductionBlock = { ...existing }
      if (command.patch.name !== undefined) next.name = command.patch.name
      if (command.patch.notes !== undefined) next.notes = command.patch.notes
      writeOptional(next, 'directorContactId', blankToNull(command.patch.directorContactId))
      project.blocks = current.map((item) => (item.id === command.blockId ? next : item))
      return
    }
    case 'remove-block': {
      const current = project.blocks ?? []
      requireById(current, command.blockId, 'block')
      project.blocks = current.filter((item) => item.id !== command.blockId)
      if (project.episodes?.some((episode) => episode.blockId === command.blockId)) {
        project.episodes = project.episodes.map((episode) => {
          if (episode.blockId !== command.blockId) return episode
          const cleaned: Episode = { ...episode }
          delete cleaned.blockId
          return cleaned
        })
      }
      return
    }
    case 'set-pipeline-config': {
      const base = project.pipeline
        ? clonePipeline(project.pipeline)
        : createDefaultPipeline(command.patch.discipline ?? '3d')
      if (command.patch.discipline !== undefined) base.discipline = command.patch.discipline
      if (command.patch.fps !== undefined) base.fps = command.patch.fps
      if (command.patch.weeklyQuotaSecPerArtist !== undefined) {
        base.weeklyQuotaSecPerArtist = command.patch.weeklyQuotaSecPerArtist
      }
      if (command.patch.artistCount !== undefined) base.artistCount = command.patch.artistCount
      writeOptional(base, 'startDate', blankToNull(command.patch.startDate))
      if (command.patch.assetStages !== undefined) {
        assertUnique(
          command.patch.assetStages.map((stage) => stage.id),
          'Two asset pipeline stages share an id.',
        )
        base.assetStages = command.patch.assetStages.map((stage) => ({
          id: stage.id,
          name: stage.name.trim(),
          shortLabel: stage.shortLabel.trim(),
        }))
      }
      if (command.patch.shotStages !== undefined) {
        assertUnique(
          command.patch.shotStages.map((stage) => stage.id),
          'Two shot pipeline stages share an id.',
        )
        base.shotStages = command.patch.shotStages.map((stage) => ({
          id: stage.id,
          name: stage.name.trim(),
          shortLabel: stage.shortLabel.trim(),
        }))
      }
      project.pipeline = base
      return
    }
    case 'upsert-pipeline-asset': {
      requireById(project.elements, command.asset.elementId, 'element')
      const base = project.pipeline ? clonePipeline(project.pipeline) : createDefaultPipeline('3d')
      const cleaned: AssetPipelineEntry = {
        ...command.asset,
        tasks: command.asset.tasks.map((task) => ({ ...task })),
      }
      const existingIndex = base.assets.findIndex((entry) => entry.elementId === cleaned.elementId)
      if (existingIndex >= 0) {
        base.assets[existingIndex] = cleaned
      } else {
        base.assets.push(cleaned)
      }
      project.pipeline = base
      return
    }
    case 'remove-pipeline-asset': {
      if (!project.pipeline) throw new ApplyError('No animation pipeline exists.')
      const base = clonePipeline(project.pipeline)
      const exists = base.assets.some((entry) => entry.elementId === command.elementId)
      if (!exists) throw new ApplyError(`No pipeline asset with element id ${command.elementId}.`)
      base.assets = base.assets.filter((entry) => entry.elementId !== command.elementId)
      project.pipeline = base
      return
    }
    case 'add-pipeline-shot': {
      const base = project.pipeline ? clonePipeline(project.pipeline) : createDefaultPipeline('3d')
      assertNewId(base.shots, command.shot.id, 'pipeline shot')
      assertText(command.shot.code, 'Shot code')
      assertText(command.shot.sequence, 'Sequence')
      if (command.shot.sceneId) requireById(project.scenes, command.shot.sceneId, 'scene')
      assertKnownIds(project.elements, command.shot.assetElementIds, 'element')
      const created: PipelineShot = {
        ...command.shot,
        code: command.shot.code.trim(),
        sequence: command.shot.sequence.trim(),
        assetElementIds: uniqueInOrder(command.shot.assetElementIds),
        tasks: command.shot.tasks.map((task) => ({ ...task })),
      }
      base.shots.push(created)
      project.pipeline = base
      return
    }
    case 'update-pipeline-shot': {
      if (!project.pipeline) throw new ApplyError('No animation pipeline exists.')
      const base = clonePipeline(project.pipeline)
      const index = requireIndex(base.shots, command.shotId, 'pipeline shot')
      const shot = { ...base.shots[index]! }
      if (command.patch.code !== undefined) {
        assertText(command.patch.code, 'Shot code')
        shot.code = command.patch.code.trim()
      }
      if (command.patch.sequence !== undefined) {
        assertText(command.patch.sequence, 'Sequence')
        shot.sequence = command.patch.sequence.trim()
      }
      if (command.patch.sceneId) requireById(project.scenes, command.patch.sceneId, 'scene')
      writeOptional(shot, 'sceneId', blankToNull(command.patch.sceneId))
      writeOptional(shot, 'shotId', blankToNull(command.patch.shotId))
      writeOptional(shot, 'storyboardFrameId', blankToNull(command.patch.storyboardFrameId))
      if (command.patch.title !== undefined) shot.title = command.patch.title
      if (command.patch.frames !== undefined) shot.frames = command.patch.frames
      if (command.patch.complexity !== undefined) shot.complexity = command.patch.complexity
      if (command.patch.assetElementIds !== undefined) {
        assertKnownIds(project.elements, command.patch.assetElementIds, 'element')
        shot.assetElementIds = uniqueInOrder(command.patch.assetElementIds)
      }
      if (command.patch.tasks !== undefined) {
        shot.tasks = command.patch.tasks.map((task) => ({ ...task }))
      }
      if (command.patch.notes !== undefined) shot.notes = command.patch.notes
      base.shots[index] = shot
      project.pipeline = base
      return
    }
    case 'remove-pipeline-shot': {
      if (!project.pipeline) throw new ApplyError('No animation pipeline exists.')
      const base = clonePipeline(project.pipeline)
      requireById(base.shots, command.shotId, 'pipeline shot')
      base.shots = base.shots.filter((shot) => shot.id !== command.shotId)
      project.pipeline = base
      return
    }
    case 'upsert-story-tag': {
      const existing = project.storyTags ?? []
      const idx = existing.findIndex((item) => item.id === command.tag.id)
      const next = existing.slice()
      if (idx >= 0) next[idx] = { ...command.tag }
      else next.push({ ...command.tag })
      project.storyTags = next
      return
    }
    case 'remove-story-tag': {
      const existing = project.storyTags ?? []
      requireById(existing, command.tagId, 'story tag')
      project.storyTags = existing.filter((item) => item.id !== command.tagId)
      for (let index = 0; index < project.scenes.length; index += 1) {
        const current = project.scenes[index]!
        if (!current.storyTagIds?.includes(command.tagId)) continue
        const editable = draft.editSceneAt(index)
        const remaining = (editable.storyTagIds ?? []).filter((id) => id !== command.tagId)
        if (remaining.length > 0) editable.storyTagIds = remaining
        else delete editable.storyTagIds
      }
      return
    }
    default: {
      const unreachable: never = command
      throw new ApplyError(`Unknown command ${(unreachable as AtomicCommand).type}.`)
    }
  }
}

function tagScene(draft: Draft, command: Extract<AtomicCommand, { type: 'tag' }>) {
  const project = draft.project
  requireById(project.elements, command.elementId, 'element')
  const scene = draft.editScene(command.sceneId)
  if (highlightIndex(scene.highlights, command) >= 0) throw new ApplyError('That tag is already on this scene.')
  scene.highlights.push({
    elementId: command.elementId,
    quote: command.quote,
    occurrence: command.occurrence,
  })
  if (!scene.elementIds.includes(command.elementId)) scene.elementIds.push(command.elementId)
}

function mergeElements(draft: Draft, keepId: Id, dropIds: Id[]) {
  const project = draft.project
  if (dropIds.includes(keepId)) throw new ApplyError('An element cannot merge into itself.')
  assertUnique(dropIds, 'Merge lists the same element twice.')
  const keeper = draft.editElement(keepId)
  const drops = dropIds.map((id) => requireById(project.elements, id, 'element'))
  const dropSet = new Set(dropIds)
  for (const drop of drops) {
    for (const categoryId of drop.categoryIds) {
      if (!keeper.categoryIds.includes(categoryId)) keeper.categoryIds.push(categoryId)
    }
    if (keeper.castId === undefined && drop.castId !== undefined) keeper.castId = drop.castId
    if (keeper.photo === undefined && drop.photo !== undefined) keeper.photo = drop.photo
    if (keeper.prepStatus === undefined && drop.prepStatus !== undefined) keeper.prepStatus = drop.prepStatus
    if (keeper.vendor === undefined && drop.vendor !== undefined) keeper.vendor = drop.vendor
    if (keeper.vendorContactId === undefined && drop.vendorContactId !== undefined) {
      keeper.vendorContactId = drop.vendorContactId
    }
    if (drop.blackoutDates && drop.blackoutDates.length > 0) {
      keeper.blackoutDates = normalizeDates([...(keeper.blackoutDates ?? []), ...drop.blackoutDates]) ?? []
    }
  }
  draft.replaceElements(project.elements.filter((element) => !dropSet.has(element.id)))
  for (let index = 0; index < project.scenes.length; index += 1) {
    const scene = project.scenes[index]!
    const touched =
      scene.elementIds.some((id) => dropSet.has(id)) ||
      scene.highlights.some((highlight) => dropSet.has(highlight.elementId))
    if (!touched) continue
    const editable = draft.editSceneAt(index)
    editable.elementIds = uniqueInOrder(editable.elementIds.map((id) => (dropSet.has(id) ? keepId : id)))
    for (const highlight of editable.highlights) {
      if (dropSet.has(highlight.elementId)) highlight.elementId = keepId
    }
    editable.highlights = collapseHighlights(editable.highlights)
  }
  if (project.contacts.some((ref) => ref.castElementId && dropSet.has(ref.castElementId))) {
    for (const ref of draft.cloneContacts()) {
      if (ref.castElementId && dropSet.has(ref.castElementId)) ref.castElementId = keepId
    }
  }
  for (let index = 0; index < project.schedules.length; index += 1) {
    const schedule = project.schedules[index]!
    const touchedStrips = schedule.strips.some(
      (strip) => strip.kind === 'manual' && strip.castIds.some((id) => dropSet.has(id)),
    )
    const touchedDood = Boolean(schedule.dood?.overrides?.some((entry) => dropSet.has(entry.elementId)))
    if (!touchedStrips && !touchedDood) continue
    const editable = draft.editScheduleAt(index)
    if (touchedStrips) {
      editable.strips = editable.strips.map((strip) =>
        strip.kind === 'manual' && strip.castIds.some((id) => dropSet.has(id))
          ? { ...strip, castIds: uniqueInOrder(strip.castIds.map((id) => (dropSet.has(id) ? keepId : id))) }
          : strip,
      )
    }
    if (touchedDood && editable.dood?.overrides) {
      const remapped = editable.dood.overrides.map((entry) =>
        dropSet.has(entry.elementId) ? { ...entry, elementId: keepId } : { ...entry },
      )
      const normalized = normalizeDoodConfig({ ...editable.dood, overrides: remapped })
      writeOptional(editable, 'dood', normalized)
    }
  }
  const continuity = project.continuity
  if (continuity && continuity.some((entry) => dropSet.has(entry.elementId))) {
    const merged: ContinuityEntry[] = []
    const byKeepDay = new Map<string, ContinuityEntry>()
    for (const entry of continuity) {
      const targetElementId = dropSet.has(entry.elementId) ? keepId : entry.elementId
      if (targetElementId !== keepId) {
        merged.push({ ...entry, photos: entry.photos.slice() })
        continue
      }
      const dayKey = entry.storyDay.trim().toLowerCase()
      const existing = byKeepDay.get(dayKey)
      if (!existing) {
        const next: ContinuityEntry = {
          ...entry,
          elementId: keepId,
          photos: entry.photos.slice(),
        }
        byKeepDay.set(dayKey, next)
        merged.push(next)
      } else {
        if (!existing.lookLabel.trim() && entry.lookLabel.trim()) existing.lookLabel = entry.lookLabel
        if (!existing.wardrobe.trim() && entry.wardrobe.trim()) existing.wardrobe = entry.wardrobe
        if (!existing.hairMakeup.trim() && entry.hairMakeup.trim()) existing.hairMakeup = entry.hairMakeup
        if (entry.notes.trim()) {
          existing.notes = existing.notes.trim() ? `${existing.notes}\n${entry.notes}` : entry.notes
        }
        existing.photos = uniqueInOrder([...existing.photos, ...entry.photos])
      }
    }
    draft.replaceContinuity(merged)
  }
  const budgetLines = project.budget ?? []
  for (let index = 0; index < budgetLines.length; index += 1) {
    const line = budgetLines[index]!
    if (
      (line.linkedKind === 'cast-work-days' || line.linkedKind === 'cast-hold-days') &&
      line.linkedId &&
      dropSet.has(line.linkedId)
    ) {
      draft.editBudgetLineAt(index).linkedId = keepId
    }
  }
  const castingRoles = project.castingRoles ?? []
  if (castingRoles.some((role) => dropSet.has(role.elementId))) {
    const hasKeep = castingRoles.some((role) => role.elementId === keepId)
    const nextRoles: CastingRoleBrief[] = []
    let adopted = false
    for (const role of castingRoles) {
      if (!dropSet.has(role.elementId)) {
        nextRoles.push({ ...role })
      } else if (!hasKeep && !adopted) {
        nextRoles.push({ ...role, elementId: keepId })
        adopted = true
      }
    }
    draft.replaceCastingRoles(nextRoles)
  }
  const castingConsiderations = project.castingConsiderations ?? []
  if (castingConsiderations.some((item) => dropSet.has(item.elementId))) {
    const seenKeep = new Set(
      castingConsiderations.filter((item) => item.elementId === keepId).map((item) => item.candidateId),
    )
    const nextConsiderations: CastingConsideration[] = []
    for (const item of castingConsiderations) {
      if (!dropSet.has(item.elementId)) {
        nextConsiderations.push(item)
      } else if (!seenKeep.has(item.candidateId)) {
        seenKeep.add(item.candidateId)
        nextConsiderations.push({
          ...item,
          elementId: keepId,
          auditionTapes: cloneAuditionTapes(item.auditionTapes),
        })
      }
    }
    draft.replaceCastingConsiderations(nextConsiderations)
  }
  if (project.pipeline) {
    const hasDroppedAsset = project.pipeline.assets.some((entry) => dropSet.has(entry.elementId))
    const hasDroppedShotRef = project.pipeline.shots.some((shot) =>
      shot.assetElementIds.some((id) => dropSet.has(id)),
    )
    if (hasDroppedAsset || hasDroppedShotRef) {
      const next = clonePipeline(project.pipeline)
      if (hasDroppedAsset) {
        const hasKeep = next.assets.some((entry) => entry.elementId === keepId)
        const kept: AssetPipelineEntry[] = []
        let adopted = false
        for (const entry of next.assets) {
          if (!dropSet.has(entry.elementId)) {
            kept.push(entry)
          } else if (!hasKeep && !adopted) {
            kept.push({ ...entry, elementId: keepId })
            adopted = true
          }
        }
        next.assets = kept
      }
      if (hasDroppedShotRef) {
        next.shots = next.shots.map((shot) =>
          shot.assetElementIds.some((id) => dropSet.has(id))
            ? { ...shot, assetElementIds: uniqueInOrder(shot.assetElementIds.map((id) => (dropSet.has(id) ? keepId : id))) }
            : shot,
        )
      }
      project.pipeline = next
    }
  }
}

function forgetElement(draft: Draft, elementId: Id) {
  const project = draft.project
  for (let index = 0; index < project.scenes.length; index += 1) {
    const scene = project.scenes[index]!
    const touched =
      scene.elementIds.includes(elementId) || scene.highlights.some((highlight) => highlight.elementId === elementId)
    if (!touched) continue
    const editable = draft.editSceneAt(index)
    editable.elementIds = editable.elementIds.filter((id) => id !== elementId)
    editable.highlights = editable.highlights.filter((highlight) => highlight.elementId !== elementId)
  }
  if (project.contacts.some((ref) => ref.castElementId === elementId)) {
    for (const ref of draft.cloneContacts()) {
      if (ref.castElementId === elementId) delete ref.castElementId
    }
  }
  for (let index = 0; index < project.schedules.length; index += 1) {
    const schedule = project.schedules[index]!
    const touchedStrips = schedule.strips.some((strip) => strip.kind === 'manual' && strip.castIds.includes(elementId))
    const touchedDood = Boolean(schedule.dood?.overrides?.some((entry) => entry.elementId === elementId))
    if (!touchedStrips && !touchedDood) continue
    const editable = draft.editScheduleAt(index)
    if (touchedStrips) {
      editable.strips = editable.strips.map((strip) =>
        strip.kind === 'manual' && strip.castIds.includes(elementId)
          ? { ...strip, castIds: strip.castIds.filter((id) => id !== elementId) }
          : strip,
      )
    }
    if (touchedDood && editable.dood?.overrides) {
      const kept = editable.dood.overrides.filter((entry) => entry.elementId !== elementId)
      const normalized = normalizeDoodConfig({ ...editable.dood, overrides: kept })
      writeOptional(editable, 'dood', normalized)
    }
  }
  const characterBoards = project.moodBoards ?? []
  for (let index = 0; index < characterBoards.length; index += 1) {
    const board = characterBoards[index]!
    if (board.scope !== 'character' || board.targetId !== elementId) continue
    delete draft.editMoodBoardAt(index).targetId
  }
  if (project.continuity?.some((entry) => entry.elementId === elementId)) {
    draft.replaceContinuity(project.continuity.filter((entry) => entry.elementId !== elementId))
  }
  const budgetLines = project.budget ?? []
  for (let index = 0; index < budgetLines.length; index += 1) {
    const line = budgetLines[index]!
    if (
      (line.linkedKind === 'cast-work-days' || line.linkedKind === 'cast-hold-days') &&
      line.linkedId === elementId
    ) {
      delete draft.editBudgetLineAt(index).linkedId
    }
  }
  if (project.castingRoles?.some((role) => role.elementId === elementId)) {
    draft.replaceCastingRoles(project.castingRoles.filter((role) => role.elementId !== elementId))
  }
  if (project.castingConsiderations?.some((item) => item.elementId === elementId)) {
    draft.replaceCastingConsiderations(
      project.castingConsiderations.filter((item) => item.elementId !== elementId),
    )
  }
  if (project.pipeline) {
    const hasAsset = project.pipeline.assets.some((entry) => entry.elementId === elementId)
    const hasShotRef = project.pipeline.shots.some((shot) => shot.assetElementIds.includes(elementId))
    if (hasAsset || hasShotRef) {
      const next = clonePipeline(project.pipeline)
      next.assets = next.assets.filter((entry) => entry.elementId !== elementId)
      next.shots = next.shots.map((shot) =>
        shot.assetElementIds.includes(elementId)
          ? { ...shot, assetElementIds: shot.assetElementIds.filter((id) => id !== elementId) }
          : shot,
      )
      project.pipeline = next
    }
  }
}

function clonePipeline(pipeline: AnimationPipeline): AnimationPipeline {
  return {
    ...pipeline,
    assetStages: pipeline.assetStages.map((stage) => ({ ...stage })),
    shotStages: pipeline.shotStages.map((stage) => ({ ...stage })),
    assets: pipeline.assets.map((asset) => ({
      ...asset,
      tasks: asset.tasks.map((task) => ({ ...task })),
    })),
    shots: pipeline.shots.map((shot) => ({
      ...shot,
      assetElementIds: shot.assetElementIds.slice(),
      tasks: shot.tasks.map((task) => ({ ...task })),
    })),
  }
}

function cloneAuditionTapes(tapes: readonly CastingAuditionTape[]): CastingAuditionTape[] {
  return tapes.map((tape) => ({
    ...tape,
    label: tape.label.trim(),
    ...(tape.timecodeNotes
      ? { timecodeNotes: tape.timecodeNotes.map((note) => ({ ...note })) }
      : {}),
  }))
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
  if (source.unit !== undefined) copy.unit = source.unit
  if (source.nonShootDays !== undefined) copy.nonShootDays = source.nonShootDays.map((day) => ({ ...day }))
  if (source.geoBoard !== undefined) copy.geoBoard = remapGeoBoard(source.geoBoard, ids)
  if (source.dood !== undefined) {
    const remapped = remapDoodConfig(source.dood, idMap)
    if (remapped) copy.dood = remapped
  }
  return copy
}

function cloneDoodConfig(config: DoodConfig): DoodConfig {
  return {
    ...(config.autoDropThreshold !== undefined ? { autoDropThreshold: config.autoDropThreshold } : {}),
    ...(config.overrides ? { overrides: config.overrides.map((entry) => ({ ...entry })) } : {}),
  }
}

function normalizeDoodConfig(config: DoodConfig | null | undefined): DoodConfig | null | undefined {
  if (config === undefined) return undefined
  if (config === null) return null
  const threshold =
    config.autoDropThreshold !== undefined && config.autoDropThreshold >= 1
      ? Math.floor(config.autoDropThreshold)
      : undefined
  let overrides: DoodOverride[] | undefined
  if (config.overrides && config.overrides.length > 0) {
    const dedup = new Map<string, DoodOverride>()
    for (const entry of config.overrides) {
      const dayId = entry.dayId.trim()
      if (!dayId) continue
      const key = `${entry.elementId}\0${dayId}`
      dedup.delete(key)
      dedup.set(key, { elementId: entry.elementId, dayId, code: entry.code })
    }
    if (dedup.size > 0) overrides = [...dedup.values()]
  }
  if (threshold === undefined && !overrides) return null
  return {
    ...(threshold !== undefined ? { autoDropThreshold: threshold } : {}),
    ...(overrides ? { overrides } : {}),
  }
}

function remapDoodConfig(config: DoodConfig, stripIdMap: Map<string, string>): DoodConfig | undefined {
  const overrides = config.overrides?.map((entry) => ({
    ...entry,
    dayId: stripIdMap.get(entry.dayId) ?? entry.dayId,
  }))
  const normalized = normalizeDoodConfig({
    ...(config.autoDropThreshold !== undefined ? { autoDropThreshold: config.autoDropThreshold } : {}),
    ...(overrides ? { overrides } : {}),
  })
  return normalized ?? undefined
}

function cloneGeoBoard(board: GeoBoard): GeoBoard {
  return {
    width: board.width,
    height: board.height,
    nodes: board.nodes.map((node) => ({
      ...node,
      ...(node.sceneIds ? { sceneIds: node.sceneIds.slice() } : {}),
    })),
    links: board.links.map((link) => ({ ...link })),
    ...(board.teams
      ? {
          teams: board.teams.map((team) => ({
            ...team,
            nodes: team.nodes.map((node) => ({
              ...node,
              ...(node.sceneIds ? { sceneIds: node.sceneIds.slice() } : {}),
            })),
            links: team.links.map((link) => ({ ...link })),
          })),
        }
      : {}),
    ...(board.activeTeamId ? { activeTeamId: board.activeTeamId } : {}),
  }
}

function remapGeoBoard(board: GeoBoard, ids: () => string): GeoBoard {
  const remapGraph = (nodes: GeoBoard['nodes'], links: GeoBoard['links']) => {
    const nodeMap = new Map(nodes.map((node) => [node.id, ids()]))
    return {
      nodes: nodes.map((node) => ({
        ...node,
        id: nodeMap.get(node.id) ?? ids(),
        ...(node.sceneIds ? { sceneIds: node.sceneIds.slice() } : {}),
      })),
      links: links.map((link) => ({
        ...link,
        id: ids(),
        fromId: nodeMap.get(link.fromId) ?? link.fromId,
        toId: nodeMap.get(link.toId) ?? link.toId,
      })),
    }
  }
  const top = remapGraph(board.nodes, board.links)
  if (!board.teams) {
    return {
      width: board.width,
      height: board.height,
      nodes: top.nodes,
      links: top.links,
    }
  }
  const teamIdMap = new Map(board.teams.map((team) => [team.id, ids()]))
  const teams = board.teams.map((team) => {
    const mapped = remapGraph(team.nodes, team.links)
    return {
      ...team,
      id: teamIdMap.get(team.id) ?? ids(),
      nodes: mapped.nodes,
      links: mapped.links,
    }
  })
  const activeTeamId = board.activeTeamId ? teamIdMap.get(board.activeTeamId) : undefined
  const activeTeam = teams.find((team) => team.id === activeTeamId) ?? teams[0]
  return {
    width: activeTeam?.width ?? board.width,
    height: activeTeam?.height ?? board.height,
    nodes: activeTeam ? activeTeam.nodes.map((node) => ({ ...node, ...(node.sceneIds ? { sceneIds: node.sceneIds.slice() } : {}) })) : top.nodes,
    links: activeTeam ? activeTeam.links.map((link) => ({ ...link })) : top.links,
    teams,
    ...(activeTeam ? { activeTeamId: activeTeam.id } : {}),
  }
}

function remapStrip(strip: Strip, idMap: Map<string, string>): Strip {
  const id = idMap.get(strip.id)
  if (!id) throw new ApplyError('Missing strip id.')
  if (strip.kind === 'scene') {
    return { ...strip, id, dayId: remapDay(strip.dayId, idMap) }
  }
  if (strip.kind === 'manual') {
    return { ...strip, id, dayId: remapDay(strip.dayId, idMap), castIds: strip.castIds.slice() }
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

function requireIndex<T extends { id: Id }>(items: T[], id: Id, label: string): number {
  const index = items.findIndex((item) => item.id === id)
  if (index < 0) throw new ApplyError(`No ${label} with id ${id}.`)
  return index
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

function normalizeDates(dates: string[] | null | undefined): string[] | null | undefined {
  if (dates === undefined || dates === null) return dates
  return [...new Set(dates)].sort()
}

function normalizeNonShootDays(days: NonShootDay[] | null | undefined): NonShootDay[] | null | undefined {
  if (days === undefined || days === null) return days
  const byDate = new Map<string, NonShootDay>()
  for (const day of days) {
    const label = day.label?.trim()
    byDate.set(day.date, label ? { date: day.date, kind: day.kind, label } : { date: day.date, kind: day.kind })
  }
  return [...byDate.values()].sort((left, right) => left.date.localeCompare(right.date))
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

function activeEpisodeIdForMutation(project: Project): Id | undefined {
  const episodes = project.episodes
  if (!episodes || episodes.length === 0) return undefined
  if (project.activeEpisodeId && episodes.some((episode) => episode.id === project.activeEpisodeId)) {
    return project.activeEpisodeId
  }
  return episodes[0]?.id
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

function assertBudgetLink(
  project: Project,
  linkedKind: BudgetLine['linkedKind'],
  linkedId: Id | undefined,
) {
  if (!linkedId) return
  if (linkedKind === 'location-days') {
    requireById(project.locations, linkedId, 'location')
  } else if (linkedKind === 'cast-work-days' || linkedKind === 'cast-hold-days') {
    requireById(project.elements, linkedId, 'element')
  }
}

function assertPrevisSequenceIntegrity(
  tracks: PrevisSequence['tracks'],
  clips: PrevisSequence['clips'],
  markers: PrevisSequence['markers'],
) {
  if (tracks.length === 0) throw new ApplyError('A pre-vis sequence must have at least one track.')
  assertUnique(
    tracks.map((track) => track.id),
    'Two pre-vis tracks share an id.',
  )
  assertUnique(
    clips.map((clip) => clip.id),
    'Two pre-vis clips share an id.',
  )
  assertUnique(
    markers.map((marker) => marker.id),
    'Two pre-vis markers share an id.',
  )
  const trackIds = new Set(tracks.map((track) => track.id))
  for (const clip of clips) {
    if (!trackIds.has(clip.trackId)) {
      throw new ApplyError(`Pre-vis clip ${clip.id} references missing track ${clip.trackId}.`)
    }
  }
}

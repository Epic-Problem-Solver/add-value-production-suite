import { z } from 'zod'
import { FORMAT_VERSION } from './defaults'
import {
  actorStances,
  animaticAudioKinds,
  aspectRatios,
  bannerTypes,
  budgetCategories,
  budgetLinkKinds,
  budgetUnits,
  calendarEventKinds,
  cameraMoveEasings,
  cameraRigKinds,
  castingNoteAuthors,
  castingRoleTypes,
  castingStages,
  castingUnionStatuses,
  castTiers,
  doodCodes,
  elementSources,
  elementStatuses,
  episodeStatuses,
  fieldIdeaKinds,
  floorPlanItemKinds,
  floorPlanUnits,
  gearOwnerships,
  geoBorderColors,
  geoBubbleColors,
  geoNodeKinds,
  geoNodeSizes,
  importIssueKinds,
  intExts,
  lightColorTemps,
  lightFixtureKinds,
  moduleKeys,
  moodBoardItemKinds,
  moodBoardNoteColors,
  moodBoardScopes,
  nonShootDayKinds,
  pipelineAssetTypes,
  pipelineDisciplines,
  pipelineStatuses,
  prepStatuses,
  previsClipFits,
  previsClipKinds,
  previsClipRotations,
  previsFramerates,
  previsResolutions,
  previsTrackKinds,
  previsTransitionTypes,
  productionFormats,
  projectPresetIds,
  propShapeKinds,
  revisionColors,
  storyTagColors,
  scriptSources,
  shareModes,
  shotComplexities,
  shotDesignerColors,
  taskStatuses,
  type Project,
  type Strip,
} from './types'

const id = z.string().min(1)
const text = z.string().refine((value) => value.trim().length > 0, 'Text is empty.')
const tokenName = z.string().min(1).refine((value) => !/[#\s]/.test(value), 'Color must be a token name.')
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD.')

const nonShootDaySchema = z.strictObject({
  date: isoDate,
  kind: z.enum(nonShootDayKinds),
  label: z.string().optional(),
})

const doodOverrideSchema = z.strictObject({
  elementId: id,
  dayId: text,
  code: z.union([z.enum(doodCodes), z.literal('')]),
})

const doodConfigSchema = z.strictObject({
  autoDropThreshold: z.number().int().min(1).max(365).optional(),
  overrides: z.array(doodOverrideSchema).optional(),
})

const geoNodeSchema = z.strictObject({
  id,
  kind: z.enum(geoNodeKinds),
  label: text,
  x: z.number().finite(),
  y: z.number().finite(),
  locationId: id.optional(),
  sceneIds: z.array(id).optional(),
  sceneLabel: z.string().optional(),
  note: z.string().optional(),
  color: z.enum(geoBubbleColors),
  borderColor: z.enum(geoBorderColors).optional(),
  size: z.enum(geoNodeSizes).optional(),
})

const geoLinkSchema = z.strictObject({
  id,
  fromId: id,
  toId: id,
  travelMinutes: z.number().finite().nonnegative().optional(),
  label: z.string().optional(),
})

function checkGeoGraph(
  nodes: readonly { id: string }[],
  links: readonly { id: string; fromId: string; toId: string }[],
  ctx: z.RefinementCtx,
  prefix: (string | number)[],
) {
  const nodeIds = new Set<string>()
  nodes.forEach((node, index) => {
    if (nodeIds.has(node.id)) {
      ctx.addIssue({ code: 'custom', message: `Duplicate geo node id ${node.id}.`, path: [...prefix, 'nodes', index, 'id'] })
    }
    nodeIds.add(node.id)
  })
  const linkIds = new Set<string>()
  links.forEach((link, index) => {
    if (linkIds.has(link.id)) {
      ctx.addIssue({ code: 'custom', message: `Duplicate geo link id ${link.id}.`, path: [...prefix, 'links', index, 'id'] })
    }
    linkIds.add(link.id)
    if (!nodeIds.has(link.fromId)) {
      ctx.addIssue({
        code: 'custom',
        message: `Geo link ${link.id} names a missing start node.`,
        path: [...prefix, 'links', index, 'fromId'],
      })
    }
    if (!nodeIds.has(link.toId)) {
      ctx.addIssue({
        code: 'custom',
        message: `Geo link ${link.id} names a missing end node.`,
        path: [...prefix, 'links', index, 'toId'],
      })
    }
    if (link.fromId === link.toId) {
      ctx.addIssue({
        code: 'custom',
        message: `Geo link ${link.id} connects a node to itself.`,
        path: [...prefix, 'links', index, 'toId'],
      })
    }
  })
}

const geoTeamSchema = z
  .strictObject({
    id,
    name: text,
    locationGroup: z.string().optional(),
    width: z.number().finite().positive(),
    height: z.number().finite().positive(),
    nodes: z.array(geoNodeSchema),
    links: z.array(geoLinkSchema),
  })
  .superRefine((team, ctx) => {
    checkGeoGraph(team.nodes, team.links, ctx, [])
  })

const geoBoardSchema = z
  .strictObject({
    width: z.number().finite().positive(),
    height: z.number().finite().positive(),
    nodes: z.array(geoNodeSchema),
    links: z.array(geoLinkSchema),
    teams: z.array(geoTeamSchema).min(1).optional(),
    activeTeamId: id.optional(),
  })
  .superRefine((board, ctx) => {
    checkGeoGraph(board.nodes, board.links, ctx, [])
    if (board.teams) {
      const teamIds = new Set<string>()
      board.teams.forEach((team, index) => {
        if (teamIds.has(team.id)) {
          ctx.addIssue({ code: 'custom', message: `Duplicate geo team id ${team.id}.`, path: ['teams', index, 'id'] })
        }
        teamIds.add(team.id)
      })
      if (board.activeTeamId && !teamIds.has(board.activeTeamId)) {
        ctx.addIssue({
          code: 'custom',
          message: 'activeTeamId does not match a geo team.',
          path: ['activeTeamId'],
        })
      }
    }
  })

const highlightSchema = z.strictObject({
  elementId: id,
  quote: text,
  occurrence: z.number().int().positive(),
  lost: z.boolean().optional(),
})

const sceneSchema = z.strictObject({
  id,
  episodeId: id.optional(),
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
  storyTagIds: z.array(id).optional(),
  elementIds: z.array(id),
  highlights: z.array(highlightSchema),
})

const storyTagSchema = z.strictObject({
  id,
  name: text,
  color: z.enum(storyTagColors),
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
  castTier: z.enum(castTiers).optional(),
  episodeGuarantee: z.number().int().nonnegative().optional(),
  notes: z.string(),
  photo: id.optional(),
  prepStatus: z.enum(prepStatuses).optional(),
  vendor: z.string().optional(),
  vendorContactId: id.optional(),
  blackoutDates: z.array(isoDate).optional(),
  source: z.enum(elementSources),
  status: z.enum(elementStatuses),
})

const continuityEntrySchema = z.strictObject({
  id,
  elementId: id,
  episodeId: id.optional(),
  storyDay: text,
  lookLabel: z.string(),
  wardrobe: z.string(),
  hairMakeup: z.string(),
  notes: z.string(),
  photos: z.array(id),
})

const calendarEventSchema = z
  .strictObject({
    id,
    date: isoDate,
    endDate: isoDate.optional(),
    kind: z.enum(calendarEventKinds),
    title: text,
    notes: z.string(),
    locationId: id.optional(),
  })
  .refine((event) => !event.endDate || event.endDate >= event.date, 'End date is before start date.')

const prepTaskSubtaskSchema = z.strictObject({
  id,
  title: text,
  done: z.boolean(),
})

const prepTaskSchema = z.strictObject({
  id,
  title: text,
  department: z.string(),
  dueDate: isoDate.optional(),
  done: z.boolean(),
  status: z.enum(taskStatuses).optional(),
  assigneeContactId: id.optional(),
  assigneeName: z.string().optional(),
  subtasks: z.array(prepTaskSubtaskSchema).optional(),
  notes: z.string(),
})

const budgetLineSchema = z.strictObject({
  id,
  category: z.enum(budgetCategories),
  description: text,
  rate: z.number().finite().nonnegative(),
  quantity: z.number().finite().nonnegative(),
  unit: z.enum(budgetUnits),
  linkedKind: z.enum(budgetLinkKinds).optional(),
  linkedId: id.optional(),
  actual: z.number().finite().nonnegative().optional(),
  notes: z.string(),
})

const dailyProductionReportSchema = z.strictObject({
  id,
  dayId: id,
  scheduleId: id,
  date: z.string().optional(),
  crewCall: z.string().optional(),
  firstShot: z.string().optional(),
  mealIn: z.string().optional(),
  mealOut: z.string().optional(),
  secondMealIn: z.string().optional(),
  secondMealOut: z.string().optional(),
  cameraWrap: z.string().optional(),
  completedSceneIds: z.array(id),
  completedShotIds: z.array(id),
  delays: z.string(),
  notes: z.string(),
})

const takeLogSchema = z.strictObject({
  id,
  sceneId: id.optional(),
  sceneNumber: z.string(),
  shotNumber: z.string(),
  takeNumber: z.string(),
  circled: z.boolean(),
  lens: z.string(),
  cameraRoll: z.string(),
  soundRoll: z.string(),
  durationSec: z.number().finite().nonnegative().optional(),
  continuityNotes: z.string(),
  photo: id.optional(),
})

const gearItemSchema = z.strictObject({
  id,
  name: text,
  department: z.string(),
  ownership: z.enum(gearOwnerships),
  vendor: z.string().optional(),
  quantity: z.number().int().positive(),
  dayIds: z.array(id),
  packed: z.boolean(),
  returned: z.boolean(),
  notes: z.string(),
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
  unit: z.string().optional(),
  nonShootDays: z.array(nonShootDaySchema).optional(),
  geoBoard: geoBoardSchema.optional(),
  dood: doodConfigSchema.optional(),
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
  photos: z.array(id).optional(),
  group: z.string().optional(),
  hospital: hospitalSchema.optional(),
  blackoutDates: z.array(isoDate).optional(),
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
  revisionColor: z.enum(revisionColors).optional(),
  revisionRound: z.number().int().min(1).optional(),
  revisionDate: z.string().optional(),
  revisionBaseSnapshotId: id.nullable().optional(),
})

const settingsSchema = z.strictObject({
  paper: z.enum(['letter', 'a4']),
  timeZone: text,
  linesPerPage: z.number().int().positive(),
  dayLengthHours: z.number().positive(),
  eighthsPerDay: z.number().int().positive(),
  moresAndContinueds: z.boolean().optional(),
  sceneContinueds: z.boolean().optional(),
})

const shotSchema = z.strictObject({
  id,
  number: z.string(),
  sceneId: id.optional(),
  description: z.string(),
  size: z.string(),
  angle: z.string(),
  movement: z.string(),
  lens: z.string(),
  equipment: z.string(),
  group: z.string().optional(),
  color: tokenName.optional(),
  notes: z.string(),
  image: id.optional(),
  quote: z.string().optional(),
})

const shotListSchema = z.strictObject({
  id,
  name: text,
  group: z.string().optional(),
  shots: z.array(shotSchema),
})

const animaticAudioTrackSchema = z.strictObject({
  id,
  name: text,
  kind: z.enum(animaticAudioKinds),
  mediaHash: id,
  startSec: z.number().finite().nonnegative(),
  volume: z.number().finite().min(0).max(2),
  muted: z.boolean(),
})

const previsFramerateSchema = z
  .number()
  .refine((value): value is (typeof previsFramerates)[number] => (previsFramerates as readonly number[]).includes(value), {
    message: 'Unsupported frame rate.',
  })

const cameraRectSchema = z.strictObject({
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1),
  w: z.number().finite().min(0.05).max(1),
  h: z.number().finite().min(0.05).max(1),
})

const storyboardCameraMoveSchema = z.strictObject({
  start: cameraRectSchema,
  end: cameraRectSchema,
  easing: z.enum(cameraMoveEasings).optional(),
})

const storyboardFrameSchema = z.strictObject({
  id,
  number: z.string(),
  sceneId: id.optional(),
  title: z.string(),
  notes: z.string(),
  shotSize: z.string().optional(),
  image: id.optional(),
  quote: z.string().optional(),
  durationSec: z.number().finite().positive().optional(),
  cameraMove: storyboardCameraMoveSchema.optional(),
})

const storyboardSchema = z.strictObject({
  id,
  name: text,
  frames: z.array(storyboardFrameSchema),
  aspectRatio: z.enum(aspectRatios).optional(),
  fps: previsFramerateSchema.optional(),
  audioTracks: z.array(animaticAudioTrackSchema).optional(),
})

const paletteSwatchSchema = z.strictObject({
  r: z.number().int().min(0).max(255),
  g: z.number().int().min(0).max(255),
  b: z.number().int().min(0).max(255),
})

const moodBoardItemSchema = z
  .strictObject({
    id,
    kind: z.enum(moodBoardItemKinds).optional(),
    image: z.string(),
    caption: z.string(),
    notes: z.string(),
    palette: z.array(paletteSwatchSchema).optional(),
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
    width: z.number().finite().positive().optional(),
    height: z.number().finite().positive().optional(),
    color: z.enum(moodBoardNoteColors).optional(),
    swatch: paletteSwatchSchema.optional(),
  })
  .superRefine((item, ctx) => {
    const kind = item.kind ?? 'image'
    if (kind === 'image' && item.image.length === 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'Image mood board item requires an image reference.',
        path: ['image'],
      })
    }
  })

const moodBoardSchema = z.strictObject({
  id,
  name: text,
  scope: z.enum(moodBoardScopes),
  targetId: id.optional(),
  notes: z.string(),
  items: z.array(moodBoardItemSchema),
})

const motionWaypointSchema = z.strictObject({
  id,
  x: z.number().finite(),
  y: z.number().finite(),
  t: z.number().finite().min(0).max(1),
  rotation: z.number().finite().optional(),
  label: z.string().optional(),
})

const floorPlanLayersSchema = z.strictObject({
  grid: z.boolean().optional(),
  background: z.boolean().optional(),
  set: z.boolean().optional(),
  props: z.boolean().optional(),
  actors: z.boolean().optional(),
  cameras: z.boolean().optional(),
  fov: z.boolean().optional(),
  lighting: z.boolean().optional(),
  paths: z.boolean().optional(),
  axis180: z.boolean().optional(),
  labels: z.boolean().optional(),
})

const floorPlanItemSchema = z.strictObject({
  id,
  kind: z.enum(floorPlanItemKinds),
  label: z.string(),
  x: z.number().finite(),
  y: z.number().finite(),
  rotation: z.number().finite(),
  lens: z.string().optional(),
  fovDeg: z.number().finite().positive().max(180).optional(),
  fovRange: z.number().finite().positive().max(1200).optional(),
  length: z.number().finite().positive().optional(),
  width: z.number().finite().positive().optional(),
  height: z.number().finite().positive().optional(),
  color: z.enum(shotDesignerColors).optional(),
  shotId: id.optional(),
  shotNumber: z.string().optional(),
  shotSize: z.string().optional(),
  cameraRig: z.enum(cameraRigKinds).optional(),
  trackTargetId: id.optional(),
  followTargetId: id.optional(),
  elementId: id.optional(),
  stance: z.enum(actorStances).optional(),
  lightKind: z.enum(lightFixtureKinds).optional(),
  beamDeg: z.number().finite().positive().max(180).optional(),
  beamRange: z.number().finite().positive().max(1200).optional(),
  colorTemp: z.enum(lightColorTemps).optional(),
  propShape: z.enum(propShapeKinds).optional(),
  swingDir: z.union([z.literal(1), z.literal(-1)]).optional(),
  notes: z.string().optional(),
  path: z.array(motionWaypointSchema).optional(),
  locked: z.boolean().optional(),
})

const floorPlanSnapshotSchema = z.strictObject({
  id,
  name: text,
  createdAt: z.string(),
  items: z.array(floorPlanItemSchema),
})

const floorPlanSchema = z.strictObject({
  id,
  name: text,
  sceneId: id.optional(),
  notes: z.string(),
  width: z.number().finite().positive(),
  height: z.number().finite().positive(),
  items: z.array(floorPlanItemSchema),
  shotListId: id.optional(),
  backgroundImage: id.optional(),
  backgroundOpacity: z.number().finite().min(0.05).max(1).optional(),
  unit: z.enum(floorPlanUnits).optional(),
  gridUnitSize: z.number().finite().positive().optional(),
  durationSec: z.number().finite().positive().max(600).optional(),
  axisActorIds: z.tuple([id, id]).optional(),
  layers: floorPlanLayersSchema.optional(),
  snapshots: z.array(floorPlanSnapshotSchema).optional(),
})
const snapshotSchema = z.strictObject({
  id,
  episodeId: id.optional(),
  fountain: z.string(),
  sceneIds: z.array(id),
  label: text.optional(),
  createdAt: z.string().optional(),
  auto: z.boolean().optional(),
  revisionColor: z.enum(revisionColors).optional(),
  revisionRound: z.number().int().min(1).optional(),
  revisionDate: z.string().optional(),
})
const fieldVoiceMemoSchema = z.strictObject({
  id,
  mediaHash: id,
  label: z.string().optional(),
  durationSec: z.number().finite().min(0).optional(),
  createdAt: z.string(),
})

const fieldIdeaSchema = z.strictObject({
  id,
  kind: z.enum(fieldIdeaKinds),
  title: text,
  text: z.string(),
  sceneId: id.optional(),
  locationId: id.optional(),
  mediaHash: id.optional(),
  voiceMemos: z.array(fieldVoiceMemoSchema).optional(),
  tags: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string().optional(),
})

const fieldIdeaPatchSchema = z
  .strictObject({
    kind: z.enum(fieldIdeaKinds).optional(),
    title: text.optional(),
    text: z.string().optional(),
    sceneId: id.nullable().optional(),
    locationId: id.nullable().optional(),
    mediaHash: id.nullable().optional(),
    voiceMemos: z.array(fieldVoiceMemoSchema).nullable().optional(),
    tags: z.array(z.string()).optional(),
    updatedAt: z.string().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const previsTransitionSchema = z.strictObject({
  type: z.enum(previsTransitionTypes),
  durationSec: z.number().finite().nonnegative().max(30),
})

const previsClipRotationSchema = z.union(
  previsClipRotations.map((deg) => z.literal(deg)) as [
    z.ZodLiteral<0>,
    z.ZodLiteral<90>,
    z.ZodLiteral<180>,
    z.ZodLiteral<270>,
  ],
)

const previsClipVersionSchema = z.strictObject({
  id,
  name: text,
  kind: z.enum(previsClipKinds),
  mediaHash: id.optional(),
  sourceDurationSec: z.number().finite().positive().optional(),
  sourceInSec: z.number().finite().nonnegative(),
  hasAudio: z.boolean().optional(),
  slateText: z.string().optional(),
  storyboardFrameId: id.optional(),
  ideaId: id.optional(),
  camera: z.string().optional(),
  lens: z.string().optional(),
  take: z.string().optional(),
  sourceFps: z.number().finite().positive().max(240).optional(),
  notes: z.string().optional(),
  createdAt: z.string().optional(),
})

const previsTrackSchema = z.strictObject({
  id,
  name: text,
  kind: z.enum(previsTrackKinds),
  muted: z.boolean(),
  solo: z.boolean(),
  locked: z.boolean(),
  syncLock: z.boolean().optional(),
  volume: z.number().finite().min(0).max(2),
  opacity: z.number().finite().min(0).max(1),
})

const previsClipSchema = z.strictObject({
  id,
  trackId: id,
  name: text,
  kind: z.enum(previsClipKinds),
  mediaHash: id.optional(),
  sourceDurationSec: z.number().finite().positive().optional(),
  sourceInSec: z.number().finite().nonnegative(),
  startSec: z.number().finite().nonnegative(),
  durationSec: z.number().finite().positive(),
  sceneId: id.optional(),
  shotNumber: z.string().optional(),
  shotSize: z.string().optional(),
  notes: z.string(),
  slateText: z.string().optional(),
  transitionIn: previsTransitionSchema.optional(),
  transitionOut: previsTransitionSchema.optional(),
  volume: z.number().finite().min(0).max(2).optional(),
  muted: z.boolean().optional(),
  hasAudio: z.boolean().optional(),
  opacity: z.number().finite().min(0).max(1).optional(),
  scale: z.number().finite().positive().max(4).optional(),
  panX: z.number().finite().min(-1).max(1).optional(),
  panY: z.number().finite().min(-1).max(1).optional(),
  fit: z.enum(previsClipFits).optional(),
  rotation: previsClipRotationSchema.optional(),
  flipH: z.boolean().optional(),
  speed: z.number().finite().min(0.1).max(8).optional(),
  freezeFrame: z.boolean().optional(),
  camera: z.string().optional(),
  lens: z.string().optional(),
  take: z.string().optional(),
  sourceFps: z.number().finite().positive().max(240).optional(),
  linkedClipId: id.optional(),
  versions: z.array(previsClipVersionSchema).optional(),
  activeVersionId: id.optional(),
  color: tokenName.optional(),
  storyboardFrameId: id.optional(),
  ideaId: id.optional(),
})

const previsMarkerSchema = z.strictObject({
  id,
  timeSec: z.number().finite().nonnegative(),
  label: text,
  notes: z.string(),
  color: tokenName.optional(),
})

const previsSequenceSchema = z.strictObject({
  id,
  name: text,
  fps: previsFramerateSchema,
  resolution: z.enum(previsResolutions),
  aspectRatio: z.enum(aspectRatios),
  startTimecodeSec: z.number().finite().nonnegative(),
  inSec: z.number().finite().nonnegative().optional(),
  outSec: z.number().finite().nonnegative().optional(),
  tracks: z.array(previsTrackSchema).min(1),
  clips: z.array(previsClipSchema),
  markers: z.array(previsMarkerSchema),
  notes: z.string().optional(),
})

const previsSequencePatchSchema = z
  .strictObject({
    name: text.optional(),
    fps: previsFramerateSchema.optional(),
    resolution: z.enum(previsResolutions).optional(),
    aspectRatio: z.enum(aspectRatios).optional(),
    startTimecodeSec: z.number().finite().nonnegative().optional(),
    inSec: z.number().finite().nonnegative().nullable().optional(),
    outSec: z.number().finite().nonnegative().nullable().optional(),
    tracks: z.array(previsTrackSchema).min(1).optional(),
    clips: z.array(previsClipSchema).optional(),
    markers: z.array(previsMarkerSchema).optional(),
    notes: z.string().nullable().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const castingRankSchema = z.union([z.literal(1), z.literal(2), z.literal(3)])

const castingTapeNoteSchema = z.strictObject({
  id,
  timecode: z.string(),
  author: z.enum(castingNoteAuthors),
  text: text,
})

const castingAuditionTapeSchema = z.strictObject({
  id,
  label: text,
  round: z.string().optional(),
  recordedAt: isoDate.optional(),
  mediaHash: id.optional(),
  url: z.string().optional(),
  rating: z.number().int().min(1).max(5).optional(),
  directorNotes: z.string(),
  castingNotes: z.string(),
  timecodeNotes: z.array(castingTapeNoteSchema).optional(),
})

export const castingCandidateSchema = z.strictObject({
  id,
  name: text,
  headshot: id.optional(),
  gallery: z.array(id).optional(),
  bio: z.string(),
  demoReelUrl: z.string().optional(),
  demoReelMediaHash: id.optional(),
  imdbUrl: z.string().optional(),
  profileUrl: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  location: z.string().optional(),
  localHire: z.boolean().optional(),
  unionStatus: z.enum(castingUnionStatuses).optional(),
  ageRange: z.string().optional(),
  representation: z.string().optional(),
  dayRate: z.number().finite().nonnegative().optional(),
  skills: z.string().optional(),
  sizes: z.string().optional(),
  blackoutDates: z.array(isoDate).optional(),
  directorNotes: z.string(),
  castingNotes: z.string(),
  contactId: id.optional(),
  tags: z.array(z.string()).optional(),
  createdAt: z.string().optional(),
})

const castingCandidatePatchSchema = z
  .strictObject({
    name: text.optional(),
    headshot: id.nullable().optional(),
    gallery: z.array(id).nullable().optional(),
    bio: z.string().optional(),
    demoReelUrl: z.string().nullable().optional(),
    demoReelMediaHash: id.nullable().optional(),
    imdbUrl: z.string().nullable().optional(),
    profileUrl: z.string().nullable().optional(),
    email: z.string().nullable().optional(),
    phone: z.string().nullable().optional(),
    location: z.string().nullable().optional(),
    localHire: z.boolean().nullable().optional(),
    unionStatus: z.enum(castingUnionStatuses).nullable().optional(),
    ageRange: z.string().nullable().optional(),
    representation: z.string().nullable().optional(),
    dayRate: z.number().finite().nonnegative().nullable().optional(),
    skills: z.string().nullable().optional(),
    sizes: z.string().nullable().optional(),
    blackoutDates: z.array(isoDate).nullable().optional(),
    directorNotes: z.string().optional(),
    castingNotes: z.string().optional(),
    contactId: id.nullable().optional(),
    tags: z.array(z.string()).nullable().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const castingConsiderationSchema = z.strictObject({
  id,
  elementId: id,
  candidateId: id,
  stage: z.enum(castingStages),
  rank: castingRankSchema.optional(),
  auditionTapes: z.array(castingAuditionTapeSchema),
  directorNotes: z.string(),
  castingNotes: z.string(),
  chemistryWithIds: z.array(id).optional(),
  updatedAt: z.string().optional(),
})

const castingConsiderationPatchSchema = z
  .strictObject({
    stage: z.enum(castingStages).optional(),
    rank: castingRankSchema.nullable().optional(),
    auditionTapes: z.array(castingAuditionTapeSchema).optional(),
    directorNotes: z.string().optional(),
    castingNotes: z.string().optional(),
    chemistryWithIds: z.array(id).nullable().optional(),
    updatedAt: z.string().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const castingRoleBriefSchema = z.strictObject({
  elementId: id,
  roleType: z.enum(castingRoleTypes).optional(),
  ageRange: z.string().optional(),
  description: z.string(),
  auditionSceneIds: z.array(id).optional(),
  targetDayRate: z.number().finite().nonnegative().optional(),
  bookedCandidateId: id.optional(),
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

const productionBlockSchema = z.strictObject({
  id,
  name: text,
  directorContactId: id.optional(),
  notes: z.string(),
})

const episodeSchema = z.strictObject({
  id,
  code: text,
  title: text,
  seasonNumber: z.number().int().positive().optional(),
  episodeNumber: z.number().int().positive().optional(),
  blockId: id.optional(),
  directorContactId: id.optional(),
  writer: z.string().optional(),
  status: z.enum(episodeStatuses).optional(),
  script: scriptSchema.nullable(),
  notes: z.string(),
})

const pipelineStageDefSchema = z.strictObject({
  id,
  name: text,
  shortLabel: text,
})

const pipelineTaskSchema = z.strictObject({
  stageId: id,
  status: z.enum(pipelineStatuses),
  assigneeContactId: id.optional(),
  notes: z.string().optional(),
  updatedAt: z.string().optional(),
})

const assetPipelineEntrySchema = z.strictObject({
  elementId: id,
  assetType: z.enum(pipelineAssetTypes),
  complexity: z.enum(shotComplexities).optional(),
  tasks: z.array(pipelineTaskSchema),
  notes: z.string(),
})

const pipelineShotSchema = z.strictObject({
  id,
  code: text,
  sequence: text,
  sceneId: id.optional(),
  shotId: id.optional(),
  storyboardFrameId: id.optional(),
  title: z.string(),
  frames: z.number().int().positive().max(1_000_000),
  complexity: z.enum(shotComplexities),
  assetElementIds: z.array(id),
  tasks: z.array(pipelineTaskSchema),
  notes: z.string(),
})

const pipelineShotPatchSchema = z
  .strictObject({
    code: text.optional(),
    sequence: text.optional(),
    sceneId: id.nullable().optional(),
    shotId: id.nullable().optional(),
    storyboardFrameId: id.nullable().optional(),
    title: z.string().optional(),
    frames: z.number().int().positive().max(1_000_000).optional(),
    complexity: z.enum(shotComplexities).optional(),
    assetElementIds: z.array(id).optional(),
    tasks: z.array(pipelineTaskSchema).optional(),
    notes: z.string().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const animationPipelineSchema = z
  .strictObject({
    discipline: z.enum(pipelineDisciplines),
    fps: previsFramerateSchema,
    weeklyQuotaSecPerArtist: z.number().finite().positive().max(10_000),
    artistCount: z.number().int().positive().max(10_000),
    startDate: isoDate.optional(),
    assetStages: z.array(pipelineStageDefSchema).min(1),
    shotStages: z.array(pipelineStageDefSchema).min(1),
    assets: z.array(assetPipelineEntrySchema),
    shots: z.array(pipelineShotSchema),
  })
  .superRefine((pipeline, ctx) => {
    duplicate(
      pipeline.assetStages.map((stage) => stage.id),
      'asset stage id',
      ctx,
      ['assetStages'],
    )
    duplicate(
      pipeline.shotStages.map((stage) => stage.id),
      'shot stage id',
      ctx,
      ['shotStages'],
    )
    duplicate(
      pipeline.assets.map((asset) => asset.elementId),
      'pipeline asset element id',
      ctx,
      ['assets'],
    )
    duplicate(
      pipeline.shots.map((shot) => shot.id),
      'pipeline shot id',
      ctx,
      ['shots'],
    )
  })

const animationPipelineConfigPatchSchema = z
  .strictObject({
    discipline: z.enum(pipelineDisciplines).optional(),
    fps: previsFramerateSchema.optional(),
    weeklyQuotaSecPerArtist: z.number().finite().positive().max(10_000).optional(),
    artistCount: z.number().int().positive().max(10_000).optional(),
    startDate: isoDate.nullable().optional(),
    assetStages: z.array(pipelineStageDefSchema).min(1).optional(),
    shotStages: z.array(pipelineStageDefSchema).min(1).optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const projectWorkspaceSchema = z
  .strictObject({
    preset: z.enum(projectPresetIds),
    format: z.enum(productionFormats),
    show: z.array(z.enum(moduleKeys)).optional(),
    hide: z.array(z.enum(moduleKeys)).optional(),
  })
  .superRefine((workspace, ctx) => {
    if (workspace.show) duplicate(workspace.show, 'shown module', ctx, ['show'])
    if (workspace.hide) duplicate(workspace.hide, 'hidden module', ctx, ['hide'])
  })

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
    workspace: projectWorkspaceSchema.optional(),
    episodes: z.array(episodeSchema).optional(),
    activeEpisodeId: id.optional(),
    blocks: z.array(productionBlockSchema).optional(),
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
    moodBoards: z.array(moodBoardSchema).optional(),
    floorPlans: z.array(floorPlanSchema).optional(),
    continuity: z.array(continuityEntrySchema).optional(),
    calendarEvents: z.array(calendarEventSchema).optional(),
    prepTasks: z.array(prepTaskSchema).optional(),
    budget: z.array(budgetLineSchema).optional(),
    budgetCurrency: text.optional(),
    productionReports: z.array(dailyProductionReportSchema).optional(),
    takeLogs: z.array(takeLogSchema).optional(),
    gearItems: z.array(gearItemSchema).optional(),
    ideas: z.array(fieldIdeaSchema).optional(),
    previsSequences: z.array(previsSequenceSchema).optional(),
    castingRoles: z.array(castingRoleBriefSchema).optional(),
    castingCandidates: z.array(castingCandidateSchema).optional(),
    castingConsiderations: z.array(castingConsiderationSchema).optional(),
    pipeline: animationPipelineSchema.optional(),
    storyTags: z.array(storyTagSchema).optional(),
    snapshots: z.array(snapshotSchema),
    media: z.record(z.string().min(1), mediaRefSchema),
  })
  .superRefine((project, ctx) => {
    duplicate(project.hiddenModules, 'module', ctx, ['hiddenModules'])
    if (project.episodes) {
      duplicate(
        project.episodes.map((episode) => episode.id),
        'episode id',
        ctx,
        ['episodes'],
      )
      if (
        project.activeEpisodeId &&
        !project.episodes.some((episode) => episode.id === project.activeEpisodeId)
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'activeEpisodeId does not match an episode.',
          path: ['activeEpisodeId'],
        })
      }
    }
    if (project.blocks) {
      duplicate(
        project.blocks.map((block) => block.id),
        'block id',
        ctx,
        ['blocks'],
      )
    }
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
    duplicate(
      project.snapshots.map((snapshot) => snapshot.id),
      'snapshot id',
      ctx,
      ['snapshots'],
    )
    duplicate(
      project.shotLists.map((list) => list.id),
      'shot list id',
      ctx,
      ['shotLists'],
    )
    project.shotLists.forEach((list, index) => {
      duplicate(
        list.shots.map((shot) => shot.id),
        'shot id',
        ctx,
        ['shotLists', index, 'shots'],
      )
    })
    duplicate(
      project.storyboards.map((board) => board.id),
      'storyboard id',
      ctx,
      ['storyboards'],
    )
    project.storyboards.forEach((board, index) => {
      duplicate(
        board.frames.map((frame) => frame.id),
        'storyboard frame id',
        ctx,
        ['storyboards', index, 'frames'],
      )
      if (board.audioTracks) {
        duplicate(
          board.audioTracks.map((track) => track.id),
          'animatic audio track id',
          ctx,
          ['storyboards', index, 'audioTracks'],
        )
      }
    })
    const moodBoards = project.moodBoards ?? []
    duplicate(
      moodBoards.map((board) => board.id),
      'mood board id',
      ctx,
      ['moodBoards'],
    )
    moodBoards.forEach((board, index) => {
      duplicate(
        board.items.map((item) => item.id),
        'mood board item id',
        ctx,
        ['moodBoards', index, 'items'],
      )
    })
    const floorPlans = project.floorPlans ?? []
    duplicate(
      floorPlans.map((plan) => plan.id),
      'floor plan id',
      ctx,
      ['floorPlans'],
    )
    floorPlans.forEach((plan, index) => {
      duplicate(
        plan.items.map((item) => item.id),
        'floor plan item id',
        ctx,
        ['floorPlans', index, 'items'],
      )
    })
    const continuity = project.continuity ?? []
    duplicate(
      continuity.map((entry) => entry.id),
      'continuity entry id',
      ctx,
      ['continuity'],
    )
    const calendarEvents = project.calendarEvents ?? []
    duplicate(
      calendarEvents.map((event) => event.id),
      'calendar event id',
      ctx,
      ['calendarEvents'],
    )
    const prepTasks = project.prepTasks ?? []
    duplicate(
      prepTasks.map((task) => task.id),
      'prep task id',
      ctx,
      ['prepTasks'],
    )
    const budget = project.budget ?? []
    duplicate(
      budget.map((line) => line.id),
      'budget line id',
      ctx,
      ['budget'],
    )
    const productionReports = project.productionReports ?? []
    duplicate(
      productionReports.map((report) => report.id),
      'production report id',
      ctx,
      ['productionReports'],
    )
    const takeLogs = project.takeLogs ?? []
    duplicate(
      takeLogs.map((take) => take.id),
      'take log id',
      ctx,
      ['takeLogs'],
    )
    const gearItems = project.gearItems ?? []
    duplicate(
      gearItems.map((item) => item.id),
      'gear item id',
      ctx,
      ['gearItems'],
    )
    const previsSequences = project.previsSequences ?? []
    duplicate(
      previsSequences.map((seq) => seq.id),
      'previs sequence id',
      ctx,
      ['previsSequences'],
    )
    previsSequences.forEach((seq, index) => {
      duplicate(
        seq.tracks.map((track) => track.id),
        'previs track id',
        ctx,
        ['previsSequences', index, 'tracks'],
      )
      duplicate(
        seq.clips.map((clip) => clip.id),
        'previs clip id',
        ctx,
        ['previsSequences', index, 'clips'],
      )
      duplicate(
        seq.markers.map((marker) => marker.id),
        'previs marker id',
        ctx,
        ['previsSequences', index, 'markers'],
      )
      const trackIds = new Set(seq.tracks.map((track) => track.id))
      seq.clips.forEach((clip, clipIndex) => {
        if (!trackIds.has(clip.trackId)) {
          ctx.addIssue({
            code: 'custom',
            message: `Previs clip ${clip.id} names a missing track.`,
            path: ['previsSequences', index, 'clips', clipIndex, 'trackId'],
          })
        }
      })
    })
    const castingRoles = project.castingRoles ?? []
    duplicate(
      castingRoles.map((role) => role.elementId),
      'casting role element id',
      ctx,
      ['castingRoles'],
    )
    const castingCandidates = project.castingCandidates ?? []
    duplicate(
      castingCandidates.map((candidate) => candidate.id),
      'casting candidate id',
      ctx,
      ['castingCandidates'],
    )
    const castingConsiderations = project.castingConsiderations ?? []
    duplicate(
      castingConsiderations.map((item) => item.id),
      'casting consideration id',
      ctx,
      ['castingConsiderations'],
    )
    const roleCandidatePairs = new Set<string>()
    castingConsiderations.forEach((item, index) => {
      const key = `${item.elementId}\0${item.candidateId}`
      if (roleCandidatePairs.has(key)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Duplicate casting consideration for role and candidate.',
          path: ['castingConsiderations', index],
        })
      }
      roleCandidatePairs.add(key)
      duplicate(
        item.auditionTapes.map((tape) => tape.id),
        'audition tape id',
        ctx,
        ['castingConsiderations', index, 'auditionTapes'],
      )
    })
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
    episodeId: id.nullable().optional(),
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
    storyTagIds: z.array(id).optional(),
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
    castTier: z.enum(castTiers).nullable().optional(),
    episodeGuarantee: z.number().int().nonnegative().nullable().optional(),
    notes: z.string().optional(),
    photo: id.nullable().optional(),
    prepStatus: z.enum(prepStatuses).nullable().optional(),
    vendor: z.string().nullable().optional(),
    vendorContactId: id.nullable().optional(),
    blackoutDates: z.array(isoDate).nullable().optional(),
    source: z.enum(elementSources).optional(),
    status: z.enum(elementStatuses).optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const continuityEntryPatchSchema = z
  .strictObject({
    elementId: id.optional(),
    episodeId: id.nullable().optional(),
    storyDay: text.optional(),
    lookLabel: z.string().optional(),
    wardrobe: z.string().optional(),
    hairMakeup: z.string().optional(),
    notes: z.string().optional(),
    photos: z.array(id).optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const calendarEventPatchSchema = z
  .strictObject({
    date: isoDate.optional(),
    endDate: isoDate.nullable().optional(),
    kind: z.enum(calendarEventKinds).optional(),
    title: text.optional(),
    notes: z.string().optional(),
    locationId: id.nullable().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const prepTaskPatchSchema = z
  .strictObject({
    title: text.optional(),
    department: z.string().optional(),
    dueDate: isoDate.nullable().optional(),
    done: z.boolean().optional(),
    status: z.enum(taskStatuses).optional(),
    assigneeContactId: id.nullable().optional(),
    assigneeName: z.string().nullable().optional(),
    subtasks: z.array(prepTaskSubtaskSchema).optional(),
    notes: z.string().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const budgetLinePatchSchema = z
  .strictObject({
    category: z.enum(budgetCategories).optional(),
    description: text.optional(),
    rate: z.number().finite().nonnegative().optional(),
    quantity: z.number().finite().nonnegative().optional(),
    unit: z.enum(budgetUnits).optional(),
    linkedKind: z.enum(budgetLinkKinds).nullable().optional(),
    linkedId: id.nullable().optional(),
    actual: z.number().finite().nonnegative().nullable().optional(),
    notes: z.string().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const dailyProductionReportPatchSchema = z
  .strictObject({
    dayId: id.optional(),
    scheduleId: id.optional(),
    date: z.string().nullable().optional(),
    crewCall: z.string().nullable().optional(),
    firstShot: z.string().nullable().optional(),
    mealIn: z.string().nullable().optional(),
    mealOut: z.string().nullable().optional(),
    secondMealIn: z.string().nullable().optional(),
    secondMealOut: z.string().nullable().optional(),
    cameraWrap: z.string().nullable().optional(),
    completedSceneIds: z.array(id).optional(),
    completedShotIds: z.array(id).optional(),
    delays: z.string().optional(),
    notes: z.string().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const takeLogPatchSchema = z
  .strictObject({
    sceneId: id.nullable().optional(),
    sceneNumber: z.string().optional(),
    shotNumber: z.string().optional(),
    takeNumber: z.string().optional(),
    circled: z.boolean().optional(),
    lens: z.string().optional(),
    cameraRoll: z.string().optional(),
    soundRoll: z.string().optional(),
    durationSec: z.number().finite().nonnegative().nullable().optional(),
    continuityNotes: z.string().optional(),
    photo: id.nullable().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const gearItemPatchSchema = z
  .strictObject({
    name: text.optional(),
    department: z.string().optional(),
    ownership: z.enum(gearOwnerships).optional(),
    vendor: z.string().nullable().optional(),
    quantity: z.number().int().positive().optional(),
    dayIds: z.array(id).optional(),
    packed: z.boolean().optional(),
    returned: z.boolean().optional(),
    notes: z.string().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const schedulePatchSchema = z
  .strictObject({
    name: text.optional(),
    startDate: z.string().nullable().optional(),
    unit: z.string().nullable().optional(),
    nonShootDays: z.array(nonShootDaySchema).nullable().optional(),
    geoBoard: geoBoardSchema.nullable().optional(),
    dood: doodConfigSchema.nullable().optional(),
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
    photos: z.array(id).nullable().optional(),
    group: z.string().nullable().optional(),
    hospital: hospitalSchema.nullable().optional(),
    blackoutDates: z.array(isoDate).nullable().optional(),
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

const shotListPatchSchema = z
  .strictObject({
    name: text.optional(),
    group: z.string().nullable().optional(),
    shots: z.array(shotSchema).optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const storyboardPatchSchema = z
  .strictObject({
    name: text.optional(),
    frames: z.array(storyboardFrameSchema).optional(),
    aspectRatio: z.enum(aspectRatios).nullable().optional(),
    fps: previsFramerateSchema.nullable().optional(),
    audioTracks: z.array(animaticAudioTrackSchema).nullable().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const moodBoardPatchSchema = z
  .strictObject({
    name: text.optional(),
    scope: z.enum(moodBoardScopes).optional(),
    targetId: id.nullable().optional(),
    notes: z.string().optional(),
    items: z.array(moodBoardItemSchema).optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const floorPlanPatchSchema = z
  .strictObject({
    name: text.optional(),
    sceneId: id.nullable().optional(),
    notes: z.string().optional(),
    width: z.number().finite().positive().optional(),
    height: z.number().finite().positive().optional(),
    items: z.array(floorPlanItemSchema).optional(),
    shotListId: id.nullable().optional(),
    backgroundImage: id.nullable().optional(),
    backgroundOpacity: z.number().finite().min(0.05).max(1).nullable().optional(),
    unit: z.enum(floorPlanUnits).nullable().optional(),
    gridUnitSize: z.number().finite().positive().nullable().optional(),
    durationSec: z.number().finite().positive().max(600).nullable().optional(),
    axisActorIds: z.tuple([id, id]).nullable().optional(),
    layers: floorPlanLayersSchema.nullable().optional(),
    snapshots: z.array(floorPlanSnapshotSchema).nullable().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const settingsPatchSchema = z
  .strictObject({
    paper: z.enum(['letter', 'a4']).optional(),
    timeZone: text.optional(),
    linesPerPage: z.number().int().positive().optional(),
    dayLengthHours: z.number().positive().optional(),
    eighthsPerDay: z.number().int().positive().optional(),
    moresAndContinueds: z.boolean().optional(),
    sceneContinueds: z.boolean().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const tagSchema = {
  sceneId: id,
  elementId: id,
  quote: text,
  occurrence: z.number().int().positive(),
}

const productionBlockPatchSchema = z
  .strictObject({
    name: text.optional(),
    directorContactId: id.nullable().optional(),
    notes: z.string().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const episodePatchSchema = z
  .strictObject({
    code: text.optional(),
    title: text.optional(),
    seasonNumber: z.number().int().positive().nullable().optional(),
    episodeNumber: z.number().int().positive().nullable().optional(),
    blockId: id.nullable().optional(),
    directorContactId: id.nullable().optional(),
    writer: z.string().nullable().optional(),
    status: z.enum(episodeStatuses).nullable().optional(),
    notes: z.string().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'Patch is empty.')

const atomicCommandOptions = [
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
  z.strictObject({
    type: z.literal('set-workspace'),
    workspace: projectWorkspaceSchema,
  }),
  z.strictObject({ type: z.literal('set-settings'), settings: settingsPatchSchema }),
  z.strictObject({
    type: z.literal('set-script'),
    script: scriptSchema.nullable(),
    scenes: z.array(sceneSchema).optional(),
  }),
  z.strictObject({ type: z.literal('set-script-locked'), locked: z.boolean() }),
  z
    .strictObject({
      type: z.literal('set-script-revision'),
      revisionColor: z.enum(revisionColors).nullable().optional(),
      revisionRound: z.number().int().min(1).nullable().optional(),
      revisionDate: z.string().nullable().optional(),
      revisionBaseSnapshotId: id.nullable().optional(),
    })
    .refine(
      (command) =>
        command.revisionColor !== undefined ||
        command.revisionRound !== undefined ||
        command.revisionDate !== undefined ||
        command.revisionBaseSnapshotId !== undefined,
      'Patch is empty.',
    ),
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
  z.strictObject({ type: z.literal('add-snapshot'), snapshot: snapshotSchema }),
  z.strictObject({ type: z.literal('remove-snapshot'), snapshotId: id }),
  z.strictObject({ type: z.literal('add-media'), hash: id, media: mediaRefSchema }),
  z.strictObject({ type: z.literal('add-shot-list'), shotList: shotListSchema }),
  z.strictObject({ type: z.literal('update-shot-list'), shotListId: id, patch: shotListPatchSchema }),
  z.strictObject({ type: z.literal('remove-shot-list'), shotListId: id }),
  z.strictObject({ type: z.literal('add-storyboard'), storyboard: storyboardSchema }),
  z.strictObject({ type: z.literal('update-storyboard'), storyboardId: id, patch: storyboardPatchSchema }),
  z.strictObject({ type: z.literal('remove-storyboard'), storyboardId: id }),
  z.strictObject({ type: z.literal('add-mood-board'), moodBoard: moodBoardSchema }),
  z.strictObject({ type: z.literal('update-mood-board'), moodBoardId: id, patch: moodBoardPatchSchema }),
  z.strictObject({ type: z.literal('remove-mood-board'), moodBoardId: id }),
  z.strictObject({ type: z.literal('add-floor-plan'), floorPlan: floorPlanSchema }),
  z.strictObject({ type: z.literal('update-floor-plan'), floorPlanId: id, patch: floorPlanPatchSchema }),
  z.strictObject({ type: z.literal('remove-floor-plan'), floorPlanId: id }),
  z.strictObject({ type: z.literal('add-continuity'), entry: continuityEntrySchema }),
  z.strictObject({ type: z.literal('update-continuity'), entryId: id, patch: continuityEntryPatchSchema }),
  z.strictObject({ type: z.literal('remove-continuity'), entryId: id }),
  z.strictObject({ type: z.literal('add-calendar-event'), event: calendarEventSchema }),
  z.strictObject({ type: z.literal('update-calendar-event'), eventId: id, patch: calendarEventPatchSchema }),
  z.strictObject({ type: z.literal('remove-calendar-event'), eventId: id }),
  z.strictObject({ type: z.literal('add-prep-task'), task: prepTaskSchema }),
  z.strictObject({ type: z.literal('update-prep-task'), taskId: id, patch: prepTaskPatchSchema }),
  z.strictObject({ type: z.literal('remove-prep-task'), taskId: id }),
  z.strictObject({ type: z.literal('add-budget-line'), line: budgetLineSchema }),
  z.strictObject({ type: z.literal('update-budget-line'), lineId: id, patch: budgetLinePatchSchema }),
  z.strictObject({ type: z.literal('remove-budget-line'), lineId: id }),
  z.strictObject({ type: z.literal('set-budget-currency'), currency: text }),
  z.strictObject({ type: z.literal('add-dpr'), report: dailyProductionReportSchema }),
  z.strictObject({ type: z.literal('update-dpr'), reportId: id, patch: dailyProductionReportPatchSchema }),
  z.strictObject({ type: z.literal('remove-dpr'), reportId: id }),
  z.strictObject({ type: z.literal('add-take-log'), take: takeLogSchema }),
  z.strictObject({ type: z.literal('update-take-log'), takeId: id, patch: takeLogPatchSchema }),
  z.strictObject({ type: z.literal('remove-take-log'), takeId: id }),
  z.strictObject({ type: z.literal('add-gear-item'), item: gearItemSchema }),
  z.strictObject({ type: z.literal('update-gear-item'), itemId: id, patch: gearItemPatchSchema }),
  z.strictObject({ type: z.literal('remove-gear-item'), itemId: id }),
  z.strictObject({ type: z.literal('add-idea'), idea: fieldIdeaSchema }),
  z.strictObject({ type: z.literal('update-idea'), ideaId: id, patch: fieldIdeaPatchSchema }),
  z.strictObject({ type: z.literal('remove-idea'), ideaId: id }),
  z.strictObject({ type: z.literal('add-previs-sequence'), sequence: previsSequenceSchema }),
  z.strictObject({
    type: z.literal('update-previs-sequence'),
    sequenceId: id,
    patch: previsSequencePatchSchema,
  }),
  z.strictObject({ type: z.literal('remove-previs-sequence'), sequenceId: id }),
  z.strictObject({ type: z.literal('upsert-casting-role'), role: castingRoleBriefSchema }),
  z.strictObject({ type: z.literal('add-casting-candidate'), candidate: castingCandidateSchema }),
  z.strictObject({
    type: z.literal('update-casting-candidate'),
    candidateId: id,
    patch: castingCandidatePatchSchema,
  }),
  z.strictObject({ type: z.literal('remove-casting-candidate'), candidateId: id }),
  z.strictObject({
    type: z.literal('add-casting-consideration'),
    consideration: castingConsiderationSchema,
  }),
  z.strictObject({
    type: z.literal('update-casting-consideration'),
    considerationId: id,
    patch: castingConsiderationPatchSchema,
  }),
  z.strictObject({ type: z.literal('remove-casting-consideration'), considerationId: id }),
  z.strictObject({
    type: z.literal('set-casting-rank'),
    elementId: id,
    candidateId: id,
    rank: castingRankSchema.nullable(),
  }),
  z.strictObject({ type: z.literal('add-episode'), episode: episodeSchema }),
  z.strictObject({ type: z.literal('update-episode'), episodeId: id, patch: episodePatchSchema }),
  z.strictObject({ type: z.literal('remove-episode'), episodeId: id }),
  z.strictObject({ type: z.literal('set-active-episode'), episodeId: id }),
  z.strictObject({ type: z.literal('add-block'), block: productionBlockSchema }),
  z.strictObject({ type: z.literal('update-block'), blockId: id, patch: productionBlockPatchSchema }),
  z.strictObject({ type: z.literal('remove-block'), blockId: id }),
  z.strictObject({ type: z.literal('set-pipeline-config'), patch: animationPipelineConfigPatchSchema }),
  z.strictObject({ type: z.literal('upsert-pipeline-asset'), asset: assetPipelineEntrySchema }),
  z.strictObject({ type: z.literal('remove-pipeline-asset'), elementId: id }),
  z.strictObject({ type: z.literal('add-pipeline-shot'), shot: pipelineShotSchema }),
  z.strictObject({ type: z.literal('update-pipeline-shot'), shotId: id, patch: pipelineShotPatchSchema }),
  z.strictObject({ type: z.literal('remove-pipeline-shot'), shotId: id }),
  z.strictObject({ type: z.literal('upsert-story-tag'), tag: storyTagSchema }),
  z.strictObject({ type: z.literal('remove-story-tag'), tagId: id }),
] as const

const atomicCommandSchema = z.discriminatedUnion('type', atomicCommandOptions)

export const commandSchema = z.discriminatedUnion('type', [
  ...atomicCommandOptions,
  z.strictObject({ type: z.literal('batch'), commands: z.array(atomicCommandSchema).min(1) }),
])

export function validate(input: unknown): Project {
  return projectSchema.parse(input)
}

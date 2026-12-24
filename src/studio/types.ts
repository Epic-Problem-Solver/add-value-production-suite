import type { Id } from '../model'

export const studioInventoryKindIds = ['gear', 'props', 'costumes', 'stop-motion'] as const
export type StudioInventoryKindId = (typeof studioInventoryKindIds)[number]

export const studioSectionIds = [
  'projects',
  'inventory',
  'gear',
  'props',
  'costumes',
  'stop-motion',
  'people',
  'legal',
  'identity',
] as const
export type StudioSectionId = (typeof studioSectionIds)[number]

export function isStudioInventoryKind(id: string): id is StudioInventoryKindId {
  return (studioInventoryKindIds as readonly string[]).includes(id)
}

export const studioPresetIds = ['solo', 'production-house', 'stage-rental'] as const
export type StudioPresetId = (typeof studioPresetIds)[number]

export const studioGearStatuses = ['ready', 'out', 'service', 'retired'] as const
export type StudioGearStatus = (typeof studioGearStatuses)[number]

export const studioGearCategories = [
  'camera',
  'lens',
  'lighting',
  'audio',
  'grip',
  'support',
  'media',
  'monitoring',
  'other',
] as const
export type StudioGearCategory = (typeof studioGearCategories)[number]

export const studioPropCategories = [
  'hero',
  'set-dressing',
  'practical',
  'consumable',
  'other',
] as const
export type StudioPropCategory = (typeof studioPropCategories)[number]

export const studioCostumeCategories = [
  'principal',
  'background',
  'stunt',
  'accessory',
  'other',
] as const
export type StudioCostumeCategory = (typeof studioCostumeCategories)[number]

export const studioStopMotionCategories = [
  'character',
  'mouth-preset',
  'face',
  'hands',
  'set-piece',
  'rig',
  'other',
] as const
export type StudioStopMotionCategory = (typeof studioStopMotionCategories)[number]

export const studioLegalKinds = [
  'deal-memo',
  'talent-release',
  'location-release',
  'client-agreement',
  'nda',
  'gear-rental',
] as const
export type StudioLegalKind = (typeof studioLegalKinds)[number]

export const studioLegalStatuses = ['draft', 'sent', 'signed'] as const
export type StudioLegalStatus = (typeof studioLegalStatuses)[number]

export interface StudioProfile {
  name: string
  tagline: string
  logoMediaId?: Id
  address: string
  phone: string
  email: string
  website: string
  taxId: string
  currency: string
  defaultPaymentTerms: string
  legalNotice: string
  preset: StudioPresetId
  hiddenSections: StudioSectionId[]
  onboardingDismissed: boolean
}

export interface StudioGearKit {
  id: Id
  name: string
  caseLabel: string
  dayRate: number
  notes: string
}

export interface StudioGearItem {
  id: Id
  name: string
  category: StudioGearCategory
  kitId?: Id
  serialNumber: string
  replacementValue: number
  dayRate: number
  quantity: number
  status: StudioGearStatus
  photoMediaId?: Id
  notes: string
  maintenanceNotes: string
}

export interface StudioInventoryGroup {
  id: Id
  name: string
  locationLabel: string
  notes: string
}

export interface StudioPropItem {
  id: Id
  name: string
  category: StudioPropCategory
  groupId?: Id
  storage: string
  replacementValue: number
  dayRate: number
  quantity: number
  status: StudioGearStatus
  photoMediaId?: Id
  notes: string
}

export interface StudioCostumeItem {
  id: Id
  name: string
  category: StudioCostumeCategory
  groupId?: Id
  character: string
  size: string
  replacementValue: number
  dayRate: number
  quantity: number
  status: StudioGearStatus
  photoMediaId?: Id
  notes: string
}

export interface StudioStopMotionItem {
  id: Id
  name: string
  category: StudioStopMotionCategory
  groupId?: Id
  character: string
  scale: string
  replacementSet: string
  storage: string
  replacementValue: number
  dayRate: number
  quantity: number
  status: StudioGearStatus
  photoMediaId?: Id
  notes: string
}

export interface StudioCrewMeta {
  contactId: Id
  primaryRole: string
  department: string
  dayRate: number
  kitFee: number
  gearOwned: string
  w9OnFile: boolean
  coiOnFile: boolean
  ndaOnFile: boolean
  unionStatus: string
  dietary: string
  producerNotes: string
}

export interface StudioClient {
  id: Id
  name: string
  company: string
  email: string
  phone: string
  website: string
  brandNotes: string
  tags: string[]
  notes: string
  archived?: boolean
}

export interface StudioLocation {
  id: Id
  name: string
  address: string
  parking: string
  contactName: string
  contactPhone: string
  contactEmail: string
  dayFee: string
  powerNotes: string
  scoutingNotes: string
  tags: string[]
}

export interface StudioLegalClause {
  id: Id
  heading: string
  body: string
}

export interface StudioLegalDoc {
  id: Id
  kind: StudioLegalKind
  title: string
  status: StudioLegalStatus
  updatedAt: string
  projectTitle: string
  partyName: string
  partyRole: string
  partyEmail: string
  partyPhone: string
  effectiveDate: string
  datesSummary: string
  compensation: string
  governingLaw: string
  clauses: StudioLegalClause[]
  specialTerms: string
}

export interface StudioWorkspace {
  formatVersion: 1
  updatedAt: string
  sampleLoaded?: boolean
  profile: StudioProfile
  gearKits: StudioGearKit[]
  gearItems: StudioGearItem[]
  propGroups: StudioInventoryGroup[]
  propItems: StudioPropItem[]
  costumeGroups: StudioInventoryGroup[]
  costumeItems: StudioCostumeItem[]
  stopMotionGroups: StudioInventoryGroup[]
  stopMotionItems: StudioStopMotionItem[]
  crewMeta: Record<Id, StudioCrewMeta>
  clients: StudioClient[]
  locations: StudioLocation[]
  legalDocs: StudioLegalDoc[]
}

export type StudioCommand =
  | { type: 'update-profile'; patch: Partial<StudioProfile> }
  | { type: 'set-preset'; preset: StudioPresetId }
  | { type: 'toggle-section'; section: StudioSectionId; visible: boolean }
  | { type: 'add-gear-kit'; kit: StudioGearKit }
  | { type: 'update-gear-kit'; kitId: Id; patch: Partial<Omit<StudioGearKit, 'id'>> }
  | { type: 'remove-gear-kit'; kitId: Id }
  | { type: 'add-gear-item'; item: StudioGearItem }
  | { type: 'add-gear-items'; items: StudioGearItem[]; kits?: StudioGearKit[] }
  | { type: 'update-gear-item'; itemId: Id; patch: Partial<Omit<StudioGearItem, 'id'>> }
  | { type: 'remove-gear-item'; itemId: Id }
  | { type: 'add-prop-group'; group: StudioInventoryGroup }
  | { type: 'update-prop-group'; groupId: Id; patch: Partial<Omit<StudioInventoryGroup, 'id'>> }
  | { type: 'remove-prop-group'; groupId: Id }
  | { type: 'add-prop-item'; item: StudioPropItem }
  | { type: 'add-prop-items'; items: StudioPropItem[]; groups?: StudioInventoryGroup[] }
  | { type: 'update-prop-item'; itemId: Id; patch: Partial<Omit<StudioPropItem, 'id'>> }
  | { type: 'remove-prop-item'; itemId: Id }
  | { type: 'add-costume-group'; group: StudioInventoryGroup }
  | { type: 'update-costume-group'; groupId: Id; patch: Partial<Omit<StudioInventoryGroup, 'id'>> }
  | { type: 'remove-costume-group'; groupId: Id }
  | { type: 'add-costume-item'; item: StudioCostumeItem }
  | { type: 'add-costume-items'; items: StudioCostumeItem[]; groups?: StudioInventoryGroup[] }
  | { type: 'update-costume-item'; itemId: Id; patch: Partial<Omit<StudioCostumeItem, 'id'>> }
  | { type: 'remove-costume-item'; itemId: Id }
  | { type: 'add-stop-motion-group'; group: StudioInventoryGroup }
  | { type: 'update-stop-motion-group'; groupId: Id; patch: Partial<Omit<StudioInventoryGroup, 'id'>> }
  | { type: 'remove-stop-motion-group'; groupId: Id }
  | { type: 'add-stop-motion-item'; item: StudioStopMotionItem }
  | { type: 'add-stop-motion-items'; items: StudioStopMotionItem[]; groups?: StudioInventoryGroup[] }
  | { type: 'update-stop-motion-item'; itemId: Id; patch: Partial<Omit<StudioStopMotionItem, 'id'>> }
  | { type: 'remove-stop-motion-item'; itemId: Id }
  | { type: 'upsert-crew-meta'; contactId: Id; patch: Partial<Omit<StudioCrewMeta, 'contactId'>> }
  | { type: 'remove-crew-meta'; contactId: Id }
  | { type: 'add-client'; client: StudioClient }
  | { type: 'update-client'; clientId: Id; patch: Partial<Omit<StudioClient, 'id'>> }
  | { type: 'remove-client'; clientId: Id }
  | { type: 'add-studio-location'; location: StudioLocation }
  | { type: 'update-studio-location'; locationId: Id; patch: Partial<Omit<StudioLocation, 'id'>> }
  | { type: 'remove-studio-location'; locationId: Id }
  | { type: 'add-legal-doc'; doc: StudioLegalDoc }
  | { type: 'update-legal-doc'; docId: Id; patch: Partial<Omit<StudioLegalDoc, 'id'>> }
  | { type: 'remove-legal-doc'; docId: Id }
  | { type: 'replace-workspace'; workspace: StudioWorkspace }

import { newId } from '../model'
import type {
  StudioCostumeCategory,
  StudioCostumeItem,
  StudioCrewMeta,
  StudioGearCategory,
  StudioGearItem,
  StudioGearKit,
  StudioGearStatus,
  StudioInventoryGroup,
  StudioLegalClause,
  StudioLegalDoc,
  StudioLegalKind,
  StudioLegalStatus,
  StudioPresetId,
  StudioProfile,
  StudioPropCategory,
  StudioPropItem,
  StudioInventoryKindId,
  StudioSectionId,
  StudioStopMotionCategory,
  StudioStopMotionItem,
  StudioWorkspace,
} from './types'

export const STUDIO_PRESET_INFO: Record<
  StudioPresetId,
  {
    id: StudioPresetId
    label: string
    summary: string
    hiddenSections: StudioSectionId[]
  }
> = {
  solo: {
    id: 'solo',
    label: 'Solo Filmmaker',
    summary: 'Calm defaults: Projects, Inventory, Crew & Clients, Legal Docs, and Studio Identity.',
    hiddenSections: [],
  },
  'production-house': {
    id: 'production-house',
    label: 'Production House',
    summary: 'Built for 2–15 person video teams juggling multiple shoots, crew rosters, and contracts.',
    hiddenSections: [],
  },
  'stage-rental': {
    id: 'stage-rental',
    label: 'Stage & Rental',
    summary: 'Tailored for gear-heavy studios managing dry-hire packages, insurance schedules, and rentals.',
    hiddenSections: [],
  },
}

export const GEAR_CATEGORY_LABELS: Record<StudioGearCategory, string> = {
  camera: 'Camera',
  lens: 'Lenses',
  lighting: 'Lighting',
  audio: 'Audio',
  grip: 'Grip & Electric',
  support: 'Support & Rigging',
  media: 'Media & Power',
  monitoring: 'Monitoring',
  other: 'Other',
}

export const GEAR_STATUS_LABELS: Record<StudioGearStatus, string> = {
  ready: 'Ready',
  out: 'Out on Shoot',
  service: 'Needs Service',
  retired: 'Retired',
}

export const PROP_CATEGORY_LABELS: Record<StudioPropCategory, string> = {
  hero: 'Hero Prop',
  'set-dressing': 'Set Dressing',
  practical: 'Practical',
  consumable: 'Consumable',
  other: 'Other',
}

export const COSTUME_CATEGORY_LABELS: Record<StudioCostumeCategory, string> = {
  principal: 'Principal',
  background: 'Background',
  stunt: 'Stunt',
  accessory: 'Accessory',
  other: 'Other',
}

export const STOP_MOTION_CATEGORY_LABELS: Record<StudioStopMotionCategory, string> = {
  character: 'Character',
  'mouth-preset': 'Mouth Preset',
  face: 'Face / Eyes',
  hands: 'Hands',
  'set-piece': 'Set Piece',
  rig: 'Rig / Tie-Down',
  other: 'Other',
}

export const STUDIO_INVENTORY_KIND_LABELS: Record<StudioInventoryKindId, string> = {
  gear: 'Gear',
  props: 'Props',
  costumes: 'Costumes',
  'stop-motion': 'Stop Motion',
}

export const INVENTORY_STATUS_LABELS: Record<StudioGearStatus, string> = {
  ready: 'Ready',
  out: 'Out on Shoot',
  service: 'Needs Repair',
  retired: 'Retired',
}

export const LEGAL_KIND_LABELS: Record<StudioLegalKind, string> = {
  'deal-memo': 'Crew Deal Memo',
  'talent-release': 'Talent Release',
  'location-release': 'Location Release',
  'client-agreement': 'Client Services Agreement',
  nda: 'Mutual NDA',
  'gear-rental': 'Equipment Rental Agreement',
}

export const LEGAL_STATUS_LABELS: Record<StudioLegalStatus, string> = {
  draft: 'Draft',
  sent: 'Sent',
  signed: 'Signed',
}

export const DEFAULT_STUDIO_LEGAL_NOTICE =
  'Standard indie production template provided for convenience — have qualified counsel review before execution.'

export function defaultStudioProfile(): StudioProfile {
  return {
    name: '',
    tagline: '',
    address: '',
    phone: '',
    email: '',
    website: '',
    taxId: '',
    currency: 'USD',
    defaultPaymentTerms: '50% deposit upon booking; remaining 50% Net 15 upon final delivery.',
    legalNotice: DEFAULT_STUDIO_LEGAL_NOTICE,
    preset: 'solo',
    hiddenSections: [],
    onboardingDismissed: false,
  }
}

export function createStudioWorkspace(now: string = new Date().toISOString()): StudioWorkspace {
  return {
    formatVersion: 1,
    updatedAt: now,
    profile: defaultStudioProfile(),
    gearKits: [],
    gearItems: [],
    propGroups: [],
    propItems: [],
    costumeGroups: [],
    costumeItems: [],
    stopMotionGroups: [],
    stopMotionItems: [],
    crewMeta: {},
    clients: [],
    locations: [],
    legalDocs: [],
  }
}

/** Fill inventories added after the first Studio workspace format so older saves keep working. */
export function normalizeStudioWorkspace(raw: StudioWorkspace): StudioWorkspace {
  return {
    ...raw,
    gearKits: raw.gearKits ?? [],
    gearItems: raw.gearItems ?? [],
    propGroups: raw.propGroups ?? [],
    propItems: raw.propItems ?? [],
    costumeGroups: raw.costumeGroups ?? [],
    costumeItems: raw.costumeItems ?? [],
    stopMotionGroups: raw.stopMotionGroups ?? [],
    stopMotionItems: raw.stopMotionItems ?? [],
    crewMeta: raw.crewMeta ?? {},
    clients: raw.clients ?? [],
    locations: raw.locations ?? [],
    legalDocs: raw.legalDocs ?? [],
  }
}

export function defaultCrewMeta(contactId: string): StudioCrewMeta {
  return {
    contactId,
    primaryRole: '',
    department: '',
    dayRate: 0,
    kitFee: 0,
    gearOwned: '',
    w9OnFile: false,
    coiOnFile: false,
    ndaOnFile: false,
    unionStatus: 'Non-Union',
    dietary: '',
    producerNotes: '',
  }
}

export function buildStarterIndieGearKit(ids: () => string = newId): {
  kit: StudioGearKit
  items: StudioGearItem[]
} {
  const kitId = ids()
  const kit: StudioGearKit = {
    id: kitId,
    name: 'A-Cam Indie Package',
    caseLabel: 'Pelican 1510',
    dayRate: 450,
    notes: 'Core run-and-gun cinema camera package ready for local shoots.',
  }
  const items: StudioGearItem[] = [
    {
      id: ids(),
      name: 'Cinema Camera Body (4K Full-Frame)',
      category: 'camera',
      kitId,
      serialNumber: 'CAM-001',
      replacementValue: 6000,
      dayRate: 250,
      quantity: 1,
      status: 'ready',
      notes: 'Top handle, side grip, sensor cap',
      maintenanceNotes: '',
    },
    {
      id: ids(),
      name: '24-70mm T2.8 Cine Zoom',
      category: 'lens',
      kitId,
      serialNumber: 'LNS-014',
      replacementValue: 2200,
      dayRate: 85,
      quantity: 1,
      status: 'ready',
      notes: 'Includes matte box step-up ring & caps',
      maintenanceNotes: '',
    },
    {
      id: ids(),
      name: 'On-Camera 5" HDR Monitor',
      category: 'monitoring',
      kitId,
      serialNumber: 'MON-008',
      replacementValue: 750,
      dayRate: 45,
      quantity: 1,
      status: 'ready',
      notes: 'Sunhood + SDI & HDMI short cables',
      maintenanceNotes: '',
    },
    {
      id: ids(),
      name: 'V-Mount 98Wh Battery Pack',
      category: 'media',
      kitId,
      serialNumber: 'PWR-04',
      replacementValue: 280,
      dayRate: 20,
      quantity: 4,
      status: 'ready',
      notes: 'Dual D-Tap charger included',
      maintenanceNotes: '',
    },
  ]
  return { kit, items }
}

export function buildStarterPropBin(ids: () => string = newId): {
  group: StudioInventoryGroup
  items: StudioPropItem[]
} {
  const groupId = ids()
  const group: StudioInventoryGroup = {
    id: groupId,
    name: 'Hero Props Bin',
    locationLabel: 'Art Dept Shelf A',
    notes: 'Continuity-critical hand props kept together for pickup days.',
  }
  const items: StudioPropItem[] = [
    {
      id: ids(),
      name: 'Antique Pocket Watch',
      category: 'hero',
      groupId,
      storage: 'Padded tray 1',
      replacementValue: 180,
      dayRate: 25,
      quantity: 1,
      status: 'ready',
      notes: 'Hero close-up prop; keep with continuity Polaroids.',
    },
    {
      id: ids(),
      name: 'Brass Desk Lamp',
      category: 'set-dressing',
      groupId,
      storage: 'Shelf A2',
      replacementValue: 95,
      dayRate: 15,
      quantity: 1,
      status: 'ready',
      notes: 'Practical tungsten bulb, spare in kit.',
    },
    {
      id: ids(),
      name: 'Vintage Table Radio',
      category: 'practical',
      groupId,
      storage: 'Shelf A3',
      replacementValue: 140,
      dayRate: 20,
      quantity: 1,
      status: 'ready',
      notes: 'Battery powered; dummy antenna intact.',
    },
  ]
  return { group, items }
}

export function buildStarterCostumeRack(ids: () => string = newId): {
  group: StudioInventoryGroup
  items: StudioCostumeItem[]
} {
  const groupId = ids()
  const group: StudioInventoryGroup = {
    id: groupId,
    name: 'Principal Looks Rack',
    locationLabel: 'Wardrobe Bay 1',
    notes: 'Lead character costumes with tagged sizes and continuity notes.',
  }
  const items: StudioCostumeItem[] = [
    {
      id: ids(),
      name: 'Detective Wool Overcoat',
      category: 'principal',
      groupId,
      character: 'Lead Detective',
      size: 'M',
      replacementValue: 220,
      dayRate: 35,
      quantity: 1,
      status: 'ready',
      notes: 'Hero coat; photograph dirt continuity before wrap.',
    },
    {
      id: ids(),
      name: 'Waiter Vest & Apron',
      category: 'background',
      groupId,
      character: 'Cafe Background',
      size: 'L',
      replacementValue: 45,
      dayRate: 8,
      quantity: 4,
      status: 'ready',
      notes: 'Matching set for cafe extras.',
    },
    {
      id: ids(),
      name: 'Stunt Double Jacket',
      category: 'stunt',
      groupId,
      character: 'Lead Detective',
      size: 'M',
      replacementValue: 90,
      dayRate: 20,
      quantity: 1,
      status: 'ready',
      notes: 'Breakaway lining; keep separate from hero coat.',
    },
  ]
  return { group, items }
}

export function buildStarterStopMotionKit(ids: () => string = newId): {
  group: StudioInventoryGroup
  items: StudioStopMotionItem[]
} {
  const groupId = ids()
  const group: StudioInventoryGroup = {
    id: groupId,
    name: 'Lead Puppet Case',
    locationLabel: 'Animation Stage Shelf 1',
    notes: 'Hero puppet with replacement mouths, faces, and hands kept together.',
  }
  const items: StudioStopMotionItem[] = [
    {
      id: ids(),
      name: 'Moss the Fox Puppet',
      category: 'character',
      groupId,
      character: 'Moss',
      scale: '12 in',
      replacementSet: '',
      storage: 'Padded puppet case',
      replacementValue: 1800,
      dayRate: 150,
      quantity: 1,
      status: 'ready',
      notes: 'Ball-and-socket armature; keep spare tie-downs in the case lid.',
    },
    {
      id: ids(),
      name: 'Moss Mouth Kit — Dialogue',
      category: 'mouth-preset',
      groupId,
      character: 'Moss',
      scale: '12 in',
      replacementSet: 'A / E / O / MBP / FV / L / WQ',
      storage: 'Mouth tray A',
      replacementValue: 420,
      dayRate: 40,
      quantity: 1,
      status: 'ready',
      notes: 'Magnet-backed replacements; photograph the chart before each shoot day.',
    },
    {
      id: ids(),
      name: 'Moss Eye & Brow Set',
      category: 'face',
      groupId,
      character: 'Moss',
      scale: '12 in',
      replacementSet: 'Neutral / Blink / Worry / Delight',
      storage: 'Face tray',
      replacementValue: 260,
      dayRate: 25,
      quantity: 1,
      status: 'ready',
      notes: 'Includes spare glass eyes.',
    },
    {
      id: ids(),
      name: 'Burrow Interior Miniature',
      category: 'set-piece',
      groupId,
      character: '',
      scale: '1:6',
      replacementSet: '',
      storage: 'Stage left flat',
      replacementValue: 950,
      dayRate: 80,
      quantity: 1,
      status: 'ready',
      notes: 'Breakaway root wall for the escape beat.',
    },
  ]
  return { group, items }
}

function clause(heading: string, body: string, ids: () => string = newId): StudioLegalClause {
  return { id: ids(), heading, body }
}

export function buildLegalTemplate(
  kind: StudioLegalKind,
  profile: StudioProfile,
  overrides?: Partial<
    Pick<
      StudioLegalDoc,
      'projectTitle' | 'partyName' | 'partyRole' | 'partyEmail' | 'partyPhone' | 'datesSummary' | 'compensation'
    >
  >,
  ids: () => string = newId,
): StudioLegalDoc {
  const studioName = profile.name.trim() || 'Production Company'
  const today = new Date().toISOString().slice(0, 10)
  const base: Omit<StudioLegalDoc, 'title' | 'clauses'> = {
    id: ids(),
    kind,
    status: 'draft',
    updatedAt: new Date().toISOString(),
    projectTitle: overrides?.projectTitle ?? '',
    partyName: overrides?.partyName ?? '',
    partyRole: overrides?.partyRole ?? '',
    partyEmail: overrides?.partyEmail ?? '',
    partyPhone: overrides?.partyPhone ?? '',
    effectiveDate: today,
    datesSummary: overrides?.datesSummary ?? '',
    compensation: overrides?.compensation ?? '',
    governingLaw: 'State of Indiana',
    specialTerms: '',
  }

  switch (kind) {
    case 'deal-memo':
      return {
        ...base,
        title: `Crew Deal Memo${base.partyName ? ` — ${base.partyName}` : ''}`,
        compensation: base.compensation || '$650 / 10-hour day + agreed kit fee',
        clauses: [
          clause(
            '1. ENGAGEMENT & SERVICES',
            `${studioName} ("Company") engages the Crew Member named above as an independent contractor to provide production services in the capacity listed for the specified shoot dates.`,
            ids,
          ),
          clause(
            '2. COMPENSATION & OVERTIME',
            'Base day rate covers a standard 10-hour production day unless otherwise specified above. Approved overtime beyond 10 hours is billed at 1.5x hourly base rate. Approved kit rentals and pre-authorized expenses are reimbursed with receipts.',
            ids,
          ),
          clause(
            '3. WORK MADE FOR HIRE & CONFIDENTIALITY',
            `All footage, creative contributions, and deliverables created in connection with the production are owned exclusively by ${studioName} (or its client). Crew agrees not to disclose unreleased scripts, client materials, or behind-the-scenes photos without written approval.`,
            ids,
          ),
          clause(
            '4. CREDIT & SAFETY',
            'Screen credit is accorded at Company discretion subject to completion of services. Crew agrees to follow all on-set safety protocols and immediately report any equipment damage or incident to the Producer.',
            ids,
          ),
        ],
      }
    case 'talent-release':
      return {
        ...base,
        title: `Talent Appearance Release${base.partyName ? ` — ${base.partyName}` : ''}`,
        compensation: base.compensation || 'Agreed session fee, credit, and copy of finished work',
        clauses: [
          clause(
            '1. GRANT OF RIGHTS',
            `For good and valuable consideration, I ("Talent") grant to ${studioName} ("Producer"), its clients, successors, and assigns the irrevocable, perpetual, worldwide right to film, record, edit, distribute, and promote my name, voice, likeness, and performance in connection with the production in all media now known or hereafter devised.`,
            ids,
          ),
          clause(
            '2. OWNERSHIP & EDITORIAL CONTROL',
            'Producer owns all copyright and title in the recordings and finished work and has no obligation to include my performance in the final cut. I waive any right to inspect or approve the finished production.',
            ids,
          ),
          clause(
            '3. REPRESENTATIONS & RELEASE',
            'I confirm I am at least 18 years of age (or that a parent/legal guardian signs below) and have full authority to enter into this release.',
            ids,
          ),
        ],
      }
    case 'location-release':
      return {
        ...base,
        title: `Location Release Agreement${base.partyName ? ` — ${base.partyName}` : ''}`,
        compensation: base.compensation || 'Agreed location fee & screen credit',
        clauses: [
          clause(
            '1. PERMISSION TO ENTER & FILM',
            `Owner/Authorized Representative grants ${studioName} ("Producer"), its crew, and equipment permission to enter and film on the Property during the scheduled dates, including setup, wrap, and agreed staging areas.`,
            ids,
          ),
          clause(
            '2. RIGHTS IN RECORDINGS',
            'Producer owns all photography, video, and sound recorded on the Property and may exhibit, edit, and license the recordings worldwide in perpetuity without obligation to identify the real property name.',
            ids,
          ),
          clause(
            '3. CARE OF PROPERTY & RESTORATION',
            'Producer agrees to exercise reasonable care, remove all equipment and trash upon wrap, and restore the Property to its pre-shoot condition (ordinary wear excepted).',
            ids,
          ),
        ],
      }
    case 'client-agreement':
      return {
        ...base,
        title: `Client Services Agreement${base.partyName ? ` — ${base.partyName}` : ''}`,
        compensation: base.compensation || profile.defaultPaymentTerms,
        clauses: [
          clause(
            '1. SCOPE OF PRODUCTION',
            `${studioName} ("Studio") will provide pre-production, filming, and post-production services for the deliverables described in the approved project estimate or statement of work.`,
            ids,
          ),
          clause(
            '2. PAYMENT SCHEDULE & CANCELLATION',
            `${profile.defaultPaymentTerms} Shoot dates are locked only upon receipt of the booking deposit. Reschedules within 48 hours of call time may incur crew and rental hold fees.`,
            ids,
          ),
          clause(
            '3. REVISIONS & APPROVALS',
            'The project budget includes two (2) rounds of consolidated client revisions per deliverable. Additional revision rounds or out-of-scope shoots will be estimated and approved in writing prior to work.',
            ids,
          ),
          clause(
            '4. USAGE RIGHTS & PORTFOLIO',
            `Upon payment in full, Client receives full commercial usage rights to the final delivered masters. Raw project files remain archived by ${studioName} unless a buyout is agreed in writing. Studio may showcase finished work in its reel and portfolio after public release.`,
            ids,
          ),
        ],
      }
    case 'nda':
      return {
        ...base,
        title: `Mutual Non-Disclosure Agreement${base.partyName ? ` — ${base.partyName}` : ''}`,
        compensation: base.compensation || 'Mutual exchange of confidential creative & business materials',
        clauses: [
          clause(
            '1. CONFIDENTIAL INFORMATION',
            `Each party ("Disclosing Party") may share scripts, treatments, budgets, unreleased products, client lists, or technical workflows with the other ("Receiving Party") solely to evaluate or execute production services with ${studioName}.`,
            ids,
          ),
          clause(
            '2. OBLIGATIONS & EXCLUSIONS',
            'Receiving Party will protect Confidential Information with reasonable care and limit access to crew or advisors who need to know. Obligations exclude information that is public, independently developed, or lawfully obtained elsewhere.',
            ids,
          ),
          clause(
            '3. TERM & RETURN',
            'Confidentiality obligations remain in effect for two (2) years from the Effective Date. Upon written request, Receiving Party will delete or return copies of Confidential Information (excluding automated archive backups).',
            ids,
          ),
        ],
      }
    case 'gear-rental':
      return {
        ...base,
        title: `Equipment Rental Agreement${base.partyName ? ` — ${base.partyName}` : ''}`,
        compensation: base.compensation || 'Daily package rate due prior to pickup',
        clauses: [
          clause(
            '1. RENTAL PERIOD & INSPECTION',
            `${studioName} ("Lessor") leases the listed camera, lighting, audio, or grip equipment to Renter for the stated dates. Renter confirms all items were inspected and received in working order at pickup.`,
            ids,
          ),
          clause(
            '2. CARE, LOSS & INSURANCE',
            'Renter assumes full responsibility for the equipment from pickup until verified return. Renter must maintain active equipment insurance (COI naming Lessor as Loss Payee) covering full replacement value against loss, theft, or damage.',
            ids,
          ),
          clause(
            '3. LATE RETURNS & REPAIRS',
            'Equipment returned past the agreed return window incurs an additional full day rate per day late. Renter shall not sub-rent, alter, or attempt unauthorized repairs on any item.',
            ids,
          ),
        ],
      }
  }
}

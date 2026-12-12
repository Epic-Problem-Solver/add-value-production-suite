import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { formatMoney } from '../budget/calc'
import {
  buildCastingBreakdownText,
  candidateInitials,
  candidateScheduleConflicts,
  castCategoryId,
  castingRankLabels,
  castingRoleTypeLabels,
  castingStageLabels,
  castingUnionLabels,
  embeddableVideoUrl,
  estimateCandidateCastCost,
  listCastCharacters,
  safeExternalUrl,
  type CastCharacterSummary,
} from '../casting/helpers'
import {
  castingNoteAuthors,
  castingRanks,
  castingRoleTypes,
  castingStages,
  castingUnionStatuses,
  newId,
  type AtomicCommand,
  type CastingAuditionTape,
  type CastingCandidate,
  type CastingConsideration,
  type CastingNoteAuthor,
  type CastingRank,
  type CastingRoleBrief,
  type CastingRoleType,
  type CastingStage,
  type CastingUnionStatus,
  type Command,
  type Contact,
  type Project,
} from '../model'
import { castingBreakdownPdf, castingLookbookPdf, saveCastingPdf } from '../pdf/casting'
import { saveReleasePdf, talentReleasePdf } from '../pdf/releases'
import { loadScriptFont } from '../pdf/script'
import type { EmbeddedImage } from '../pdf/visual'
import {
  deleteTalent,
  getMedia,
  listContacts,
  listTalent,
  saveContact,
  saveTalent,
} from '../store/db'
import { copy, fill } from './copy'
import { MediaPlayer, MediaThumb } from './media'
import { storeImageFile, storeMediaFile } from './media-store'
import { setExporting as markExporting } from './update'

type CastingTab = 'face-board' | 'ensemble' | 'compare' | 'talent-pool'
type StageFilter = 'active' | 'all' | 'shortlist' | 'callbacks'
type EnsembleMode = 'top3' | 'booked-1st' | 2 | 3

export function Casting({
  project,
  onCommand,
  onOpenSides,
}: {
  project: Project | undefined
  onCommand: (command: Command) => void
  onOpenSides?: () => void
}) {
  if (!project) {
    return (
      <section className="casting-screen">
        <p>{copy.castingNoProject}</p>
      </section>
    )
  }
  return <CastingWorkspace key={project.id} project={project} onCommand={onCommand} onOpenSides={onOpenSides} />
}

function CastingWorkspace({
  project,
  onCommand,
  onOpenSides,
}: {
  project: Project
  onCommand: (command: Command) => void
  onOpenSides?: () => void
}) {
  const characters = useMemo(() => listCastCharacters(project), [project])
  const candidates = useMemo(() => project.castingCandidates ?? [], [project.castingCandidates])
  const candidatesById = useMemo(() => new Map(candidates.map((cand) => [cand.id, cand])), [candidates])

  const [tab, setTab] = useState<CastingTab>('face-board')
  const [selectedElementId, setSelectedElementId] = useState<string>('')
  const [openConsiderationId, setOpenConsiderationId] = useState<string | null>(null)
  const [stageFilter, setStageFilter] = useState<StageFilter>('active')
  const [searchQuery, setSearchQuery] = useState('')
  const [newCharName, setNewCharName] = useState('')
  const [quickActorName, setQuickActorName] = useState('')
  const [quickActorStage, setQuickActorStage] = useState<CastingStage>('idea')
  const [ensembleMode, setEnsembleMode] = useState<EnsembleMode>('top3')
  const [ensemblePickedIds, setEnsemblePickedIds] = useState<string[]>([])
  const [compareLeftId, setCompareLeftId] = useState('')
  const [compareRightId, setCompareRightId] = useState('')
  const [talentPool, setTalentPool] = useState<CastingCandidate[]>([])
  const [poolSearch, setPoolSearch] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [exporting, setExporting] = useState(false)
  const [auditionDate, setAuditionDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [auditionTitle, setAuditionTitle] = useState('')
  const busy = useRef(false)

  useEffect(() => {
    let cancel = false
    listTalent()
      .then((rows) => {
        if (!cancel) setTalentPool(rows)
      })
      .catch(() => {})
    return () => {
      cancel = true
    }
  }, [])

  const activeChar: CastCharacterSummary | undefined =
    characters.find((item) => item.element.id === selectedElementId) ?? characters[0]

  const openConsideration: CastingConsideration | undefined = useMemo(() => {
    if (!openConsiderationId) return undefined
    return (project.castingConsiderations ?? []).find((item) => item.id === openConsiderationId)
  }, [openConsiderationId, project.castingConsiderations])

  const openCandidate: CastingCandidate | undefined = openConsideration
    ? candidatesById.get(openConsideration.candidateId)
    : undefined

  const openCharacterForProfile: CastCharacterSummary | undefined = openConsideration
    ? characters.find((ch) => ch.element.id === openConsideration.elementId)
    : activeChar

  const visibleConsiderations = useMemo(() => {
    if (!activeChar) return []
    const needle = searchQuery.trim().toLowerCase()
    return activeChar.considerations.filter((item) => {
      if (stageFilter === 'active' && item.stage === 'passed') return false
      if (stageFilter === 'shortlist' && item.rank === undefined && item.stage !== 'booked') return false
      if (
        stageFilter === 'callbacks' &&
        !['callback', 'chemistry', 'pinned', 'offer', 'booked'].includes(item.stage)
      ) {
        return false
      }
      if (!needle) return true
      const cand = candidatesById.get(item.candidateId)
      if (!cand) return false
      const hay = [
        cand.name,
        cand.bio,
        cand.location ?? '',
        cand.representation ?? '',
        cand.skills ?? '',
        item.directorNotes,
        item.castingNotes,
        cand.directorNotes,
        cand.castingNotes,
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(needle)
    })
  }, [activeChar, candidatesById, searchQuery, stageFilter])

  const currency = project.budgetCurrency ?? 'USD'

  function addCharacter(event: FormEvent) {
    event.preventDefault()
    const trimmed = newCharName.trim()
    if (!trimmed) return
    const catId = castCategoryId(project)
    const nextCastId =
      characters.reduce((max, item) => Math.max(max, item.element.castId ?? 0), 0) + 1
    const elementId = newId()
    onCommand({
      type: 'add-element',
      element: {
        id: elementId,
        name: trimmed,
        categoryIds: catId ? [catId] : [],
        castId: nextCastId,
        notes: '',
        source: 'manual',
        status: 'accepted',
      },
    })
    setSelectedElementId(elementId)
    setNewCharName('')
    setStatusMessage(`Added character ${trimmed}.`)
  }

  function quickAddCandidate(event: FormEvent) {
    event.preventDefault()
    if (!activeChar) return
    const trimmed = quickActorName.trim()
    if (!trimmed) return

    const existing = candidates.find((cand) => cand.name.trim().toLowerCase() === trimmed.toLowerCase())
    const now = new Date().toISOString()
    if (existing) {
      const alreadyOnRole = activeChar.considerations.find((item) => item.candidateId === existing.id)
      if (alreadyOnRole) {
        setOpenConsiderationId(alreadyOnRole.id)
        setQuickActorName('')
        return
      }
      const considerationId = newId()
      onCommand({
        type: 'add-casting-consideration',
        consideration: {
          id: considerationId,
          elementId: activeChar.element.id,
          candidateId: existing.id,
          stage: quickActorStage,
          auditionTapes: [],
          directorNotes: '',
          castingNotes: '',
          updatedAt: now,
        },
      })
      setQuickActorName('')
      setStatusMessage(`Added ${existing.name} to ${activeChar.element.name}.`)
      return
    }

    const candidateId = newId()
    const considerationId = newId()
    onCommand({
      type: 'batch',
      commands: [
        {
          type: 'add-casting-candidate',
          candidate: {
            id: candidateId,
            name: trimmed,
            bio: '',
            directorNotes: '',
            castingNotes: '',
            createdAt: now,
          },
        },
        {
          type: 'add-casting-consideration',
          consideration: {
            id: considerationId,
            elementId: activeChar.element.id,
            candidateId,
            stage: quickActorStage,
            auditionTapes: [],
            directorNotes: '',
            castingNotes: '',
            updatedAt: now,
          },
        },
      ],
    })
    setQuickActorName('')
    setStatusMessage(`Added ${trimmed} to ${activeChar.element.name}.`)
  }

  function toggleRank(elementId: string, candidateId: string, rank: CastingRank, currentRank?: CastingRank) {
    onCommand({
      type: 'set-casting-rank',
      elementId,
      candidateId,
      rank: currentRank === rank ? null : rank,
    })
  }

  function updateRoleBrief(char: CastCharacterSummary, patch: Partial<CastingRoleBrief>) {
    const existing = char.brief
    const next: CastingRoleBrief = {
      elementId: char.element.id,
      description: patch.description ?? existing?.description ?? '',
      ...(patch.roleType !== undefined
        ? { roleType: patch.roleType }
        : existing?.roleType
          ? { roleType: existing.roleType }
          : {}),
      ...(patch.ageRange !== undefined
        ? patch.ageRange.trim()
          ? { ageRange: patch.ageRange.trim() }
          : {}
        : existing?.ageRange
          ? { ageRange: existing.ageRange }
          : {}),
      ...(patch.auditionSceneIds !== undefined
        ? patch.auditionSceneIds.length > 0
          ? { auditionSceneIds: patch.auditionSceneIds }
          : {}
        : existing?.auditionSceneIds
          ? { auditionSceneIds: existing.auditionSceneIds }
          : {}),
      ...(patch.targetDayRate !== undefined
        ? { targetDayRate: patch.targetDayRate }
        : existing?.targetDayRate !== undefined
          ? { targetDayRate: existing.targetDayRate }
          : {}),
      ...(patch.bookedCandidateId !== undefined
        ? patch.bookedCandidateId
          ? { bookedCandidateId: patch.bookedCandidateId }
          : {}
        : existing?.bookedCandidateId
          ? { bookedCandidateId: existing.bookedCandidateId }
          : {}),
    }
    onCommand({ type: 'upsert-casting-role', role: next })
  }

  async function copyBreakdown(elementId?: string) {
    const text = buildCastingBreakdownText(project, elementId)
    try {
      await navigator.clipboard.writeText(text)
      setStatusMessage(copy.castingBreakdownCopied)
    } catch {
      setStatusMessage(copy.castingBreakdownCopied)
    }
  }

  function scheduleAuditionSession(char: CastCharacterSummary) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(auditionDate)) return
    const title = auditionTitle.trim() || `Auditions — ${char.element.name}`
    onCommand({
      type: 'add-calendar-event',
      event: {
        id: newId(),
        date: auditionDate,
        kind: 'casting',
        title,
        notes: `Casting session for ${char.element.name}${char.brief?.ageRange ? ` (${char.brief.ageRange})` : ''}.`,
      },
    })
    setAuditionTitle('')
    setStatusMessage(copy.castingAuditionScheduled)
  }

  async function collectHeadshotMap(list: readonly CastingCandidate[]): Promise<Map<string, EmbeddedImage>> {
    const map = new Map<string, EmbeddedImage>()
    for (const cand of list) {
      if (!cand.headshot || map.has(cand.headshot)) continue
      const media = await getMedia(cand.headshot)
      if (media) {
        map.set(cand.headshot, { mime: media.mime, bytes: new Uint8Array(media.data) })
      }
    }
    return map
  }

  async function exportLookbookPdf(options: { elementId?: string; mode?: 'all' | 'shortlist' | CastingRank }) {
    if (busy.current) return
    busy.current = true
    setExporting(true)
    markExporting(true)
    setStatusMessage('')
    try {
      const fontBytes = await loadScriptFont()
      const images = await collectHeadshotMap(candidates)
      const bytes = await castingLookbookPdf(project, fontBytes, images, options)
      const suffix = options.elementId ? 'casting-face-board' : 'casting-lookbook'
      const saved = await saveCastingPdf(bytes, project.title, suffix)
      if (saved === 'saved') setStatusMessage(copy.castingPdfSaved)
    } catch {
      setStatusMessage(copy.pdfFailed)
    } finally {
      busy.current = false
      setExporting(false)
      markExporting(false)
    }
  }

  async function exportBreakdownSheetPdf(elementId?: string) {
    if (busy.current) return
    busy.current = true
    setExporting(true)
    markExporting(true)
    setStatusMessage('')
    try {
      const fontBytes = await loadScriptFont()
      const bytes = await castingBreakdownPdf(project, fontBytes, elementId)
      const saved = await saveCastingPdf(bytes, project.title, 'casting-breakdown')
      if (saved === 'saved') setStatusMessage(copy.castingPdfSaved)
    } catch {
      setStatusMessage(copy.pdfFailed)
    } finally {
      busy.current = false
      setExporting(false)
      markExporting(false)
    }
  }

  async function saveCandidateToPool(cand: CastingCandidate) {
    await saveTalent(cand)
    const rows = await listTalent()
    setTalentPool(rows)
    setStatusMessage(fill(copy.castingSavedToPoolStatus, { actor: cand.name }))
  }

  async function saveAllProjectCandidatesToPool() {
    for (const cand of candidates) {
      await saveTalent(cand)
    }
    const rows = await listTalent()
    setTalentPool(rows)
    setStatusMessage(`Saved ${candidates.length} actor${candidates.length === 1 ? '' : 's'} to device Talent Pool.`)
  }

  function addFromTalentPool(talent: CastingCandidate) {
    if (!activeChar) return
    const existing = candidates.find(
      (cand) => cand.id === talent.id || cand.name.trim().toLowerCase() === talent.name.trim().toLowerCase(),
    )
    const now = new Date().toISOString()
    if (existing) {
      const existingCons = activeChar.considerations.find((item) => item.candidateId === existing.id)
      if (existingCons) {
        setTab('face-board')
        setOpenConsiderationId(existingCons.id)
        return
      }
      onCommand({
        type: 'add-casting-consideration',
        consideration: {
          id: newId(),
          elementId: activeChar.element.id,
          candidateId: existing.id,
          stage: 'idea',
          auditionTapes: [],
          directorNotes: '',
          castingNotes: '',
          updatedAt: now,
        },
      })
      setTab('face-board')
      setStatusMessage(`Added ${existing.name} to ${activeChar.element.name}.`)
      return
    }

    const candidateCopy: CastingCandidate = {
      ...talent,
      id: candidatesById.has(talent.id) ? newId() : talent.id,
    }
    onCommand({
      type: 'batch',
      commands: [
        { type: 'add-casting-candidate', candidate: candidateCopy },
        {
          type: 'add-casting-consideration',
          consideration: {
            id: newId(),
            elementId: activeChar.element.id,
            candidateId: candidateCopy.id,
            stage: 'idea',
            auditionTapes: [],
            directorNotes: '',
            castingNotes: '',
            updatedAt: now,
          },
        },
      ],
    })
    setTab('face-board')
    setStatusMessage(`Imported ${candidateCopy.name} to ${activeChar.element.name}.`)
  }

  async function bookCandidateForRole(
    char: CastCharacterSummary,
    cand: CastingCandidate,
    cons: CastingConsideration,
    includeBudgetLine: boolean,
  ) {
    // 1. Upsert into device-wide Contacts store
    const allContacts = await listContacts()
    const contact =
      (cand.contactId ? allContacts.find((item) => item.id === cand.contactId) : undefined) ??
      allContacts.find((item) => item.name.trim().toLowerCase() === cand.name.trim().toLowerCase())

    const contactNotes = [
      cand.representation?.trim() ? `Rep: ${cand.representation.trim()}` : '',
      cand.unionStatus ? `Union: ${castingUnionLabels[cand.unionStatus]}` : '',
      cand.sizes?.trim() ? `Sizes: ${cand.sizes.trim()}` : '',
    ]
      .filter(Boolean)
      .join(' | ')

    const savedContact: Contact = contact
      ? {
          ...contact,
          name: cand.name,
          ...(cand.phone ? { phone: cand.phone } : {}),
          ...(cand.email ? { email: cand.email } : {}),
          ...(cand.headshot ? { photo: cand.headshot } : {}),
          notes: contact.notes.trim() ? contact.notes : contactNotes,
        }
      : {
          id: newId(),
          name: cand.name,
          ...(cand.phone ? { phone: cand.phone } : {}),
          ...(cand.email ? { email: cand.email } : {}),
          ...(cand.headshot ? { photo: cand.headshot } : {}),
          notes: contactNotes,
          shareOnCallSheet: 'name-role',
        }
    await saveContact(savedContact)

    // 2. Build single atomic undoable project batch
    const commands: AtomicCommand[] = []

    // Ensure Cast department exists on project
    const departments = project.departments ?? []
    const castDept = departments.find((dept) => dept.name.trim().toLowerCase() === 'cast')
    let castDeptId = castDept?.id
    if (!castDept) {
      castDeptId = newId()
      commands.push({
        type: 'add-department',
        department: { id: castDeptId, name: 'Cast', roles: [char.element.name] },
      })
    } else if (!castDept.roles.some((role) => role.trim().toLowerCase() === char.element.name.toLowerCase())) {
      commands.push({
        type: 'update-department',
        departmentId: castDept.id,
        patch: { roles: [...castDept.roles, char.element.name] },
      })
    }

    // Link ContactRef -> castElementId
    const existingRef = project.contacts.find(
      (ref) => ref.contactId === savedContact.id && ref.castElementId === char.element.id,
    )
    if (!existingRef && castDeptId) {
      const sameRoleRef = project.contacts.find(
        (ref) =>
          ref.contactId === savedContact.id &&
          ref.departmentId === castDeptId &&
          ref.role.toLowerCase() === char.element.name.toLowerCase(),
      )
      if (sameRoleRef) {
        commands.push({
          type: 'update-contact-ref',
          contactId: sameRoleRef.contactId,
          departmentId: sameRoleRef.departmentId,
          role: sameRoleRef.role,
          patch: { castElementId: char.element.id },
        })
      } else {
        commands.push({
          type: 'add-contact-ref',
          ref: {
            contactId: savedContact.id,
            departmentId: castDeptId,
            role: char.element.name,
            castElementId: char.element.id,
          },
        })
      }
    }

    // Update Cast Element with headshot & blackout dates
    const mergedBlackouts = [
      ...new Set([...(char.element.blackoutDates ?? []), ...(cand.blackoutDates ?? [])]),
    ].sort()
    const elPatch: Partial<{ photo: string | null; blackoutDates: string[] | null }> = {}
    if (cand.headshot) elPatch.photo = cand.headshot
    if (mergedBlackouts.length > 0) elPatch.blackoutDates = mergedBlackouts
    if (Object.keys(elPatch).length > 0) {
      commands.push({
        type: 'update-element',
        elementId: char.element.id,
        patch: elPatch,
      })
    }

    // Link contactId on candidate
    if (cand.contactId !== savedContact.id) {
      commands.push({
        type: 'update-casting-candidate',
        candidateId: cand.id,
        patch: { contactId: savedContact.id },
      })
    }

    // Mark this consideration as booked & demote any previous booked consideration on this role
    for (const other of char.considerations) {
      if (other.id !== cons.id && other.stage === 'booked') {
        commands.push({
          type: 'update-casting-consideration',
          considerationId: other.id,
          patch: { stage: 'pinned' },
        })
      }
    }
    commands.push({
      type: 'update-casting-consideration',
      considerationId: cons.id,
      patch: { stage: 'booked', rank: 1, updatedAt: new Date().toISOString() },
    })

    // Save bookedCandidateId on CastingRoleBrief
    commands.push({
      type: 'upsert-casting-role',
      role: {
        elementId: char.element.id,
        description: char.brief?.description ?? '',
        ...(char.brief?.roleType ? { roleType: char.brief.roleType } : {}),
        ...(char.brief?.ageRange ? { ageRange: char.brief.ageRange } : {}),
        ...(char.brief?.auditionSceneIds ? { auditionSceneIds: char.brief.auditionSceneIds } : {}),
        ...(char.brief?.targetDayRate !== undefined ? { targetDayRate: char.brief.targetDayRate } : {}),
        bookedCandidateId: cand.id,
      },
    })

    // Optional DOOD-linked Cast budget line
    if (includeBudgetLine && cand.dayRate !== undefined && cand.dayRate > 0) {
      const alreadyLinked = (project.budget ?? []).some(
        (line) => line.linkedKind === 'cast-work-days' && line.linkedId === char.element.id,
      )
      if (!alreadyLinked) {
        commands.push({
          type: 'add-budget-line',
          line: {
            id: newId(),
            category: 'cast',
            description: `${char.element.name} (${cand.name})`,
            rate: cand.dayRate,
            quantity: Math.max(1, char.workDays),
            unit: 'day',
            linkedKind: 'cast-work-days',
            linkedId: char.element.id,
            notes: cand.unionStatus ? castingUnionLabels[cand.unionStatus] : '',
          },
        })
      }
    }

    onCommand({ type: 'batch', commands })
    setStatusMessage(fill(copy.castingBookedStatus, { actor: cand.name, role: char.element.name }))
  }

  function unbookRole(char: CastCharacterSummary, cons: CastingConsideration) {
    const commands: AtomicCommand[] = [
      {
        type: 'update-casting-consideration',
        considerationId: cons.id,
        patch: { stage: 'pinned', updatedAt: new Date().toISOString() },
      },
      {
        type: 'upsert-casting-role',
        role: {
          elementId: char.element.id,
          description: char.brief?.description ?? '',
          ...(char.brief?.roleType ? { roleType: char.brief.roleType } : {}),
          ...(char.brief?.ageRange ? { ageRange: char.brief.ageRange } : {}),
          ...(char.brief?.auditionSceneIds ? { auditionSceneIds: char.brief.auditionSceneIds } : {}),
          ...(char.brief?.targetDayRate !== undefined ? { targetDayRate: char.brief.targetDayRate } : {}),
        },
      },
    ]
    onCommand({ type: 'batch', commands })
    setStatusMessage(`Unbooked ${char.element.name}.`)
  }

  async function exportTalentReleaseForCandidate(char: CastCharacterSummary, cand: CastingCandidate) {
    if (busy.current) return
    busy.current = true
    setExporting(true)
    markExporting(true)
    try {
      const fontBytes = await loadScriptFont()
      const dates = char.shootDayDates
        .map((day) => (day.date ? `${day.dayLabel} (${day.date})` : day.dayLabel))
        .join(', ')
      const bytes = await talentReleasePdf(
        project,
        {
          talentName: cand.name,
          role: char.element.name,
          shootDates: dates,
          compensation:
            cand.dayRate !== undefined ? `${formatMoney(cand.dayRate, currency)} / day` : '',
          ...(cand.phone ? { phone: cand.phone } : {}),
          ...(cand.email ? { email: cand.email } : {}),
          ...(cand.representation ? { notes: `Representation: ${cand.representation}` } : {}),
        },
        fontBytes,
      )
      const saved = await saveReleasePdf(bytes, `${project.title}-${cand.name}`, 'talent-release')
      if (saved === 'saved') setStatusMessage(copy.castingPdfSaved)
    } catch {
      setStatusMessage(copy.pdfFailed)
    } finally {
      busy.current = false
      setExporting(false)
      markExporting(false)
    }
  }

  // Summary metrics bar
  const bookedCount = characters.filter((item) => Boolean(item.bookedCandidate)).length
  const shortlistedRolesCount = characters.filter(
    (item) => Boolean(item.firstChoice || item.secondChoice || item.thirdChoice),
  ).length
  const totalTapes = (project.castingConsiderations ?? []).reduce(
    (sum, item) => sum + item.auditionTapes.length,
    0,
  )

  return (
    <div className="casting-screen">
      {/* Top summary & tab navigation */}
      <header className="casting-topbar">
        <div className="casting-stats" aria-label="Casting summary">
          <span>
            <strong>{characters.length}</strong> roles
          </span>
          <span>
            <strong>{bookedCount}</strong> booked
          </span>
          <span>
            <strong>{shortlistedRolesCount}</strong> shortlisted
          </span>
          <span>
            <strong>{candidates.length}</strong> actors
          </span>
          <span>
            <strong>{totalTapes}</strong> tapes
          </span>
        </div>

        <div className="casting-tabs" role="tablist" aria-label="Casting views">
          {(
            [
              ['face-board', copy.castingTabFaceBoard],
              ['ensemble', copy.castingTabEnsemble],
              ['compare', copy.castingTabCompare],
              ['talent-pool', copy.castingTabTalentPool],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={tab === id ? 'primary' : undefined}
              onClick={() => {
                setTab(id)
                if (id !== 'face-board') setOpenConsiderationId(null)
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="casting-export-bar">
          <button
            type="button"
            disabled={exporting || characters.length === 0}
            onClick={() => void exportLookbookPdf({ mode: 'shortlist' })}
          >
            {copy.castingExportEnsemblePdf}
          </button>
          <button
            type="button"
            disabled={exporting || characters.length === 0}
            onClick={() => void exportBreakdownSheetPdf()}
          >
            {copy.castingExportBreakdownPdf}
          </button>
        </div>
      </header>

      {statusMessage ? (
        <p className="scene-note" role="status">
          {statusMessage}
        </p>
      ) : null}

      {/* Actor profile detail view */}
      {openConsideration && openCandidate && openCharacterForProfile ? (
        <CandidateProfilePanel
          project={project}
          character={openCharacterForProfile}
          allCharacters={characters}
          candidate={openCandidate}
          consideration={openConsideration}
          currency={currency}
          exporting={exporting}
          onClose={() => setOpenConsiderationId(null)}
          onCommand={onCommand}
          onToggleRank={(rank) =>
            toggleRank(openCharacterForProfile.element.id, openCandidate.id, rank, openConsideration.rank)
          }
          onBook={(includeBudget) =>
            void bookCandidateForRole(openCharacterForProfile, openCandidate, openConsideration, includeBudget)
          }
          onUnbook={() => unbookRole(openCharacterForProfile, openConsideration)}
          onSaveToPool={() => void saveCandidateToPool(openCandidate)}
          onExportTalentRelease={() =>
            void exportTalentReleaseForCandidate(openCharacterForProfile, openCandidate)
          }
          onStatus={setStatusMessage}
        />
      ) : tab === 'face-board' ? (
        <div className="casting-layout">
          {/* Left Character Rail */}
          <aside className="casting-char-rail" aria-label={copy.castingCharactersHeading}>
            <div className="casting-rail-header">
              <h2>{copy.castingCharactersHeading}</h2>
            </div>

            {characters.length === 0 ? (
              <p className="help">{copy.castingNoCharacters}</p>
            ) : (
              <ul className="casting-char-list">
                {characters.map((ch) => {
                  const selected = activeChar?.element.id === ch.element.id
                  const rankCount = [ch.firstChoice, ch.secondChoice, ch.thirdChoice].filter(Boolean).length
                  return (
                    <li key={ch.element.id}>
                      <button
                        type="button"
                        className="casting-char-item"
                        aria-current={selected ? 'true' : undefined}
                        onClick={() => setSelectedElementId(ch.element.id)}
                      >
                        <span className="casting-char-title">
                          {ch.element.castId !== undefined ? (
                            <span className="casting-id-pill">#{ch.element.castId}</span>
                          ) : null}
                          <strong>{ch.element.name}</strong>
                        </span>
                        <span className="casting-char-meta">
                          {ch.bookedCandidate ? (
                            <span className="casting-badge casting-badge-booked">
                              {copy.castingBookedBadge}: {ch.bookedCandidate.name}
                            </span>
                          ) : rankCount > 0 ? (
                            <span className="casting-badge casting-badge-rank">
                              {ch.firstChoice ? `1st: ${ch.firstChoice.name}` : `${rankCount} shortlisted`}
                            </span>
                          ) : (
                            <span className="help">
                              {ch.considerations.length} option{ch.considerations.length === 1 ? '' : 's'}
                            </span>
                          )}
                          <span className="help">
                            {ch.sceneCount} sc · {ch.workDays}d
                          </span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}

            <form className="casting-add-char-form" onSubmit={addCharacter}>
              <label className="sr-only" htmlFor="casting-new-char">
                {copy.castingAddCharacterPlaceholder}
              </label>
              <input
                id="casting-new-char"
                type="text"
                placeholder={copy.castingAddCharacterPlaceholder}
                value={newCharName}
                onChange={(e) => setNewCharName(e.target.value)}
              />
              <button type="submit">{copy.castingAddCharacterAction}</button>
            </form>
          </aside>

          {/* Main Face Board */}
          <section className="casting-board-main">
            {!activeChar ? (
              <p className="help">{copy.castingNoCharacters}</p>
            ) : (
              <>
                <div className="casting-role-header">
                  <div>
                    <h2>
                      {activeChar.element.castId !== undefined ? `#${activeChar.element.castId} · ` : ''}
                      {activeChar.element.name}
                    </h2>
                    <p className="help">
                      {activeChar.brief?.roleType ? `${castingRoleTypeLabels[activeChar.brief.roleType]} · ` : ''}
                      {activeChar.brief?.ageRange ? `Age ${activeChar.brief.ageRange} · ` : ''}
                      {activeChar.sceneCount} scene{activeChar.sceneCount === 1 ? '' : 's'} · {activeChar.workDays} work day
                      {activeChar.workDays === 1 ? '' : 's'}
                      {activeChar.holdDays > 0 ? ` · ${activeChar.holdDays} hold` : ''}
                    </p>
                  </div>
                  <div className="casting-role-actions">
                    <button
                      type="button"
                      onClick={() => void copyBreakdown(activeChar.element.id)}
                    >
                      {copy.castingCopyBreakdown}
                    </button>
                    {onOpenSides ? (
                      <button type="button" onClick={onOpenSides}>
                        {copy.castingOpenSides}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={exporting}
                      onClick={() => void exportLookbookPdf({ elementId: activeChar.element.id, mode: 'all' })}
                    >
                      {copy.castingExportFaceBoardPdf}
                    </button>
                  </div>
                </div>

                {/* Top-3 Shortlist Strip */}
                <section className="casting-shortlist-strip" aria-label="Shortlist choices">
                  {castingRanks.map((rank) => {
                    const match = activeChar.considerations.find((item) => item.rank === rank)
                    const cand = match ? candidatesById.get(match.candidateId) : undefined
                    return (
                      <div key={rank} className="casting-shortlist-slot" data-filled={cand ? 'true' : undefined}>
                        <span className="casting-rank-tag">{castingRankLabels[rank]}</span>
                        {cand && match ? (
                          <button
                            type="button"
                            className="casting-shortlist-pick"
                            onClick={() => setOpenConsiderationId(match.id)}
                          >
                            <AvatarPortrait candidate={cand} size="sm" />
                            <span>
                              <strong>{cand.name}</strong>
                              <small>{castingStageLabels[match.stage]}</small>
                            </span>
                          </button>
                        ) : (
                          <span className="help">Click {rank === 1 ? '1st' : rank === 2 ? '2nd' : '3rd'} on any card</span>
                        )}
                      </div>
                    )
                  })}
                </section>

                {/* Collapsible Role Breakdown & Audition Scheduler */}
                <details className="casting-role-brief">
                  <summary>{copy.castingRoleBriefHeading}</summary>
                  <div className="casting-role-brief-body">
                    <div className="casting-form-row">
                      <label>
                        {copy.castingRoleTypeLabel}
                        <select
                          value={activeChar.brief?.roleType ?? ''}
                          onChange={(e) => {
                            const val = e.target.value as CastingRoleType | ''
                            if (val) updateRoleBrief(activeChar, { roleType: val })
                          }}
                        >
                          <option value="">Unspecified</option>
                          {castingRoleTypes.map((type) => (
                            <option key={type} value={type}>
                              {castingRoleTypeLabels[type]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        {copy.castingRoleAgeLabel}
                        <input
                          type="text"
                          placeholder="e.g. 28–35"
                          value={activeChar.brief?.ageRange ?? ''}
                          onChange={(e) => updateRoleBrief(activeChar, { ageRange: e.target.value })}
                        />
                      </label>
                      <label>
                        {copy.castingRoleRateLabel} ({currency})
                        <input
                          type="number"
                          min={0}
                          step={50}
                          value={activeChar.brief?.targetDayRate ?? ''}
                          onChange={(e) => {
                            const raw = e.target.value.trim()
                            const num = raw === '' ? undefined : Number(raw)
                            if (num === undefined || (Number.isFinite(num) && num >= 0)) {
                              updateRoleBrief(activeChar, num !== undefined ? { targetDayRate: num } : {})
                            }
                          }}
                        />
                      </label>
                    </div>
                    <label>
                      {copy.castingRoleDescLabel}
                      <textarea
                        rows={3}
                        placeholder="Character breakdown, tone, physical or skill requirements..."
                        value={activeChar.brief?.description ?? ''}
                        onChange={(e) => updateRoleBrief(activeChar, { description: e.target.value })}
                      />
                    </label>
                    <div className="casting-audition-scheduler">
                      <label>
                        Audition date
                        <input
                          type="date"
                          value={auditionDate}
                          onChange={(e) => setAuditionDate(e.target.value)}
                        />
                      </label>
                      <label>
                        Session label
                        <input
                          type="text"
                          placeholder={`Auditions — ${activeChar.element.name}`}
                          value={auditionTitle}
                          onChange={(e) => setAuditionTitle(e.target.value)}
                        />
                      </label>
                      <button type="button" onClick={() => scheduleAuditionSession(activeChar)}>
                        {copy.castingScheduleAudition}
                      </button>
                    </div>
                  </div>
                </details>

                {/* Quick Add Actor + Filter Bar */}
                <div className="casting-toolbar">
                  <form className="casting-quick-add" onSubmit={quickAddCandidate}>
                    <label className="sr-only" htmlFor="casting-quick-actor">
                      {copy.castingCandidateNameLabel}
                    </label>
                    <input
                      id="casting-quick-actor"
                      type="text"
                      placeholder={copy.castingQuickAddPlaceholder}
                      value={quickActorName}
                      onChange={(e) => setQuickActorName(e.target.value)}
                    />
                    <label className="sr-only" htmlFor="casting-quick-stage">
                      Initial stage
                    </label>
                    <select
                      id="casting-quick-stage"
                      value={quickActorStage}
                      onChange={(e) => setQuickActorStage(e.target.value as CastingStage)}
                    >
                      {castingStages.map((stage) => (
                        <option key={stage} value={stage}>
                          {castingStageLabels[stage]}
                        </option>
                      ))}
                    </select>
                    <button type="submit" className="primary">
                      {copy.castingAddCandidateAction}
                    </button>
                  </form>

                  <div className="casting-filters">
                    <label>
                      <span className="sr-only">{copy.castingSearchCandidates}</span>
                      <input
                        type="search"
                        placeholder={copy.castingSearchCandidates}
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                      />
                    </label>
                    <label>
                      <span className="sr-only">{copy.castingStageFilterLabel}</span>
                      <select
                        value={stageFilter}
                        onChange={(e) => setStageFilter(e.target.value as StageFilter)}
                      >
                        <option value="active">{copy.castingStageFilterActive}</option>
                        <option value="shortlist">{copy.castingStageFilterShortlist}</option>
                        <option value="callbacks">{copy.castingStageFilterCallbacks}</option>
                        <option value="all">{copy.castingStageFilterAll}</option>
                      </select>
                    </label>
                  </div>
                </div>

                {/* Face Board Grid */}
                {visibleConsiderations.length === 0 ? (
                  <p className="help casting-empty-board">
                    No actors on {activeChar.element.name}’s face board match this filter yet. Add an actor above or
                    pull from your Talent Pool.
                  </p>
                ) : (
                  <div className="casting-face-grid" data-testid="casting-face-grid">
                    {visibleConsiderations.map((cons) => {
                      const cand = candidatesById.get(cons.candidateId)
                      if (!cand) return null
                      const conflicts = candidateScheduleConflicts(activeChar, cand.blackoutDates)
                      const isBooked =
                        activeChar.bookedCandidate?.id === cand.id || cons.stage === 'booked'
                      const hasDemo = Boolean(cand.demoReelUrl || cand.demoReelMediaHash)
                      const noteSnippet =
                        cons.directorNotes.trim() ||
                        cons.castingNotes.trim() ||
                        cand.directorNotes.trim() ||
                        cand.castingNotes.trim()

                      return (
                        <article
                          key={cons.id}
                          className="casting-face-card"
                          data-rank={cons.rank ?? undefined}
                          data-booked={isBooked ? 'true' : undefined}
                          data-passed={cons.stage === 'passed' ? 'true' : undefined}
                        >
                          <button
                            type="button"
                            className="casting-face-card-trigger"
                            onClick={() => setOpenConsiderationId(cons.id)}
                          >
                            <div className="casting-face-portrait-wrap">
                              <AvatarPortrait candidate={cand} size="lg" />
                              <div className="casting-face-badges">
                                {isBooked ? (
                                  <span className="casting-badge casting-badge-booked">
                                    {copy.castingBookedBadge}
                                  </span>
                                ) : null}
                                {cons.rank ? (
                                  <span className="casting-badge casting-badge-rank">
                                    {castingRankLabels[cons.rank]}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                            <div className="casting-face-info">
                              <h3>{cand.name}</h3>
                              <div className="casting-face-submeta">
                                <span className="casting-stage-pill">{castingStageLabels[cons.stage]}</span>
                                {cand.unionStatus ? (
                                  <span className="help">{castingUnionLabels[cand.unionStatus]}</span>
                                ) : null}
                                {cand.dayRate !== undefined ? (
                                  <span className="help">{formatMoney(cand.dayRate, currency)}/d</span>
                                ) : null}
                              </div>
                              <div className="casting-face-media-flags">
                                {hasDemo ? <span className="casting-mini-pill">Demo</span> : null}
                                {cons.auditionTapes.length > 0 ? (
                                  <span className="casting-mini-pill">
                                    {cons.auditionTapes.length} tape{cons.auditionTapes.length === 1 ? '' : 's'}
                                  </span>
                                ) : null}
                                {conflicts.length > 0 ? (
                                  <span className="casting-badge casting-badge-conflict">
                                    {fill(copy.castingConflictWarning, { count: String(conflicts.length) })}
                                  </span>
                                ) : null}
                              </div>
                              {noteSnippet ? <p className="casting-note-preview">{noteSnippet}</p> : null}
                            </div>
                          </button>

                          <div className="casting-card-footer">
                            <RankButtons
                              actorName={cand.name}
                              rank={cons.rank}
                              onSelect={(rank) =>
                                toggleRank(activeChar.element.id, cand.id, rank, cons.rank)
                              }
                            />
                            <label className="sr-only" htmlFor={`stage-${cons.id}`}>
                              Stage for {cand.name}
                            </label>
                            <select
                              id={`stage-${cons.id}`}
                              className="casting-card-stage-select"
                              value={cons.stage}
                              onChange={(e) =>
                                onCommand({
                                  type: 'update-casting-consideration',
                                  considerationId: cons.id,
                                  patch: {
                                    stage: e.target.value as CastingStage,
                                    updatedAt: new Date().toISOString(),
                                  },
                                })
                              }
                            >
                              {castingStages.map((stage) => (
                                <option key={stage} value={stage}>
                                  {castingStageLabels[stage]}
                                </option>
                              ))}
                            </select>
                          </div>
                        </article>
                      )
                    })}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      ) : tab === 'ensemble' ? (
        <EnsembleBoard
          characters={characters}
          candidatesById={candidatesById}
          mode={ensembleMode}
          onMode={setEnsembleMode}
          pickedIds={ensemblePickedIds}
          onTogglePick={(id) =>
            setEnsemblePickedIds((prev) =>
              prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
            )
          }
          onClearPicks={() => setEnsemblePickedIds([])}
          onOpenProfile={(considerationId, elementId) => {
            setSelectedElementId(elementId)
            setOpenConsiderationId(considerationId)
            setTab('face-board')
          }}
          exporting={exporting}
          onExportPdf={(mode) => void exportLookbookPdf({ mode })}
        />
      ) : tab === 'compare' ? (
        <CompareView
          characters={characters}
          activeChar={activeChar}
          onSelectChar={setSelectedElementId}
          candidatesById={candidatesById}
          leftId={compareLeftId}
          rightId={compareRightId}
          onLeft={setCompareLeftId}
          onRight={setCompareRightId}
          currency={currency}
          onToggleRank={toggleRank}
          onOpenProfile={(consId) => {
            setOpenConsiderationId(consId)
            setTab('face-board')
          }}
        />
      ) : (
        <TalentPoolView
          pool={talentPool}
          search={poolSearch}
          onSearch={setPoolSearch}
          activeChar={activeChar}
          projectCandidateCount={candidates.length}
          onAddToRole={addFromTalentPool}
          onSaveAllProject={() => void saveAllProjectCandidatesToPool()}
          onDeleteFromPool={async (id) => {
            await deleteTalent(id)
            setTalentPool(await listTalent())
          }}
        />
      )}
    </div>
  )
}

function ExternalVideoPreview({ embedUrl, title }: { embedUrl: string; title: string }) {
  const [loaded, setLoaded] = useState(false)
  if (!loaded) {
    return (
      <div className="casting-embed-placeholder">
        <button type="button" onClick={() => setLoaded(true)}>
          Load embedded player ({title})
        </button>
      </div>
    )
  }
  return (
    <div className="casting-embed-active">
      <iframe className="casting-video-embed" src={embedUrl} title={title} allowFullScreen />
      <button type="button" onClick={() => setLoaded(false)}>
        Hide player
      </button>
    </div>
  )
}

function AvatarPortrait({
  candidate,
  size,
}: {
  candidate: CastingCandidate
  size: 'sm' | 'md' | 'lg'
}) {
  if (candidate.headshot) {
    return (
      <MediaThumb
        hash={candidate.headshot}
        alt={`${candidate.name} headshot`}
        className={`casting-avatar casting-avatar-${size}`}
      />
    )
  }
  return (
    <span className={`casting-avatar casting-avatar-fallback casting-avatar-${size}`} aria-hidden="true">
      {candidateInitials(candidate.name)}
    </span>
  )
}

function RankButtons({
  actorName,
  rank,
  onSelect,
}: {
  actorName: string
  rank: CastingRank | undefined
  onSelect: (rank: CastingRank) => void
}) {
  const labels: Record<CastingRank, string> = {
    1: copy.castingRank1,
    2: copy.castingRank2,
    3: copy.castingRank3,
  }
  return (
    <div className="casting-rank-group" role="group" aria-label={`Shortlist rank for ${actorName}`}>
      {castingRanks.map((num) => (
        <button
          key={num}
          type="button"
          className="casting-rank-btn"
          aria-pressed={rank === num}
          data-rank={num}
          onClick={() => onSelect(num)}
        >
          {labels[num]}
        </button>
      ))}
    </div>
  )
}

function CandidateProfilePanel({
  project,
  character,
  allCharacters,
  candidate,
  consideration,
  currency,
  exporting,
  onClose,
  onCommand,
  onToggleRank,
  onBook,
  onUnbook,
  onSaveToPool,
  onExportTalentRelease,
  onStatus,
}: {
  project: Project
  character: CastCharacterSummary
  allCharacters: CastCharacterSummary[]
  candidate: CastingCandidate
  consideration: CastingConsideration
  currency: string
  exporting: boolean
  onClose: () => void
  onCommand: (command: Command) => void
  onToggleRank: (rank: CastingRank) => void
  onBook: (includeBudget: boolean) => void
  onUnbook: () => void
  onSaveToPool: () => void
  onExportTalentRelease: () => void
  onStatus: (message: string) => void
}) {
  const [includeBudget, setIncludeBudget] = useState(true)
  const [newBlackoutDate, setNewBlackoutDate] = useState('')
  const [crossRoleId, setCrossRoleId] = useState('')

  // New Audition Tape form state
  const [tapeLabel, setTapeLabel] = useState('')
  const [tapeRound, setTapeRound] = useState('Self-Tape')
  const [tapeDate, setTapeDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [tapeUrl, setTapeUrl] = useState('')
  const [tapeRating, setTapeRating] = useState('4')
  const [tapeMediaHash, setTapeMediaHash] = useState<string | undefined>(undefined)
  const [tapeMediaName, setTapeMediaName] = useState('')
  const [timecodeDraft, setTimecodeDraft] = useState<
    Record<string, { timecode: string; author: CastingNoteAuthor; text: string }>
  >({})

  const conflicts = candidateScheduleConflicts(character, candidate.blackoutDates)
  const costPreview = estimateCandidateCastCost(character, candidate.dayRate)
  const isBooked = character.bookedCandidate?.id === candidate.id || consideration.stage === 'booked'
  const demoEmbed = embeddableVideoUrl(candidate.demoReelUrl)
  const demoSafeUrl = safeExternalUrl(candidate.demoReelUrl)
  const imdbSafeUrl = safeExternalUrl(candidate.imdbUrl)
  const profileSafeUrl = safeExternalUrl(candidate.profileUrl)

  const otherRoles = allCharacters.filter(
    (ch) =>
      ch.element.id !== character.element.id &&
      !ch.considerations.some((item) => item.candidateId === candidate.id),
  )

  function patchCandidate(patch: Parameters<typeof onCommand>[0] extends never ? never : Record<string, unknown>) {
    onCommand({
      type: 'update-casting-candidate',
      candidateId: candidate.id,
      patch,
    } as Command)
  }

  function patchConsideration(patch: Record<string, unknown>) {
    onCommand({
      type: 'update-casting-consideration',
      considerationId: consideration.id,
      patch: { ...patch, updatedAt: new Date().toISOString() },
    } as Command)
  }

  async function onUploadHeadshot(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const stored = await storeImageFile(file)
    onCommand({
      type: 'batch',
      commands: [
        { type: 'add-media', hash: stored.hash, media: stored.media },
        { type: 'update-casting-candidate', candidateId: candidate.id, patch: { headshot: stored.hash } },
      ],
    })
    onStatus(`Uploaded headshot for ${candidate.name}.`)
  }

  async function onUploadDemoReel(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const stored = await storeMediaFile(file, 'demo-reel.mp4')
    onCommand({
      type: 'batch',
      commands: [
        { type: 'add-media', hash: stored.hash, media: stored.media },
        {
          type: 'update-casting-candidate',
          candidateId: candidate.id,
          patch: { demoReelMediaHash: stored.hash },
        },
      ],
    })
    onStatus(`Uploaded demo reel for ${candidate.name}.`)
  }

  async function onUploadTapeFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const stored = await storeMediaFile(file, 'audition-tape.mp4')
    onCommand({ type: 'add-media', hash: stored.hash, media: stored.media })
    setTapeMediaHash(stored.hash)
    setTapeMediaName(file.name)
    if (!tapeLabel.trim()) setTapeLabel(file.name.replace(/\.[^.]+$/, ''))
  }

  function addAuditionTape(event: FormEvent) {
    event.preventDefault()
    const label = tapeLabel.trim() || `${tapeRound || 'Audition'} Take ${consideration.auditionTapes.length + 1}`
    const ratingNum = Number(tapeRating)
    const nextTape: CastingAuditionTape = {
      id: newId(),
      label,
      ...(tapeRound.trim() ? { round: tapeRound.trim() } : {}),
      ...(/^\d{4}-\d{2}-\d{2}$/.test(tapeDate) ? { recordedAt: tapeDate } : {}),
      ...(tapeMediaHash ? { mediaHash: tapeMediaHash } : {}),
      ...(tapeUrl.trim() ? { url: tapeUrl.trim() } : {}),
      ...(Number.isInteger(ratingNum) && ratingNum >= 1 && ratingNum <= 5 ? { rating: ratingNum } : {}),
      directorNotes: '',
      castingNotes: '',
      timecodeNotes: [],
    }
    patchConsideration({ auditionTapes: [...consideration.auditionTapes, nextTape] })
    setTapeLabel('')
    setTapeUrl('')
    setTapeMediaHash(undefined)
    setTapeMediaName('')
    onStatus(`Added audition tape "${label}".`)
  }

  function updateTape(tapeId: string, updater: (tape: CastingAuditionTape) => CastingAuditionTape) {
    const next = consideration.auditionTapes.map((tape) => (tape.id === tapeId ? updater(tape) : tape))
    patchConsideration({ auditionTapes: next })
  }

  function removeTape(tapeId: string) {
    patchConsideration({
      auditionTapes: consideration.auditionTapes.filter((tape) => tape.id !== tapeId),
    })
  }

  function addTimecodeNote(tape: CastingAuditionTape) {
    const draft = timecodeDraft[tape.id]
    const text = draft?.text.trim() ?? ''
    if (!text) return
    const nextNote = {
      id: newId(),
      timecode: draft?.timecode.trim() || '0:00',
      author: draft?.author ?? 'director',
      text,
    }
    updateTape(tape.id, (current) => ({
      ...current,
      timecodeNotes: [...(current.timecodeNotes ?? []), nextNote],
    }))
    setTimecodeDraft((prev) => ({
      ...prev,
      [tape.id]: { timecode: '', author: draft?.author ?? 'director', text: '' },
    }))
  }

  function addBlackoutDate() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newBlackoutDate)) return
    const next = [...new Set([...(candidate.blackoutDates ?? []), newBlackoutDate])].sort()
    patchCandidate({ blackoutDates: next })
    setNewBlackoutDate('')
  }

  function removeBlackoutDate(date: string) {
    const next = (candidate.blackoutDates ?? []).filter((d) => d !== date)
    patchCandidate({ blackoutDates: next.length > 0 ? next : null })
  }

  function addCrossRole() {
    if (!crossRoleId) return
    onCommand({
      type: 'add-casting-consideration',
      consideration: {
        id: newId(),
        elementId: crossRoleId,
        candidateId: candidate.id,
        stage: 'idea',
        auditionTapes: [],
        directorNotes: '',
        castingNotes: '',
        updatedAt: new Date().toISOString(),
      },
    })
    const targetName = allCharacters.find((ch) => ch.element.id === crossRoleId)?.element.name ?? 'role'
    setCrossRoleId('')
    onStatus(`Also considering ${candidate.name} for ${targetName}.`)
  }

  return (
    <section className="casting-profile" aria-label={`${copy.castingProfileHeading}: ${candidate.name}`}>
      <div className="casting-profile-nav">
        <button type="button" onClick={onClose}>
          ← {copy.castingProfileClose}
        </button>
        <span className="help">
          Role: <strong>{character.element.name}</strong>
          {project.title ? ` · ${project.title}` : ''}
        </span>
      </div>

      {/* Hero Header */}
      <header className="casting-profile-hero">
        <div className="casting-profile-photo-col">
          <AvatarPortrait candidate={candidate} size="lg" />
          <label className="casting-file-btn">
            {copy.castingUploadHeadshot}
            <input type="file" accept="image/*" onChange={(e) => void onUploadHeadshot(e)} />
          </label>
        </div>

        <div className="casting-profile-hero-main">
          <div className="casting-profile-title-row">
            <label className="casting-name-field">
              <span className="sr-only">{copy.castingCandidateNameLabel}</span>
              <input
                type="text"
                value={candidate.name}
                onChange={(e) => {
                  if (e.target.value.trim()) patchCandidate({ name: e.target.value })
                }}
              />
            </label>
            <RankButtons actorName={candidate.name} rank={consideration.rank} onSelect={onToggleRank} />
          </div>

          <div className="casting-profile-stage-row">
            <label>
              Stage
              <select
                value={consideration.stage}
                onChange={(e) => patchConsideration({ stage: e.target.value as CastingStage })}
              >
                {castingStages.map((stage) => (
                  <option key={stage} value={stage}>
                    {castingStageLabels[stage]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {copy.castingUnionLabel}
              <select
                value={candidate.unionStatus ?? ''}
                onChange={(e) =>
                  patchCandidate({
                    unionStatus: (e.target.value || null) as CastingUnionStatus | null,
                  })
                }
              >
                <option value="">Unspecified</option>
                {castingUnionStatuses.map((status) => (
                  <option key={status} value={status}>
                    {castingUnionLabels[status]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {copy.castingDayRateLabel} ({currency})
              <input
                type="number"
                min={0}
                step={50}
                value={candidate.dayRate ?? ''}
                onChange={(e) => {
                  const raw = e.target.value.trim()
                  if (raw === '') {
                    patchCandidate({ dayRate: null })
                    return
                  }
                  const num = Number(raw)
                  if (Number.isFinite(num) && num >= 0) patchCandidate({ dayRate: num })
                }}
              />
            </label>
            {costPreview ? (
              <span className="casting-cost-pill">
                Est. {formatMoney(costPreview.total, currency)} ({costPreview.paidDays}d)
              </span>
            ) : null}
          </div>

          {/* One-click Book / Sync Bar */}
          <div className="casting-book-bar">
            {isBooked ? (
              <>
                <span className="casting-badge casting-badge-booked">{copy.castingBookedBadge}</span>
                <button type="button" onClick={onUnbook}>
                  {copy.castingUnbookActorAction}
                </button>
              </>
            ) : (
              <>
                <button type="button" className="primary" onClick={() => onBook(includeBudget)}>
                  {copy.castingBookActorAction}
                </button>
                <label className="choice">
                  <input
                    type="checkbox"
                    checked={includeBudget}
                    onChange={(e) => setIncludeBudget(e.target.checked)}
                  />
                  {copy.castingBookIncludeBudget}
                </label>
              </>
            )}
            <button type="button" disabled={exporting} onClick={onExportTalentRelease}>
              {copy.castingExportTalentRelease}
            </button>
            <button type="button" onClick={onSaveToPool}>
              {copy.castingSaveToPoolAction}
            </button>
          </div>

          {/* Live Availability / Conflict Alert */}
          <div className="casting-conflict-banner" data-has-conflict={conflicts.length > 0 ? 'true' : undefined}>
            {conflicts.length > 0 ? (
              <strong>
                {fill(copy.castingConflictWarning, { count: String(conflicts.length) })}:{' '}
                {conflicts.map((hit) => `${hit.dayLabel} (${hit.date})`).join(', ')}
              </strong>
            ) : (
              <span className="help">{copy.castingNoConflicts}</span>
            )}
          </div>
        </div>
      </header>

      {/* Director & Casting Director Notes (Role-Specific) */}
      <section className="casting-section-card">
        <h3>
          Notes for {character.element.name}
        </h3>
        <div className="casting-two-col">
          <label>
            {copy.castingDirectorNotesLabel}
            <textarea
              rows={4}
              placeholder="Performance instincts, tone, direction adjustments, chemistry..."
              value={consideration.directorNotes}
              onChange={(e) => patchConsideration({ directorNotes: e.target.value })}
            />
          </label>
          <label>
            {copy.castingCdNotesLabel}
            <textarea
              rows={4}
              placeholder="Availability, quote notes, agent feedback, callback priority..."
              value={consideration.castingNotes}
              onChange={(e) => patchConsideration({ castingNotes: e.target.value })}
            />
          </label>
        </div>
      </section>

      {/* Audition Tapes */}
      <section className="casting-section-card">
        <h3>
          {copy.castingAuditionTapesHeading} ({consideration.auditionTapes.length})
        </h3>

        {consideration.auditionTapes.length > 0 ? (
          <div className="casting-tape-list">
            {consideration.auditionTapes.map((tape) => {
              const tapeEmbed = embeddableVideoUrl(tape.url)
              const tapeSafe = safeExternalUrl(tape.url)
              const draft = timecodeDraft[tape.id] ?? { timecode: '', author: 'director' as CastingNoteAuthor, text: '' }
              return (
                <article key={tape.id} className="casting-tape-card">
                  <div className="casting-tape-header">
                    <div>
                      <strong>{tape.label}</strong>
                      <span className="help">
                        {tape.round ? ` · ${tape.round}` : ''}
                        {tape.recordedAt ? ` · ${tape.recordedAt}` : ''}
                        {tape.rating ? ` · ${'★'.repeat(tape.rating)}${'☆'.repeat(5 - tape.rating)}` : ''}
                      </span>
                    </div>
                    <div className="casting-tape-header-actions">
                      {tapeSafe ? (
                        <a href={tapeSafe} target="_blank" rel="noreferrer">
                          Open link ↗
                        </a>
                      ) : null}
                      <button type="button" onClick={() => removeTape(tape.id)}>
                        Remove tape
                      </button>
                    </div>
                  </div>

                  {tape.mediaHash ? <MediaPlayer hash={tape.mediaHash} title={tape.label} /> : null}
                  {!tape.mediaHash && tapeEmbed ? (
                    <ExternalVideoPreview embedUrl={tapeEmbed} title={tape.label} />
                  ) : null}

                  <div className="casting-two-col">
                    <label>
                      {copy.castingDirectorNotesLabel}
                      <textarea
                        rows={2}
                        value={tape.directorNotes}
                        onChange={(e) =>
                          updateTape(tape.id, (cur) => ({ ...cur, directorNotes: e.target.value }))
                        }
                      />
                    </label>
                    <label>
                      {copy.castingCdNotesLabel}
                      <textarea
                        rows={2}
                        value={tape.castingNotes}
                        onChange={(e) =>
                          updateTape(tape.id, (cur) => ({ ...cur, castingNotes: e.target.value }))
                        }
                      />
                    </label>
                  </div>

                  {/* Timestamped Moment Notes */}
                  <div className="casting-timecode-box">
                    {(tape.timecodeNotes ?? []).length > 0 ? (
                      <ul className="casting-timecode-list">
                        {(tape.timecodeNotes ?? []).map((note) => (
                          <li key={note.id}>
                            <span className="casting-mini-pill">{note.timecode}</span>
                            <span className="casting-mini-pill">{note.author}</span>
                            <span>{note.text}</span>
                            <button
                              type="button"
                              aria-label={`Delete moment ${note.timecode}`}
                              onClick={() =>
                                updateTape(tape.id, (cur) => ({
                                  ...cur,
                                  timecodeNotes: (cur.timecodeNotes ?? []).filter((n) => n.id !== note.id),
                                }))
                              }
                            >
                              ×
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    <div className="casting-timecode-form">
                      <label>
                        {copy.castingTimecodeLabel}
                        <input
                          type="text"
                          placeholder="0:42"
                          value={draft.timecode}
                          onChange={(e) =>
                            setTimecodeDraft((prev) => ({
                              ...prev,
                              [tape.id]: { ...draft, timecode: e.target.value },
                            }))
                          }
                        />
                      </label>
                      <label>
                        {copy.castingTimecodeAuthor}
                        <select
                          value={draft.author}
                          onChange={(e) =>
                            setTimecodeDraft((prev) => ({
                              ...prev,
                              [tape.id]: { ...draft, author: e.target.value as CastingNoteAuthor },
                            }))
                          }
                        >
                          {castingNoteAuthors.map((author) => (
                            <option key={author} value={author}>
                              {author}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="casting-grow">
                        {copy.castingTimecodeText}
                        <input
                          type="text"
                          placeholder="e.g. Nailed the emotional turn"
                          value={draft.text}
                          onChange={(e) =>
                            setTimecodeDraft((prev) => ({
                              ...prev,
                              [tape.id]: { ...draft, text: e.target.value },
                            }))
                          }
                        />
                      </label>
                      <button type="button" onClick={() => addTimecodeNote(tape)}>
                        {copy.castingTimecodeAdd}
                      </button>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        ) : (
          <p className="help">No audition tapes attached yet. Upload a local self-tape or paste a link below.</p>
        )}

        <form className="casting-add-tape-form" onSubmit={addAuditionTape}>
          <h4>{copy.castingAddTapeHeading}</h4>
          <div className="casting-form-row">
            <label>
              {copy.castingTapeLabel}
              <input
                type="text"
                placeholder="Self-Tape Take 1"
                value={tapeLabel}
                onChange={(e) => setTapeLabel(e.target.value)}
              />
            </label>
            <label>
              {copy.castingTapeRound}
              <input
                type="text"
                placeholder="Self-Tape / Callback"
                value={tapeRound}
                onChange={(e) => setTapeRound(e.target.value)}
              />
            </label>
            <label>
              {copy.castingTapeDate}
              <input type="date" value={tapeDate} onChange={(e) => setTapeDate(e.target.value)} />
            </label>
            <label>
              {copy.castingTapeRating}
              <select value={tapeRating} onChange={(e) => setTapeRating(e.target.value)}>
                <option value="5">5 ★</option>
                <option value="4">4 ★</option>
                <option value="3">3 ★</option>
                <option value="2">2 ★</option>
                <option value="1">1 ★</option>
              </select>
            </label>
          </div>
          <div className="casting-form-row">
            <label className="casting-grow">
              {copy.castingTapeUrl}
              <input
                type="url"
                placeholder="https://vimeo.com/... or YouTube / Actors Access link"
                value={tapeUrl}
                onChange={(e) => setTapeUrl(e.target.value)}
              />
            </label>
            <label className="casting-file-btn">
              {tapeMediaName ? `Attached: ${tapeMediaName}` : copy.castingTapeFile}
              <input type="file" accept="video/*,audio/*" onChange={(e) => void onUploadTapeFile(e)} />
            </label>
            <button type="submit" className="primary">
              {copy.castingTapeAddAction}
            </button>
          </div>
        </form>
      </section>

      {/* Demo Reel */}
      <section className="casting-section-card">
        <h3>{copy.castingDemoReelHeading}</h3>
        <div className="casting-form-row">
          <label className="casting-grow">
            {copy.castingDemoReelUrlLabel}
            <input
              type="url"
              placeholder="https://vimeo.com/... or YouTube / reel website"
              value={candidate.demoReelUrl ?? ''}
              onChange={(e) => patchCandidate({ demoReelUrl: e.target.value || null })}
            />
          </label>
          <label className="casting-file-btn">
            {copy.castingUploadDemoReel}
            <input type="file" accept="video/*,audio/*" onChange={(e) => void onUploadDemoReel(e)} />
          </label>
          {demoSafeUrl ? (
            <a className="casting-ext-link" href={demoSafeUrl} target="_blank" rel="noreferrer">
              Open reel ↗
            </a>
          ) : null}
        </div>
        {candidate.demoReelMediaHash ? (
          <MediaPlayer hash={candidate.demoReelMediaHash} title={`${candidate.name} demo reel`} />
        ) : demoEmbed ? (
          <ExternalVideoPreview embedUrl={demoEmbed} title={`${candidate.name} demo reel`} />
        ) : null}
      </section>

      {/* Bio, Representation, Logistics & Blackouts */}
      <section className="casting-section-card">
        <h3>Bio & actor details</h3>
        <label>
          {copy.castingBioLabel}
          <textarea
            rows={4}
            placeholder="Credits, training, strengths, background..."
            value={candidate.bio}
            onChange={(e) => patchCandidate({ bio: e.target.value })}
          />
        </label>

        <div className="casting-form-row">
          <label>
            {copy.castingRepLabel}
            <input
              type="text"
              placeholder="Agency / Manager name & contact"
              value={candidate.representation ?? ''}
              onChange={(e) => patchCandidate({ representation: e.target.value || null })}
            />
          </label>
          <label>
            Email
            <input
              type="email"
              value={candidate.email ?? ''}
              onChange={(e) => patchCandidate({ email: e.target.value || null })}
            />
          </label>
          <label>
            Phone
            <input
              type="tel"
              value={candidate.phone ?? ''}
              onChange={(e) => patchCandidate({ phone: e.target.value || null })}
            />
          </label>
        </div>

        <div className="casting-form-row">
          <label>
            {copy.castingLocationLabel}
            <input
              type="text"
              placeholder="City / State"
              value={candidate.location ?? ''}
              onChange={(e) => patchCandidate({ location: e.target.value || null })}
            />
          </label>
          <label>
            {copy.castingRoleAgeLabel}
            <input
              type="text"
              placeholder="e.g. 25–32"
              value={candidate.ageRange ?? ''}
              onChange={(e) => patchCandidate({ ageRange: e.target.value || null })}
            />
          </label>
          <label className="choice">
            <input
              type="checkbox"
              checked={Boolean(candidate.localHire)}
              onChange={(e) => patchCandidate({ localHire: e.target.checked })}
            />
            {copy.castingLocalHireLabel}
          </label>
        </div>

        <div className="casting-form-row">
          <label>
            {copy.castingSkillsLabel}
            <input
              type="text"
              placeholder="Languages, accents, stunts, instruments, driving..."
              value={candidate.skills ?? ''}
              onChange={(e) => patchCandidate({ skills: e.target.value || null })}
            />
          </label>
          <label>
            {copy.castingSizesLabel}
            <input
              type="text"
              placeholder="Height, shirt, waist/inseam, shoe..."
              value={candidate.sizes ?? ''}
              onChange={(e) => patchCandidate({ sizes: e.target.value || null })}
            />
          </label>
        </div>

        <div className="casting-form-row">
          <label>
            {copy.castingImdbLabel}
            <input
              type="url"
              placeholder="https://www.imdb.com/name/..."
              value={candidate.imdbUrl ?? ''}
              onChange={(e) => patchCandidate({ imdbUrl: e.target.value || null })}
            />
          </label>
          <label>
            {copy.castingProfileLinkLabel}
            <input
              type="url"
              placeholder="Actors Access / Backstage / Website"
              value={candidate.profileUrl ?? ''}
              onChange={(e) => patchCandidate({ profileUrl: e.target.value || null })}
            />
          </label>
          <div className="casting-profile-links">
            {imdbSafeUrl ? (
              <a href={imdbSafeUrl} target="_blank" rel="noreferrer">
                IMDb ↗
              </a>
            ) : null}
            {profileSafeUrl ? (
              <a href={profileSafeUrl} target="_blank" rel="noreferrer">
                Profile ↗
              </a>
            ) : null}
          </div>
        </div>

        {/* Availability / Blackout dates */}
        <div className="casting-blackout-block">
          <h4>{copy.blackoutDates}</h4>
          <div className="casting-form-row">
            <label>
              <span className="sr-only">{copy.blackoutDateInput}</span>
              <input
                type="date"
                value={newBlackoutDate}
                onChange={(e) => setNewBlackoutDate(e.target.value)}
              />
            </label>
            <button type="button" onClick={addBlackoutDate}>
              {copy.addBlackoutDate}
            </button>
          </div>
          {(candidate.blackoutDates ?? []).length > 0 ? (
            <div className="casting-chip-row">
              {(candidate.blackoutDates ?? []).map((date) => (
                <span key={date} className="casting-mini-pill">
                  {date}
                  <button
                    type="button"
                    aria-label={fill(copy.removeBlackoutDate, { date })}
                    onClick={() => removeBlackoutDate(date)}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : (
            <p className="help">{copy.noBlackoutDates}</p>
          )}
        </div>

        {/* General Actor Notes across roles */}
        <div className="casting-two-col">
          <label>
            {copy.castingGeneralDirectorNotes}
            <textarea
              rows={2}
              value={candidate.directorNotes}
              onChange={(e) => patchCandidate({ directorNotes: e.target.value })}
            />
          </label>
          <label>
            {copy.castingGeneralCdNotes}
            <textarea
              rows={2}
              value={candidate.castingNotes}
              onChange={(e) => patchCandidate({ castingNotes: e.target.value })}
            />
          </label>
        </div>
      </section>

      {/* Cross-role & Danger Footer */}
      <footer className="casting-profile-footer">
        {otherRoles.length > 0 ? (
          <div className="casting-cross-role">
            <label>
              {copy.castingCrossRoleLabel}
              <select value={crossRoleId} onChange={(e) => setCrossRoleId(e.target.value)}>
                <option value="">Choose character…</option>
                {otherRoles.map((ch) => (
                  <option key={ch.element.id} value={ch.element.id}>
                    {ch.element.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" disabled={!crossRoleId} onClick={addCrossRole}>
              {copy.castingCrossRoleAction}
            </button>
          </div>
        ) : null}

        <div className="casting-danger-actions">
          <button
            type="button"
            onClick={() => {
              onCommand({ type: 'remove-casting-consideration', considerationId: consideration.id })
              onClose()
            }}
          >
            {copy.castingRemoveFromRole}
          </button>
          <button
            type="button"
            className="danger"
            onClick={() => {
              onCommand({ type: 'remove-casting-candidate', candidateId: candidate.id })
              onClose()
            }}
          >
            {copy.castingDeleteProfile}
          </button>
        </div>
      </footer>
    </section>
  )
}

function EnsembleBoard({
  characters,
  candidatesById,
  mode,
  onMode,
  pickedIds,
  onTogglePick,
  onClearPicks,
  onOpenProfile,
  exporting,
  onExportPdf,
}: {
  characters: CastCharacterSummary[]
  candidatesById: ReadonlyMap<string, CastingCandidate>
  mode: EnsembleMode
  onMode: (mode: EnsembleMode) => void
  pickedIds: string[]
  onTogglePick: (id: string) => void
  onClearPicks: () => void
  onOpenProfile: (considerationId: string, elementId: string) => void
  exporting: boolean
  onExportPdf: (mode: 'shortlist' | CastingRank) => void
}) {
  const shownChars =
    pickedIds.length > 0 ? characters.filter((ch) => pickedIds.includes(ch.element.id)) : characters

  return (
    <section className="casting-ensemble" aria-label={copy.castingTabEnsemble}>
      <div className="casting-toolbar">
        <div className="casting-rank-group" role="group" aria-label={copy.castingEnsembleModeLabel}>
          {(
            [
              ['top3', copy.castingEnsembleTop3],
              ['booked-1st', copy.castingEnsembleBookedOr1st],
              [2, copy.castingEnsembleRank2],
              [3, copy.castingEnsembleRank3],
            ] as const
          ).map(([val, label]) => (
            <button
              key={String(val)}
              type="button"
              aria-pressed={mode === val}
              className={mode === val ? 'primary' : undefined}
              onClick={() => onMode(val)}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={exporting || characters.length === 0}
          onClick={() => onExportPdf(mode === 2 || mode === 3 ? mode : 'shortlist')}
        >
          {copy.castingExportEnsemblePdf}
        </button>
      </div>

      {/* Chemistry subset picker */}
      {characters.length > 1 ? (
        <div className="casting-chemistry-filter">
          <span className="help">Chemistry group filter:</span>
          {characters.map((ch) => {
            const active = pickedIds.includes(ch.element.id)
            return (
              <button
                key={ch.element.id}
                type="button"
                aria-pressed={active}
                className={active ? 'casting-chip-active' : undefined}
                onClick={() => onTogglePick(ch.element.id)}
              >
                {ch.element.name}
              </button>
            )
          })}
          {pickedIds.length > 0 ? (
            <button type="button" onClick={onClearPicks}>
              Show all
            </button>
          ) : null}
        </div>
      ) : null}

      {shownChars.length === 0 ? (
        <p className="help">{copy.castingNoCharacters}</p>
      ) : mode === 'top3' ? (
        <div className="casting-matrix">
          {shownChars.map((ch) => (
            <div key={ch.element.id} className="casting-matrix-row">
              <div className="casting-matrix-role">
                <strong>
                  {ch.element.castId !== undefined ? `#${ch.element.castId} ` : ''}
                  {ch.element.name}
                </strong>
                <span className="help">
                  {ch.sceneCount} sc · {ch.workDays}d
                </span>
              </div>
              <div className="casting-matrix-slots">
                {castingRanks.map((rank) => {
                  const cons = ch.considerations.find((item) => item.rank === rank)
                  const cand = cons ? candidatesById.get(cons.candidateId) : undefined
                  return (
                    <div key={rank} className="casting-matrix-cell">
                      <span className="casting-rank-tag">{castingRankLabels[rank]}</span>
                      {cand && cons ? (
                        <button
                          type="button"
                          className="casting-shortlist-pick"
                          onClick={() => onOpenProfile(cons.id, ch.element.id)}
                        >
                          <AvatarPortrait candidate={cand} size="md" />
                          <span>
                            <strong>{cand.name}</strong>
                            <small>{castingStageLabels[cons.stage]}</small>
                          </span>
                        </button>
                      ) : (
                        <span className="help">—</span>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="casting-face-grid">
          {shownChars.map((ch) => {
            const cons =
              mode === 'booked-1st'
                ? ch.considerations.find((item) => item.stage === 'booked') ??
                  ch.considerations.find((item) => item.rank === 1)
                : ch.considerations.find((item) => item.rank === mode)
            const cand = cons ? candidatesById.get(cons.candidateId) : undefined
            return (
              <article key={ch.element.id} className="casting-face-card">
                <div className="casting-ensemble-card-role">
                  <strong>
                    {ch.element.castId !== undefined ? `#${ch.element.castId} ` : ''}
                    {ch.element.name}
                  </strong>
                  {ch.brief?.ageRange ? <span className="help">{ch.brief.ageRange}</span> : null}
                </div>
                {cand && cons ? (
                  <button
                    type="button"
                    className="casting-face-card-trigger"
                    onClick={() => onOpenProfile(cons.id, ch.element.id)}
                  >
                    <div className="casting-face-portrait-wrap">
                      <AvatarPortrait candidate={cand} size="lg" />
                    </div>
                    <div className="casting-face-info">
                      <h3>{cand.name}</h3>
                      <span className="casting-stage-pill">{castingStageLabels[cons.stage]}</span>
                    </div>
                  </button>
                ) : (
                  <p className="help casting-empty-slot">No actor selected</p>
                )}
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}

function CompareView({
  characters,
  activeChar,
  onSelectChar,
  candidatesById,
  leftId,
  rightId,
  onLeft,
  onRight,
  currency,
  onToggleRank,
  onOpenProfile,
}: {
  characters: CastCharacterSummary[]
  activeChar: CastCharacterSummary | undefined
  onSelectChar: (id: string) => void
  candidatesById: ReadonlyMap<string, CastingCandidate>
  leftId: string
  rightId: string
  onLeft: (id: string) => void
  onRight: (id: string) => void
  currency: string
  onToggleRank: (elementId: string, candidateId: string, rank: CastingRank, current?: CastingRank) => void
  onOpenProfile: (considerationId: string) => void
}) {
  const options = activeChar?.considerations ?? []
  const left = options.find((item) => item.id === leftId) ?? options[0]
  const right =
    options.find((item) => item.id === rightId && item.id !== left?.id) ??
    options.find((item) => item.id !== left?.id)

  return (
    <section className="casting-compare" aria-label={copy.castingTabCompare}>
      <div className="casting-form-row">
        <label>
          Character
          <select value={activeChar?.element.id ?? ''} onChange={(e) => onSelectChar(e.target.value)}>
            {characters.map((ch) => (
              <option key={ch.element.id} value={ch.element.id}>
                {ch.element.name} ({ch.considerations.length})
              </option>
            ))}
          </select>
        </label>
        <label>
          {copy.castingCompareLeft}
          <select value={left?.id ?? ''} onChange={(e) => onLeft(e.target.value)}>
            {options.map((cons) => (
              <option key={cons.id} value={cons.id}>
                {candidatesById.get(cons.candidateId)?.name ?? cons.candidateId}
              </option>
            ))}
          </select>
        </label>
        <label>
          {copy.castingCompareRight}
          <select value={right?.id ?? ''} onChange={(e) => onRight(e.target.value)}>
            {options.map((cons) => (
              <option key={cons.id} value={cons.id}>
                {candidatesById.get(cons.candidateId)?.name ?? cons.candidateId}
              </option>
            ))}
          </select>
        </label>
      </div>

      {!activeChar || !left || !right ? (
        <p className="help">{copy.castingCompareEmpty}</p>
      ) : (
        <div className="casting-two-col">
          {[left, right].map((cons) => {
            const cand = candidatesById.get(cons.candidateId)
            if (!cand) return null
            const conflicts = candidateScheduleConflicts(activeChar, cand.blackoutDates)
            const firstTape = cons.auditionTapes[0]
            return (
              <article key={cons.id} className="casting-section-card">
                <div className="casting-compare-head">
                  <AvatarPortrait candidate={cand} size="md" />
                  <div>
                    <h3>{cand.name}</h3>
                    <p className="help">
                      {castingStageLabels[cons.stage]}
                      {cand.unionStatus ? ` · ${castingUnionLabels[cand.unionStatus]}` : ''}
                      {cand.dayRate !== undefined ? ` · ${formatMoney(cand.dayRate, currency)}/d` : ''}
                    </p>
                  </div>
                </div>

                <div className="casting-compare-actions">
                  <RankButtons
                    actorName={cand.name}
                    rank={cons.rank}
                    onSelect={(rank) => onToggleRank(activeChar.element.id, cand.id, rank, cons.rank)}
                  />
                  <button type="button" onClick={() => onOpenProfile(cons.id)}>
                    Open profile
                  </button>
                </div>

                {conflicts.length > 0 ? (
                  <p className="casting-badge casting-badge-conflict">
                    {fill(copy.castingConflictWarning, { count: String(conflicts.length) })}
                  </p>
                ) : (
                  <p className="help">{copy.castingNoConflicts}</p>
                )}

                {firstTape?.mediaHash ? (
                  <MediaPlayer hash={firstTape.mediaHash} title={firstTape.label} />
                ) : null}

                <div>
                  <strong>{copy.castingDirectorNotesLabel}</strong>
                  <p>{cons.directorNotes.trim() || cand.directorNotes.trim() || '—'}</p>
                </div>
                <div>
                  <strong>{copy.castingCdNotesLabel}</strong>
                  <p>{cons.castingNotes.trim() || cand.castingNotes.trim() || '—'}</p>
                </div>
                <div>
                  <strong>{copy.castingBioLabel}</strong>
                  <p>{cand.bio.trim() || '—'}</p>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}

function TalentPoolView({
  pool,
  search,
  onSearch,
  activeChar,
  projectCandidateCount,
  onAddToRole,
  onSaveAllProject,
  onDeleteFromPool,
}: {
  pool: CastingCandidate[]
  search: string
  onSearch: (value: string) => void
  activeChar: CastCharacterSummary | undefined
  projectCandidateCount: number
  onAddToRole: (cand: CastingCandidate) => void
  onSaveAllProject: () => void
  onDeleteFromPool: (id: string) => void
}) {
  const needle = search.trim().toLowerCase()
  const filtered = pool.filter((cand) => {
    if (!needle) return true
    return [cand.name, cand.bio, cand.location ?? '', cand.skills ?? '', cand.representation ?? '']
      .join(' ')
      .toLowerCase()
      .includes(needle)
  })

  return (
    <section className="casting-pool" aria-label={copy.castingTabTalentPool}>
      <div className="casting-toolbar">
        <label>
          <span className="sr-only">{copy.castingSearchCandidates}</span>
          <input
            type="search"
            placeholder="Search saved actors across all projects…"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
          />
        </label>
        <button type="button" disabled={projectCandidateCount === 0} onClick={onSaveAllProject}>
          {copy.castingSaveAllToPool}
        </button>
      </div>

      {filtered.length === 0 ? (
        <p className="help">{copy.castingPoolEmpty}</p>
      ) : (
        <div className="casting-face-grid">
          {filtered.map((cand) => (
            <article key={cand.id} className="casting-face-card">
              <div className="casting-face-info">
                <div className="casting-compare-head">
                  <AvatarPortrait candidate={cand} size="md" />
                  <div>
                    <h3>{cand.name}</h3>
                    <p className="help">
                      {cand.unionStatus ? castingUnionLabels[cand.unionStatus] : ''}
                      {cand.location ? ` · ${cand.location}` : ''}
                    </p>
                  </div>
                </div>
                {cand.bio.trim() ? <p className="casting-note-preview">{cand.bio}</p> : null}
              </div>
              <div className="casting-card-footer">
                {activeChar ? (
                  <button type="button" className="primary" onClick={() => onAddToRole(cand)}>
                    {fill(copy.castingPoolAddToRole, { role: activeChar.element.name })}
                  </button>
                ) : null}
                <button type="button" onClick={() => onDeleteFromPool(cand.id)}>
                  Remove
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

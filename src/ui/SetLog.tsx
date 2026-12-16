import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { saveTakeLogCsv } from '../export/set-log-csv'
import {
  gearOwnerships,
  newId,
  shotLenses,
  type AtomicCommand,
  type Command,
  type Contact,
  type DailyProductionReport,
  type GearItem,
  type GearOwnership,
  type Project,
  type TakeLog,
} from '../model'
import {
  dealMemoPdf,
  locationReleasePdf,
  saveReleasePdf,
  talentReleasePdf,
} from '../pdf/releases'
import { loadScriptFont } from '../pdf/script'
import { dprPdf, gearPackPdf, saveDprPdf, saveGearPackPdf } from '../pdf/set-log'
import { shootDays } from '../schedule/days'
import {
  calculateDprProgress,
  formatEighths,
  nextTakeNumber,
  summarizeGear,
} from '../shoot/dpr'
import { listContacts } from '../store/db'
import { contributeContextMenu, copyTextToClipboard } from './context-menu'
import {
  InlineInput,
  SegmentedControl,
  StepperInput,
  type SegmentedOption,
} from './controls'
import { copy, fill } from './copy'
import { MediaThumb } from './media'
import { storeImageFile, type StoredImageResult } from './media-store'
import { setExporting as markExporting } from './update'

type SetLogTab = 'dpr' | 'takes' | 'gear' | 'releases'
type ReleaseDocKind = 'talent' | 'location' | 'deal'
type GearOwnershipFilter = 'all' | GearOwnership

const defaultDepartments = [
  'Camera',
  'Grip & Electric',
  'Sound',
  'Production',
  'Art',
  'Wardrobe',
  'Hair & Makeup',
  'Locations',
  'Directing',
] as const

const quickLensChips = ['18mm', '24mm', '35mm', '50mm', '85mm', '135mm'] as const

const ownershipLabels: Record<GearOwnership, string> = {
  owned: copy.gearOwned,
  rented: copy.gearRented,
  borrowed: copy.gearBorrowed,
}

const ownershipOptions: readonly SegmentedOption<GearOwnership>[] = gearOwnerships.map((kind) => ({
  value: kind,
  label: ownershipLabels[kind],
}))

const ownershipFilterOptions: readonly SegmentedOption<GearOwnershipFilter>[] = [
  { value: 'all', label: copy.gearAllOwnership },
  ...ownershipOptions,
]

const releaseDocOptions: readonly SegmentedOption<ReleaseDocKind>[] = [
  { value: 'talent', label: copy.releaseTalentHeading },
  { value: 'location', label: copy.releaseLocationHeading },
  { value: 'deal', label: copy.releaseDealMemoHeading },
]

export function SetLog({
  project,
  onCommand,
}: {
  project: Project | undefined
  onCommand: (command: Command) => void
}) {
  if (!project) {
    return <p>{copy.setLogNoProject}</p>
  }
  return <SetLogWorkspace key={project.id} project={project} onCommand={onCommand} />
}

function SetLogWorkspace({
  project,
  onCommand,
}: {
  project: Project
  onCommand: (command: Command) => void
}) {
  const [tab, setTab] = useState<SetLogTab>('dpr')
  const [statusMessage, setStatusMessage] = useState('')
  const [contacts, setContacts] = useState<Contact[]>([])
  const baseId = useId()

  useEffect(() => {
    let cancel = false
    listContacts()
      .then((rows) => {
        if (!cancel) setContacts(rows)
      })
      .catch(() => {
        if (!cancel) setContacts([])
      })
    return () => {
      cancel = true
    }
  }, [])

  const tabs: { id: SetLogTab; label: string }[] = [
    { id: 'dpr', label: copy.setLogTabDpr },
    { id: 'takes', label: copy.setLogTabTakes },
    { id: 'gear', label: copy.setLogTabGear },
    { id: 'releases', label: copy.setLogTabReleases },
  ]

  return (
    <div className="setlog-screen">
      <div className="elements-tabs" role="tablist" aria-label="Set log sections">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`${baseId}-tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`${baseId}-panel-${item.id}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {statusMessage ? (
        <p className="status-banner" role="status">
          {statusMessage}
        </p>
      ) : null}

      <div
        role="tabpanel"
        id={`${baseId}-panel-${tab}`}
        aria-labelledby={`${baseId}-tab-${tab}`}
      >
        {tab === 'dpr' ? (
          <DprTab project={project} onCommand={onCommand} onStatus={setStatusMessage} />
        ) : null}
        {tab === 'takes' ? (
          <TakeLogTab project={project} onCommand={onCommand} onStatus={setStatusMessage} />
        ) : null}
        {tab === 'gear' ? (
          <GearPackTab project={project} onCommand={onCommand} onStatus={setStatusMessage} />
        ) : null}
        {tab === 'releases' ? (
          <ReleasesTab project={project} contacts={contacts} onStatus={setStatusMessage} />
        ) : null}
      </div>
    </div>
  )
}

function DprTab({
  project,
  onCommand,
  onStatus,
}: {
  project: Project
  onCommand: (command: Command) => void
  onStatus: (message: string) => void
}) {
  const days = useMemo(() => shootDays(project), [project])
  const [pickedDayId, setPickedDayId] = useState('')
  const [exporting, setExporting] = useState(false)
  const busy = useRef(false)

  const activeDayId = days.some((day) => day.dayId === pickedDayId)
    ? pickedDayId
    : (days[0]?.dayId ?? '')

  const progress = useMemo(
    () => (activeDayId ? calculateDprProgress(project, activeDayId) : null),
    [activeDayId, project],
  )

  if (days.length === 0 || !progress) {
    return (
      <section className="setlog-panel">
        <p>{copy.dprNoDays}</p>
      </section>
    )
  }

  const currentProgress = progress
  const report = currentProgress.report
  const callSheetGeneralCall =
    project.callSheets
      .find(
        (sheet) =>
          sheet.dayId === currentProgress.day.dayId &&
          sheet.scheduleId === currentProgress.scheduleId,
      )
      ?.generalCall.trim() ?? ''

  function upsertDpr(patch: {
    completedSceneIds?: string[]
    completedShotIds?: string[]
    crewCall?: string | null
    firstShot?: string | null
    mealIn?: string | null
    mealOut?: string | null
    secondMealIn?: string | null
    secondMealOut?: string | null
    cameraWrap?: string | null
    delays?: string
    notes?: string
  }) {
    if (report) {
      onCommand({ type: 'update-dpr', reportId: report.id, patch })
      return
    }
    const nextReport: DailyProductionReport = {
      id: newId(),
      dayId: currentProgress.day.dayId,
      scheduleId: currentProgress.scheduleId,
      ...(currentProgress.day.date ? { date: currentProgress.day.date } : {}),
      ...(patch.crewCall ? { crewCall: patch.crewCall } : {}),
      ...(patch.firstShot ? { firstShot: patch.firstShot } : {}),
      ...(patch.mealIn ? { mealIn: patch.mealIn } : {}),
      ...(patch.mealOut ? { mealOut: patch.mealOut } : {}),
      ...(patch.secondMealIn ? { secondMealIn: patch.secondMealIn } : {}),
      ...(patch.secondMealOut ? { secondMealOut: patch.secondMealOut } : {}),
      ...(patch.cameraWrap ? { cameraWrap: patch.cameraWrap } : {}),
      completedSceneIds: patch.completedSceneIds ?? [],
      completedShotIds: patch.completedShotIds ?? [],
      delays: patch.delays ?? '',
      notes: patch.notes ?? '',
    }
    onCommand({ type: 'add-dpr', report: nextReport })
  }

  function toggleScene(sceneId: string, checked: boolean) {
    const existing = report?.completedSceneIds ?? []
    const next = checked
      ? [...existing, sceneId]
      : existing.filter((id) => id !== sceneId)
    upsertDpr({ completedSceneIds: next })
  }

  function toggleShot(shotId: string, checked: boolean) {
    const existing = report?.completedShotIds ?? []
    const next = checked
      ? [...existing, shotId]
      : existing.filter((id) => id !== shotId)
    upsertDpr({ completedShotIds: next })
  }

  async function onExportDprPdf() {
    if (busy.current) return
    busy.current = true
    setExporting(true)
    onStatus('')
    markExporting(true)
    const timer = window.setTimeout(() => onStatus(copy.buildingPdf), 1000)
    try {
      const fontBytes = await loadScriptFont()
      const bytes = await dprPdf(project, currentProgress.day.dayId, fontBytes, currentProgress.scheduleId)
      const saved = await saveDprPdf(bytes, project.title, currentProgress.day.label)
      if (saved === 'saved') onStatus(copy.dprPdfSaved)
    } catch {
      onStatus(copy.pdfFailed)
    } finally {
      window.clearTimeout(timer)
      busy.current = false
      setExporting(false)
      markExporting(false)
    }
  }

  const logFormKey = [
    currentProgress.day.dayId,
    report?.id ?? 'new',
    report?.crewCall ?? '',
    report?.firstShot ?? '',
    report?.mealIn ?? '',
    report?.mealOut ?? '',
    report?.secondMealIn ?? '',
    report?.secondMealOut ?? '',
    report?.cameraWrap ?? '',
    report?.delays ?? '',
    report?.notes ?? '',
  ].join('\0')

  return (
    <div className="setlog-stack">
      <section className="budget-summary-bar" aria-label="Daily progress summary">
        <div className="ui-row-between">
          {days.length <= 8 ? (
            <div className="ui-chip-bar" role="group" aria-label={copy.shootDay}>
              {days.map((day) => (
                <button
                  key={day.dayId}
                  type="button"
                  className="ui-chip-btn"
                  aria-pressed={day.dayId === currentProgress.day.dayId}
                  onClick={() => setPickedDayId(day.dayId)}
                >
                  {day.date ? `${day.label} · ${day.date}` : day.label}
                </button>
              ))}
            </div>
          ) : (
            <select
              className="ui-select-pill"
              aria-label={copy.shootDay}
              value={currentProgress.day.dayId}
              onChange={(event) => setPickedDayId(event.target.value)}
            >
              {days.map((day) => (
                <option key={day.dayId} value={day.dayId}>
                  {day.date ? `${day.label} (${day.date})` : day.label}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className="primary"
            disabled={exporting}
            onClick={() => void onExportDprPdf()}
          >
            {copy.dprExportPdf}
          </button>
        </div>

        <div className="budget-stat-grid">
          <div className="budget-stat">
            <span className="budget-stat-label">{copy.dprScenesShot}</span>
            <strong className="budget-stat-value" data-testid="dpr-scenes-shot">
              {currentProgress.scenesShot} / {currentProgress.scenesTotal}
            </strong>
          </div>
          <div className="budget-stat">
            <span className="budget-stat-label">{copy.dprPagesShot}</span>
            <strong className="budget-stat-value" data-testid="dpr-pages-shot">
              {formatEighths(currentProgress.eighthsShot)} / {formatEighths(currentProgress.eighthsTotal)}
            </strong>
            <span className="setlog-stat-sub">
              {currentProgress.eighthsShot} / {currentProgress.eighthsTotal} eighths
            </span>
          </div>
          <div className="budget-stat budget-stat-accent">
            <span className="budget-stat-label">{copy.dprShotsCompleted}</span>
            <strong className="budget-stat-value" data-testid="dpr-shots-completed">
              {currentProgress.shotsCompleted} / {currentProgress.shotsTotal}
            </strong>
          </div>
        </div>
      </section>

      <div className="setlog-columns">
        <section className="calendar-card" aria-label={copy.dprScheduledScenes}>
          <h2>{copy.dprScheduledScenes}</h2>
          {currentProgress.scenes.length === 0 ? (
            <p className="help">{copy.dprNoScenes}</p>
          ) : (
            <ul className="setlog-checklist">
              {currentProgress.scenes.map(({ scene, completed }) => (
                <li key={scene.id} className="setlog-check-row" data-done={completed ? 'true' : undefined}>
                  <label className="prep-task-check">
                    <input
                      type="checkbox"
                      checked={completed}
                      onChange={(event) => toggleScene(scene.id, event.target.checked)}
                    />
                    <span className="setlog-check-title">
                      <strong>Sc. {scene.number}</strong> — {scene.heading}
                    </span>
                  </label>
                  <span className="setlog-badge">{formatEighths(scene.eighths)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="calendar-card" aria-label={copy.dprPlannedShots}>
          <h2>{copy.dprPlannedShots}</h2>
          {currentProgress.plannedShots.length === 0 ? (
            <p className="help">{copy.dprNoPlannedShots}</p>
          ) : (
            <ul className="setlog-checklist">
              {currentProgress.plannedShots.map((planned) => {
                const done = currentProgress.completedShotIds.has(planned.shot.id)
                const specs = [planned.shot.size, planned.shot.lens, planned.shot.movement]
                  .filter((part) => part.trim().length > 0)
                  .join(' · ')
                return (
                  <li key={planned.shot.id} className="setlog-check-row" data-done={done ? 'true' : undefined}>
                    <label className="prep-task-check">
                      <input
                        type="checkbox"
                        checked={done}
                        onChange={(event) => toggleShot(planned.shot.id, event.target.checked)}
                      />
                      <span className="setlog-check-title">
                        <strong>
                          Sc. {planned.sceneNumber} · Shot {planned.shot.number}
                        </strong>
                        {planned.shot.description ? `: ${planned.shot.description}` : ''}
                      </span>
                    </label>
                    {specs ? <span className="setlog-badge">{specs}</span> : null}
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>

      <DprLogForm
        key={logFormKey}
        report={report}
        callSheetGeneralCall={callSheetGeneralCall}
        onSave={(values) => {
          upsertDpr(values)
          onStatus(copy.dprSaved)
        }}
        onBlurCommit={(values) => {
          upsertDpr(values)
        }}
      />
    </div>
  )
}

function DprLogForm({
  report,
  callSheetGeneralCall,
  onSave,
  onBlurCommit,
}: {
  report: DailyProductionReport | undefined
  callSheetGeneralCall: string
  onSave: (values: {
    crewCall: string | null
    firstShot: string | null
    mealIn: string | null
    mealOut: string | null
    secondMealIn: string | null
    secondMealOut: string | null
    cameraWrap: string | null
    delays: string
    notes: string
  }) => void
  onBlurCommit: (values: {
    crewCall: string | null
    firstShot: string | null
    mealIn: string | null
    mealOut: string | null
    secondMealIn: string | null
    secondMealOut: string | null
    cameraWrap: string | null
    delays: string
    notes: string
  }) => void
}) {
  const baseId = useId()
  const [crewCall, setCrewCall] = useState(report?.crewCall ?? '')
  const [firstShot, setFirstShot] = useState(report?.firstShot ?? '')
  const [mealIn, setMealIn] = useState(report?.mealIn ?? '')
  const [mealOut, setMealOut] = useState(report?.mealOut ?? '')
  const [secondMealIn, setSecondMealIn] = useState(report?.secondMealIn ?? '')
  const [secondMealOut, setSecondMealOut] = useState(report?.secondMealOut ?? '')
  const [cameraWrap, setCameraWrap] = useState(report?.cameraWrap ?? '')
  const [delays, setDelays] = useState(report?.delays ?? '')
  const [notes, setNotes] = useState(report?.notes ?? '')
  const [showSecondMeal, setShowSecondMeal] = useState(
    () => Boolean(report?.secondMealIn || report?.secondMealOut),
  )

  const dayElapsed = formatElapsed(crewCall || firstShot, cameraWrap)
  const mealElapsed = formatElapsed(mealIn, mealOut)

  function buildPayload(overrides?: Partial<{
    crewCall: string
    firstShot: string
    mealIn: string
    mealOut: string
    secondMealIn: string
    secondMealOut: string
    cameraWrap: string
    delays: string
    notes: string
  }>) {
    const next = {
      crewCall: overrides?.crewCall ?? crewCall,
      firstShot: overrides?.firstShot ?? firstShot,
      mealIn: overrides?.mealIn ?? mealIn,
      mealOut: overrides?.mealOut ?? mealOut,
      secondMealIn: overrides?.secondMealIn ?? secondMealIn,
      secondMealOut: overrides?.secondMealOut ?? secondMealOut,
      cameraWrap: overrides?.cameraWrap ?? cameraWrap,
      delays: overrides?.delays ?? delays,
      notes: overrides?.notes ?? notes,
    }
    return {
      crewCall: next.crewCall.trim() || null,
      firstShot: next.firstShot.trim() || null,
      mealIn: next.mealIn.trim() || null,
      mealOut: next.mealOut.trim() || null,
      secondMealIn: next.secondMealIn.trim() || null,
      secondMealOut: next.secondMealOut.trim() || null,
      cameraWrap: next.cameraWrap.trim() || null,
      delays: next.delays,
      notes: next.notes,
    }
  }

  function hasChanged(payload: ReturnType<typeof buildPayload>): boolean {
    return (
      (payload.crewCall ?? '') !== (report?.crewCall ?? '') ||
      (payload.firstShot ?? '') !== (report?.firstShot ?? '') ||
      (payload.mealIn ?? '') !== (report?.mealIn ?? '') ||
      (payload.mealOut ?? '') !== (report?.mealOut ?? '') ||
      (payload.secondMealIn ?? '') !== (report?.secondMealIn ?? '') ||
      (payload.secondMealOut ?? '') !== (report?.secondMealOut ?? '') ||
      (payload.cameraWrap ?? '') !== (report?.cameraWrap ?? '') ||
      payload.delays !== (report?.delays ?? '') ||
      payload.notes !== (report?.notes ?? '')
    )
  }

  function commitIfChanged(overrides?: Parameters<typeof buildPayload>[0]) {
    const payload = buildPayload(overrides)
    if (!hasChanged(payload)) return
    onBlurCommit(payload)
  }

  function stampNow(
    field: 'crewCall' | 'firstShot' | 'mealIn' | 'mealOut' | 'secondMealIn' | 'secondMealOut' | 'cameraWrap',
    setter: (value: string) => void,
  ) {
    const now = currentHHMM()
    setter(now)
    commitIfChanged({ [field]: now })
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    onSave(buildPayload())
  }

  const milestones = [
    {
      key: 'crewCall' as const,
      label: copy.dprCrewCall,
      value: crewCall,
      placeholder: '07:00',
      setValue: setCrewCall,
    },
    {
      key: 'firstShot' as const,
      label: copy.dprFirstShot,
      value: firstShot,
      placeholder: '07:45',
      setValue: setFirstShot,
    },
    {
      key: 'mealIn' as const,
      label: copy.dprMealIn,
      value: mealIn,
      placeholder: '13:00',
      setValue: setMealIn,
    },
    {
      key: 'mealOut' as const,
      label: copy.dprMealOut,
      value: mealOut,
      placeholder: '13:30',
      setValue: setMealOut,
    },
    {
      key: 'cameraWrap' as const,
      label: copy.dprCameraWrap,
      value: cameraWrap,
      placeholder: '19:15',
      setValue: setCameraWrap,
    },
  ]

  const secondMealMilestones = [
    {
      key: 'secondMealIn' as const,
      label: copy.dprSecondMealIn,
      value: secondMealIn,
      placeholder: '19:00',
      setValue: setSecondMealIn,
    },
    {
      key: 'secondMealOut' as const,
      label: copy.dprSecondMealOut,
      value: secondMealOut,
      placeholder: '19:30',
      setValue: setSecondMealOut,
    },
  ]

  return (
    <form className="ui-slate-bar" aria-label={copy.dprTimestampsHeading} onSubmit={handleSubmit}>
      <div className="ui-row-between">
        <div className="ui-row-flex">
          <h2>{copy.dprTimestampsHeading}</h2>
          {dayElapsed ? <span className="meta-pill meta-pill-accent">{dayElapsed} day</span> : null}
          {mealElapsed ? <span className="meta-pill">{mealElapsed} meal</span> : null}
        </div>
        <div className="ui-chip-bar">
          {crewCall.trim() === '' && callSheetGeneralCall ? (
            <button
              type="button"
              className="ui-chip-btn"
              onClick={() => {
                setCrewCall(callSheetGeneralCall)
                commitIfChanged({ crewCall: callSheetGeneralCall })
              }}
            >
              Use call sheet ({callSheetGeneralCall})
            </button>
          ) : null}
          {!showSecondMeal ? (
            <button
              type="button"
              className="ui-chip-btn"
              onClick={() => setShowSecondMeal(true)}
            >
              + 2nd Meal
            </button>
          ) : null}
        </div>
      </div>

      <div className="ui-timeline-strip">
        {milestones.map((item) => {
          const inputId = `${baseId}-${item.key}`
          return (
            <div key={item.key} className="ui-milestone">
              <label className="ui-prop-label" htmlFor={inputId}>
                {item.label}
              </label>
              <div className="ui-milestone-row">
                <input
                  id={inputId}
                  className="ui-milestone-time"
                  value={item.value}
                  placeholder={item.placeholder}
                  onChange={(event) => item.setValue(event.target.value)}
                  onBlur={(event) => commitIfChanged({ [item.key]: event.target.value })}
                />
                <button
                  type="button"
                  className="ui-now-btn"
                  title={`Stamp ${item.label} now`}
                  onClick={() => stampNow(item.key, item.setValue)}
                >
                  Now
                </button>
              </div>
            </div>
          )
        })}
        {showSecondMeal
          ? secondMealMilestones.map((item) => {
              const inputId = `${baseId}-${item.key}`
              return (
                <div key={item.key} className="ui-milestone">
                  <label className="ui-prop-label" htmlFor={inputId}>
                    {item.label}
                  </label>
                  <div className="ui-milestone-row">
                    <input
                      id={inputId}
                      className="ui-milestone-time"
                      value={item.value}
                      placeholder={item.placeholder}
                      onChange={(event) => item.setValue(event.target.value)}
                      onBlur={(event) => commitIfChanged({ [item.key]: event.target.value })}
                    />
                    <button
                      type="button"
                      className="ui-now-btn"
                      title={`Stamp ${item.label} now`}
                      onClick={() => stampNow(item.key, item.setValue)}
                    >
                      Now
                    </button>
                  </div>
                </div>
              )
            })
          : null}
      </div>

      <div className="ui-prop-grid">
        <div className="ui-prop-item">
          <label className="ui-prop-label" htmlFor={`${baseId}-delays`}>
            {copy.dprDelays}
          </label>
          <textarea
            id={`${baseId}-delays`}
            className="ui-inline-textarea"
            rows={2}
            placeholder="Weather holds, audio pauses, resets…"
            value={delays}
            onChange={(event) => setDelays(event.target.value)}
            onBlur={(event) => commitIfChanged({ delays: event.target.value })}
          />
        </div>
        <div className="ui-prop-item">
          <label className="ui-prop-label" htmlFor={`${baseId}-notes`}>
            {copy.dprWrapNotes}
          </label>
          <textarea
            id={`${baseId}-notes`}
            className="ui-inline-textarea"
            rows={2}
            placeholder="Wrap summary, pickups, notes for tomorrow…"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            onBlur={(event) => commitIfChanged({ notes: event.target.value })}
          />
        </div>
      </div>

      <div className="ui-row-between">
        <span className="ui-inline-label-muted">Auto-saves on blur &amp; Now stamps</span>
        <button type="submit" className="ui-ghost-cue">
          {copy.dprSaveLog}
        </button>
      </div>
    </form>
  )
}

function TakeLogTab({
  project,
  onCommand,
  onStatus,
}: {
  project: Project
  onCommand: (command: Command) => void
  onStatus: (message: string) => void
}) {
  const takes = useMemo(() => project.takeLogs ?? [], [project.takeLogs])
  const scenes = useMemo(() => project.scenes.filter((scene) => !scene.omitted), [project.scenes])
  const baseId = useId()
  const lensListId = useId()

  const firstScene = scenes[0]
  const [sceneId, setSceneId] = useState(firstScene?.id ?? '')
  const [sceneNumber, setSceneNumber] = useState(firstScene?.number ?? '1')
  const [shotNumber, setShotNumber] = useState('1A')
  const [takeNumber, setTakeNumber] = useState(() =>
    nextTakeNumber(takes, firstScene?.number ?? '1', '1A'),
  )
  const [circled, setCircled] = useState(false)
  const [lens, setLens] = useState('')
  const [cameraRoll, setCameraRoll] = useState('')
  const [soundRoll, setSoundRoll] = useState('')
  const [durationSec, setDurationSec] = useState('')
  const [continuityNotes, setContinuityNotes] = useState('')
  const [pendingStill, setPendingStill] = useState<StoredImageResult | null>(null)
  const [filterScene, setFilterScene] = useState('all')
  const [onlyCircled, setOnlyCircled] = useState(false)
  const [rolling, setRolling] = useState(false)
  const [elapsedSec, setElapsedSec] = useState(0)
  const startedAtRef = useRef<number | null>(null)

  useEffect(() => {
    if (!rolling) return
    const timer = window.setInterval(() => {
      if (startedAtRef.current !== null) {
        setElapsedSec(Math.max(0, Math.round((Date.now() - startedAtRef.current) / 1000)))
      }
    }, 250)
    return () => window.clearInterval(timer)
  }, [rolling])

  const sceneFilterOptions = useMemo(() => {
    const set = new Set<string>()
    for (const scene of scenes) {
      if (scene.number.trim()) set.add(scene.number.trim())
    }
    for (const take of takes) {
      if (take.sceneNumber.trim()) set.add(take.sceneNumber.trim())
    }
    return [...set]
  }, [scenes, takes])

  const filteredTakes = useMemo(() => {
    return takes.filter((take) => {
      if (filterScene !== 'all' && take.sceneNumber.trim() !== filterScene) return false
      if (onlyCircled && !take.circled) return false
      return true
    })
  }, [filterScene, onlyCircled, takes])

  const circledCount = useMemo(() => takes.filter((take) => take.circled).length, [takes])

  function toggleStopwatch() {
    if (rolling) {
      const finalSec =
        startedAtRef.current !== null
          ? Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000))
          : elapsedSec
      startedAtRef.current = null
      setRolling(false)
      setElapsedSec(0)
      setDurationSec(String(finalSec))
    } else {
      startedAtRef.current = Date.now()
      setElapsedSec(0)
      setRolling(true)
    }
  }

  function handleScenePick(nextId: string) {
    setSceneId(nextId)
    const found = scenes.find((scene) => scene.id === nextId)
    if (found) {
      setSceneNumber(found.number)
      setTakeNumber(nextTakeNumber(takes, found.number, shotNumber))
    }
  }

  function handleSceneNumberChange(nextSceneNum: string) {
    setSceneNumber(nextSceneNum)
    const matching = scenes.find((scene) => scene.number === nextSceneNum.trim())
    setSceneId(matching?.id ?? '')
    setTakeNumber(nextTakeNumber(takes, nextSceneNum, shotNumber))
  }

  function handleShotNumberChange(nextShotNum: string) {
    setShotNumber(nextShotNum)
    setTakeNumber(nextTakeNumber(takes, sceneNumber, nextShotNum))
  }

  async function handleFormStillUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const stored = await storeImageFile(file)
      setPendingStill(stored)
    } catch {
      // Leave form unchanged if reading fails.
    }
  }

  function commitTake(forceCircle: boolean) {
    const cleanScene = sceneNumber.trim()
    const cleanShot = shotNumber.trim()
    const cleanTake = takeNumber.trim() || nextTakeNumber(takes, cleanScene, cleanShot)
    if (!cleanScene && !cleanShot) return

    let effectiveDurationText = durationSec.trim()
    if (rolling && startedAtRef.current !== null) {
      const liveSec = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000))
      effectiveDurationText = String(liveSec)
      startedAtRef.current = null
      setRolling(false)
      setElapsedSec(0)
    }

    const parsedDuration =
      effectiveDurationText === '' ? undefined : Number.parseFloat(effectiveDurationText)
    const validDuration =
      parsedDuration !== undefined && Number.isFinite(parsedDuration) && parsedDuration >= 0
        ? parsedDuration
        : undefined

    const newTake: TakeLog = {
      id: newId(),
      ...(sceneId ? { sceneId } : {}),
      sceneNumber: cleanScene,
      shotNumber: cleanShot,
      takeNumber: cleanTake,
      circled: forceCircle ? true : circled,
      lens: lens.trim(),
      cameraRoll: cameraRoll.trim(),
      soundRoll: soundRoll.trim(),
      ...(validDuration !== undefined ? { durationSec: validDuration } : {}),
      continuityNotes,
      ...(pendingStill ? { photo: pendingStill.hash } : {}),
    }

    if (pendingStill) {
      const commands: AtomicCommand[] = [
        { type: 'add-media', hash: pendingStill.hash, media: pendingStill.media },
        { type: 'add-take-log', take: newTake },
      ]
      onCommand({ type: 'batch', commands })
    } else {
      onCommand({ type: 'add-take-log', take: newTake })
    }

    setTakeNumber(nextTakeNumber([...takes, newTake], cleanScene, cleanShot))
    setCircled(false)
    setDurationSec('')
    setContinuityNotes('')
    setPendingStill(null)
  }

  function handleAddTake(event: FormEvent) {
    event.preventDefault()
    commitTake(false)
  }

  async function handleRowStillUpload(take: TakeLog, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const stored = await storeImageFile(file)
      onCommand({
        type: 'batch',
        commands: [
          { type: 'add-media', hash: stored.hash, media: stored.media },
          { type: 'update-take-log', takeId: take.id, patch: { photo: stored.hash } },
        ],
      })
    } catch {
      // Leave take unchanged if reading fails.
    }
  }

  async function handleExportCsv() {
    const saved = await saveTakeLogCsv(project, filteredTakes)
    if (saved === 'saved') onStatus(copy.takeLogCsvSaved)
  }

  const canAdd = sceneNumber.trim().length > 0 || shotNumber.trim().length > 0

  return (
    <div className="setlog-stack">
      <form className="ui-slate-bar" aria-label={copy.takeLogAddHeading} onSubmit={handleAddTake}>
        <div className="ui-row-between">
          <h2>{copy.takeLogAddHeading}</h2>
          {scenes.length > 0 ? (
            <select
              className="ui-select-pill"
              aria-label={copy.takeLogSceneSelect}
              value={sceneId}
              onChange={(event) => handleScenePick(event.target.value)}
            >
              <option value="">{copy.noScene}</option>
              {scenes.map((scene) => (
                <option key={scene.id} value={scene.id}>
                  Sc. {scene.number} — {scene.heading}
                </option>
              ))}
            </select>
          ) : null}
        </div>

        <div className="ui-slate-row">
          <div className="ui-prop-item">
            <label className="ui-prop-label" htmlFor={`${baseId}-sc`}>
              {copy.takeLogSceneNumber}
            </label>
            <input
              id={`${baseId}-sc`}
              className="ui-milestone-time"
              value={sceneNumber}
              onChange={(event) => handleSceneNumberChange(event.target.value)}
            />
          </div>
          <div className="ui-prop-item">
            <label className="ui-prop-label" htmlFor={`${baseId}-shot`}>
              {copy.takeLogShotNumber}
            </label>
            <input
              id={`${baseId}-shot`}
              className="ui-milestone-time"
              value={shotNumber}
              onChange={(event) => handleShotNumberChange(event.target.value)}
            />
          </div>
          <div className="ui-prop-item">
            <label className="ui-prop-label" htmlFor={`${baseId}-take`}>
              {copy.takeLogTakeNumber}
            </label>
            <input
              id={`${baseId}-take`}
              className="ui-milestone-time"
              value={takeNumber}
              onChange={(event) => setTakeNumber(event.target.value)}
            />
          </div>
          <label className="choice choice-pill">
            <input
              type="checkbox"
              checked={circled}
              onChange={(event) => setCircled(event.target.checked)}
            />
            <span>★ {copy.takeLogCircle}</span>
          </label>
          <div className="ui-row-flex">
            <button
              type="button"
              className="ui-pill-btn"
              data-tone={rolling ? 'danger' : 'neutral'}
              aria-pressed={rolling}
              onClick={toggleStopwatch}
            >
              {rolling ? `■ ${formatTimer(elapsedSec)}` : '▶ Timer'}
            </button>
            <div className="ui-prop-item">
              <label className="ui-prop-label" htmlFor={`${baseId}-dur`}>
                {copy.takeLogDuration}
              </label>
              <input
                id={`${baseId}-dur`}
                type="number"
                min="0"
                step="1"
                className="ui-inline-input ui-cell-num"
                placeholder="0"
                value={durationSec}
                onChange={(event) => setDurationSec(event.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="ui-chip-bar" role="group" aria-label="Focal length presets">
          <span className="ui-prop-label">Primes</span>
          {quickLensChips.map((chip) => (
            <button
              key={chip}
              type="button"
              className="ui-chip-btn"
              aria-pressed={lens.trim() === chip}
              onClick={() => setLens(lens.trim() === chip ? '' : chip)}
            >
              {chip}
            </button>
          ))}
        </div>

        <div className="ui-prop-grid">
          <div className="ui-prop-item">
            <label className="ui-prop-label" htmlFor={`${baseId}-lens`}>
              {copy.takeLogLens}
            </label>
            <input
              id={`${baseId}-lens`}
              list={lensListId}
              className="ui-inline-input"
              value={lens}
              placeholder="35mm"
              onChange={(event) => setLens(event.target.value)}
            />
            <datalist id={lensListId}>
              {shotLenses.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
          </div>
          <div className="ui-prop-item">
            <label className="ui-prop-label" htmlFor={`${baseId}-cam`}>
              {copy.takeLogCameraRoll}
            </label>
            <input
              id={`${baseId}-cam`}
              className="ui-inline-input"
              value={cameraRoll}
              placeholder="A001"
              onChange={(event) => setCameraRoll(event.target.value)}
            />
          </div>
          <div className="ui-prop-item">
            <label className="ui-prop-label" htmlFor={`${baseId}-snd`}>
              {copy.takeLogSoundRoll}
            </label>
            <input
              id={`${baseId}-snd`}
              className="ui-inline-input"
              value={soundRoll}
              placeholder="S001"
              onChange={(event) => setSoundRoll(event.target.value)}
            />
          </div>
          <div className="ui-prop-item">
            <label className="ui-prop-label" htmlFor={`${baseId}-notes`}>
              {copy.takeLogNotes}
            </label>
            <input
              id={`${baseId}-notes`}
              className="ui-inline-input"
              value={continuityNotes}
              placeholder="Props, eyelines, performance…"
              onChange={(event) => setContinuityNotes(event.target.value)}
            />
          </div>
        </div>

        <div className="ui-row-between">
          <div className="ui-row-flex">
            <label className="ui-drop-tile">
              <span>{pendingStill ? `Still: ${pendingStill.media.name}` : `+ ${copy.takeLogPhoto}`}</span>
              <input type="file" accept="image/*" onChange={(event) => void handleFormStillUpload(event)} />
            </label>
            {pendingStill ? (
              <div className="setlog-still-preview">
                <MediaThumb hash={pendingStill.hash} alt={pendingStill.media.name} className="setlog-still-thumb" />
                <button type="button" className="ui-ghost-cue" onClick={() => setPendingStill(null)}>
                  {copy.takeLogRemovePhoto}
                </button>
              </div>
            ) : null}
          </div>
          <div className="ui-row-flex">
            <button
              type="button"
              className="ui-pill-btn"
              data-tone="accent"
              disabled={!canAdd}
              onClick={() => commitTake(true)}
            >
              ★ Log &amp; Circle
            </button>
            <button type="submit" className="primary" disabled={!canAdd}>
              {copy.takeLogAddAction}
            </button>
          </div>
        </div>
      </form>

      <section className="ui-row-between" aria-label="Take log filters">
        <div className="ui-row-flex">
          <select
            className="ui-select-pill"
            aria-label={copy.takeLogFilterScene}
            value={filterScene}
            onChange={(event) => setFilterScene(event.target.value)}
          >
            <option value="all">{copy.allScenes}</option>
            {sceneFilterOptions.map((num) => (
              <option key={num} value={num}>
                Sc. {num}
              </option>
            ))}
          </select>
          <label className="choice choice-pill">
            <input
              type="checkbox"
              checked={onlyCircled}
              onChange={(event) => setOnlyCircled(event.target.checked)}
            />
            <span>★ {copy.takeLogFilterCircled}</span>
          </label>
        </div>
        <div className="ui-row-flex">
          <span className="setlog-count" data-testid="take-log-count">
            {fill(copy.takeLogSummary, { total: String(takes.length), circled: String(circledCount) })}
          </span>
          <button type="button" className="ui-pill-btn" onClick={() => void handleExportCsv()}>
            {copy.takeLogExportCsv}
          </button>
        </div>
      </section>

      {takes.length === 0 ? (
        <p className="help">{copy.takeLogEmpty}</p>
      ) : filteredTakes.length === 0 ? (
        <p className="help">{copy.takeLogFilteredEmpty}</p>
      ) : (
        <ul className="setlog-card-list" data-testid="take-log-list">
          {filteredTakes.map((take) => (
            <TakeLogRow
              key={`${take.id}:${take.continuityNotes}:${take.photo ?? ''}`}
              take={take}
              onToggleCircle={(nextCircled) =>
                onCommand({ type: 'update-take-log', takeId: take.id, patch: { circled: nextCircled } })
              }
              onUpdateNotes={(nextNotes) =>
                onCommand({ type: 'update-take-log', takeId: take.id, patch: { continuityNotes: nextNotes } })
              }
              onUploadStill={(event) => void handleRowStillUpload(take, event)}
              onRemoveStill={() =>
                onCommand({ type: 'update-take-log', takeId: take.id, patch: { photo: null } })
              }
              onDelete={() => onCommand({ type: 'remove-take-log', takeId: take.id })}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function TakeLogRow({
  take,
  onToggleCircle,
  onUpdateNotes,
  onUploadStill,
  onRemoveStill,
  onDelete,
}: {
  take: TakeLog
  onToggleCircle: (circled: boolean) => void
  onUpdateNotes: (notes: string) => void
  onUploadStill: (event: ChangeEvent<HTMLInputElement>) => void
  onRemoveStill: () => void
  onDelete: () => void
}) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const slateLabel = `Sc. ${take.sceneNumber || '—'} · Shot ${take.shotNumber || '—'} · Take ${take.takeNumber || '—'}`

  return (
    <li
      className="setlog-item-card"
      data-circled={take.circled ? 'true' : undefined}
      onContextMenu={(event) => {
        contributeContextMenu(event, {
          contextLabel: slateLabel,
          contextDetail: take.circled ? 'Circled take' : 'Take log',
          phase: 'shoot',
          groups: [
            {
              id: `take-ctx-${take.id}`,
              items: [
                {
                  id: `take-circle-${take.id}`,
                  label: take.circled ? 'Uncircle take' : copy.takeLogCircle,
                  icon: 'check',
                  checked: take.circled,
                  onSelect: () => onToggleCircle(!take.circled),
                },
                {
                  id: `take-copy-${take.id}`,
                  label: 'Copy slate & notes',
                  icon: 'copy',
                  onSelect: () =>
                    void copyTextToClipboard(
                      [slateLabel, take.lens, take.continuityNotes].filter(Boolean).join(' — '),
                    ),
                },
                {
                  id: `take-del-${take.id}`,
                  label: copy.takeLogRemoveAction,
                  icon: 'trash',
                  danger: true,
                  onSelect: onDelete,
                },
              ],
            },
          ],
        })
      }}
    >
      <div className="setlog-item-head">
        <div className="setlog-item-title-group">
          <button
            type="button"
            className="ui-circle-star"
            aria-pressed={take.circled}
            aria-label={take.circled ? `Uncircle ${slateLabel}` : `${copy.takeLogCircle} ${slateLabel}`}
            title={take.circled ? 'Circled take' : copy.takeLogCircle}
            onClick={() => onToggleCircle(!take.circled)}
          >
            ★
          </button>
          <strong>{slateLabel}</strong>
          {take.lens ? <span className="setlog-badge">{take.lens}</span> : null}
          {take.cameraRoll ? <span className="setlog-badge">Cam {take.cameraRoll}</span> : null}
          {take.soundRoll ? <span className="setlog-badge">Snd {take.soundRoll}</span> : null}
          {take.durationSec !== undefined ? <span className="setlog-badge">{take.durationSec}s</span> : null}
        </div>
        <div className="setlog-item-actions">
          {take.photo ? (
            <MediaThumb
              hash={take.photo}
              alt={`Still for ${slateLabel}`}
              className="setlog-still-thumb"
            />
          ) : null}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            aria-label={take.photo ? copy.takeLogReplacePhoto : copy.takeLogUploadPhoto}
            onChange={onUploadStill}
          />
          <button type="button" className="ui-chip-btn" onClick={() => fileInputRef.current?.click()}>
            {take.photo ? copy.takeLogReplacePhoto : copy.takeLogUploadPhoto}
          </button>
          {take.photo ? (
            <button type="button" className="ui-ghost-cue" onClick={onRemoveStill}>
              {copy.takeLogRemovePhoto}
            </button>
          ) : null}
          <button type="button" className="ui-ghost-cue" onClick={onDelete}>
            {copy.takeLogRemoveAction}
          </button>
        </div>
      </div>

      <InlineInput
        value={take.continuityNotes}
        onCommit={onUpdateNotes}
        ariaLabel={copy.takeLogNotes}
        placeholder="Add continuity notes…"
      />
    </li>
  )
}

function GearPackTab({
  project,
  onCommand,
  onStatus,
}: {
  project: Project
  onCommand: (command: Command) => void
  onStatus: (message: string) => void
}) {
  const items = useMemo(() => project.gearItems ?? [], [project.gearItems])
  const deptListId = useId()
  const baseId = useId()

  const [name, setName] = useState('')
  const [department, setDepartment] = useState('Camera')
  const [ownership, setOwnership] = useState<GearOwnership>('owned')
  const [vendor, setVendor] = useState('')
  const [showVendor, setShowVendor] = useState(false)
  const [quantity, setQuantity] = useState(1)
  const [notes, setNotes] = useState('')

  const [filterDepartment, setFilterDepartment] = useState('all')
  const [filterOwnership, setFilterOwnership] = useState<GearOwnershipFilter>('all')
  const [exporting, setExporting] = useState(false)
  const busy = useRef(false)

  const departmentOptions = useMemo(() => {
    const set = new Set<string>(defaultDepartments)
    for (const dept of project.departments ?? []) {
      if (dept.name.trim()) set.add(dept.name.trim())
    }
    for (const item of items) {
      if (item.department.trim()) set.add(item.department.trim())
    }
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [items, project.departments])

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (filterDepartment !== 'all' && item.department !== filterDepartment) return false
      if (filterOwnership !== 'all' && item.ownership !== filterOwnership) return false
      return true
    })
  }, [filterDepartment, filterOwnership, items])

  const summary = useMemo(() => summarizeGear(filteredItems), [filteredItems])

  function handleAddGear(event: FormEvent) {
    event.preventDefault()
    const cleanName = name.trim()
    const parsedQty = Math.max(1, Math.round(quantity))
    if (!cleanName || !Number.isFinite(parsedQty)) return

    const trimmedVendor = vendor.trim()
    onCommand({
      type: 'add-gear-item',
      item: {
        id: newId(),
        name: cleanName,
        department: department.trim() || 'General',
        ownership,
        ...(trimmedVendor ? { vendor: trimmedVendor } : {}),
        quantity: parsedQty,
        dayIds: [],
        packed: false,
        returned: false,
        notes,
      },
    })
    setName('')
    setVendor('')
    setQuantity(1)
    setNotes('')
  }

  async function handleExportGearPdf() {
    if (busy.current) return
    busy.current = true
    setExporting(true)
    onStatus('')
    markExporting(true)
    const timer = window.setTimeout(() => onStatus(copy.buildingPdf), 1000)
    try {
      const fontBytes = await loadScriptFont()
      const bytes = await gearPackPdf(project, fontBytes, {
        department: filterDepartment,
        ownership: filterOwnership,
      })
      const saved = await saveGearPackPdf(bytes, project.title)
      if (saved === 'saved') onStatus(copy.gearPdfSaved)
    } catch {
      onStatus(copy.pdfFailed)
    } finally {
      window.clearTimeout(timer)
      busy.current = false
      setExporting(false)
      markExporting(false)
    }
  }

  const vendorVisible = ownership !== 'owned' || showVendor || vendor.trim().length > 0

  return (
    <div className="setlog-stack">
      <section className="budget-summary-bar" aria-label="Gear pack summary">
        <div className="budget-stat-grid">
          <div className="budget-stat">
            <span className="budget-stat-label">{copy.gearSummaryItems}</span>
            <strong className="budget-stat-value" data-testid="gear-total-items">
              {summary.totalItems} ({summary.totalUnits} units)
            </strong>
          </div>
          <div className="budget-stat">
            <span className="budget-stat-label">{copy.gearSummaryPacked}</span>
            <strong className="budget-stat-value" data-testid="gear-packed-count">
              {summary.packedItems} / {summary.totalItems}
            </strong>
          </div>
          <div className="budget-stat budget-stat-accent">
            <span className="budget-stat-label">{copy.gearSummaryReturned}</span>
            <strong className="budget-stat-value" data-testid="gear-returned-count">
              {summary.returnedItems} / {summary.totalItems}
            </strong>
          </div>
        </div>
        <div className="setlog-toolbar">
          <button
            type="button"
            className="primary"
            disabled={exporting}
            onClick={() => void handleExportGearPdf()}
          >
            {copy.gearExportPdf}
          </button>
        </div>
      </section>

      <form className="ui-slate-bar" aria-label={copy.gearAddHeading} onSubmit={handleAddGear}>
        <div className="ui-row-between">
          <h2>{copy.gearAddHeading}</h2>
          <SegmentedControl
            value={ownership}
            options={ownershipOptions}
            onChange={setOwnership}
            ariaLabel={copy.gearOwnership}
            size="sm"
          />
        </div>

        <div className="ui-prop-grid">
          <div className="ui-prop-item">
            <label className="ui-prop-label" htmlFor={`${baseId}-name`}>
              {copy.gearName}
            </label>
            <input
              id={`${baseId}-name`}
              className="ui-inline-input"
              value={name}
              placeholder="e.g. FX6 Camera Body"
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="ui-prop-item">
            <label className="ui-prop-label" htmlFor={`${baseId}-dept`}>
              {copy.gearDepartment}
            </label>
            <input
              id={`${baseId}-dept`}
              list={deptListId}
              className="ui-inline-input"
              value={department}
              onChange={(event) => setDepartment(event.target.value)}
            />
            <datalist id={deptListId}>
              {departmentOptions.map((dept) => (
                <option key={dept} value={dept} />
              ))}
            </datalist>
          </div>
          {vendorVisible ? (
            <div className="ui-prop-item">
              <label className="ui-prop-label" htmlFor={`${baseId}-vendor`}>
                {copy.gearVendor}
              </label>
              <input
                id={`${baseId}-vendor`}
                className="ui-inline-input"
                value={vendor}
                placeholder="Rental house or owner"
                onChange={(event) => setVendor(event.target.value)}
              />
            </div>
          ) : null}
          <div className="ui-prop-item">
            <label className="ui-prop-label" htmlFor={`${baseId}-notes`}>
              {copy.gearNotes}
            </label>
            <input
              id={`${baseId}-notes`}
              className="ui-inline-input"
              value={notes}
              placeholder="Batteries, media cards, serials…"
              onChange={(event) => setNotes(event.target.value)}
            />
          </div>
        </div>

        <div className="ui-row-between">
          <div className="ui-row-flex">
            <StepperInput
              value={quantity}
              onChange={setQuantity}
              min={1}
              step={1}
              unit="qty"
              ariaLabel={copy.gearQuantity}
            />
            {!vendorVisible ? (
              <button type="button" className="ui-chip-btn" onClick={() => setShowVendor(true)}>
                + Vendor
              </button>
            ) : null}
          </div>
          <button type="submit" className="primary" disabled={name.trim().length === 0}>
            {copy.gearAddAction}
          </button>
        </div>
      </form>

      <section className="ui-row-between" aria-label="Gear filters">
        <select
          className="ui-select-pill"
          aria-label={copy.gearFilterDepartment}
          value={filterDepartment}
          onChange={(event) => setFilterDepartment(event.target.value)}
        >
          <option value="all">{copy.gearAllDepartments}</option>
          {departmentOptions.map((dept) => (
            <option key={dept} value={dept}>
              {dept}
            </option>
          ))}
        </select>
        <SegmentedControl
          value={filterOwnership}
          options={ownershipFilterOptions}
          onChange={setFilterOwnership}
          ariaLabel={copy.gearFilterOwnership}
          size="sm"
        />
      </section>

      {items.length === 0 ? (
        <p className="help">{copy.gearEmpty}</p>
      ) : filteredItems.length === 0 ? (
        <p className="help">{copy.gearFilteredEmpty}</p>
      ) : (
        <ul className="setlog-card-list" data-testid="gear-item-list">
          {filteredItems.map((item) => (
            <GearItemRow
              key={`${item.id}:${item.notes}:${item.vendor ?? ''}:${item.quantity}`}
              item={item}
              onUpdate={(patch) => onCommand({ type: 'update-gear-item', itemId: item.id, patch })}
              onRemove={() => onCommand({ type: 'remove-gear-item', itemId: item.id })}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function GearItemRow({
  item,
  onUpdate,
  onRemove,
}: {
  item: GearItem
  onUpdate: (patch: {
    packed?: boolean
    returned?: boolean
    quantity?: number
    notes?: string
  }) => void
  onRemove: () => void
}) {
  return (
    <li className="ui-compact-row" data-done={item.packed && item.returned ? 'true' : undefined}>
      <div className="ui-compact-row-head">
        <div className="setlog-item-title-group">
          <strong>{item.name}</strong>
          <span className="setlog-badge">{item.department || 'General'}</span>
          <span className="setlog-badge">{ownershipLabels[item.ownership]}</span>
          {item.vendor ? <span className="setlog-badge">{item.vendor}</span> : null}
        </div>
        <div className="setlog-item-actions">
          <StepperInput
            value={item.quantity}
            onChange={(nextQty) => onUpdate({ quantity: nextQty })}
            min={1}
            step={1}
            ariaLabel={`${copy.gearQuantity} for ${item.name}`}
          />
          <label className="choice choice-pill">
            <input
              type="checkbox"
              checked={item.packed}
              onChange={(event) => onUpdate({ packed: event.target.checked })}
            />
            <span>{copy.gearPacked}</span>
          </label>
          <label className="choice choice-pill">
            <input
              type="checkbox"
              checked={item.returned}
              onChange={(event) => onUpdate({ returned: event.target.checked })}
            />
            <span>{copy.gearReturned}</span>
          </label>
          <button type="button" className="ui-ghost-cue" onClick={onRemove}>
            {copy.gearRemoveAction}
          </button>
        </div>
      </div>
      <div className="ui-compact-row-head">
        <InlineInput
          value={item.notes}
          onCommit={(nextNotes) => onUpdate({ notes: nextNotes })}
          ariaLabel={`${copy.gearNotes} for ${item.name}`}
          placeholder="+ Gear notes, serial numbers, batteries…"
        />
      </div>
    </li>
  )
}

function defaultShootDateSpan(project: Project): string {
  const dated = shootDays(project)
    .map((day) => day.date)
    .filter((date): date is string => Boolean(date))
  if (dated.length === 0) return ''
  if (dated.length === 1) return dated[0]!
  return `${dated[0]} to ${dated[dated.length - 1]}`
}

function ReleasesTab({
  project,
  contacts,
  onStatus,
}: {
  project: Project
  contacts: Contact[]
  onStatus: (message: string) => void
}) {
  const defaultDates = useMemo(() => defaultShootDateSpan(project), [project])
  const [docKind, setDocKind] = useState<ReleaseDocKind>('talent')
  const [exportingKind, setExportingKind] = useState<ReleaseDocKind | null>(null)
  const busy = useRef(false)
  const baseId = useId()

  // Talent release fields
  const [talentContactId, setTalentContactId] = useState('')
  const [talentName, setTalentName] = useState('')
  const [talentRole, setTalentRole] = useState('')
  const [talentDates, setTalentDates] = useState(defaultDates)
  const [talentComp, setTalentComp] = useState('')
  const [talentNotes, setTalentNotes] = useState('')

  // Location release fields
  const [locationId, setLocationId] = useState('')
  const [locationName, setLocationName] = useState('')
  const [locationAddress, setLocationAddress] = useState('')
  const [ownerName, setOwnerName] = useState('')
  const [locationDates, setLocationDates] = useState(defaultDates)
  const [locationConditions, setLocationConditions] = useState('')

  // Crew deal memo fields
  const [crewContactId, setCrewContactId] = useState('')
  const [crewName, setCrewName] = useState('')
  const [crewDepartment, setCrewDepartment] = useState('')
  const [crewRole, setCrewRole] = useState('')
  const [dayRate, setDayRate] = useState('')
  const [dealDates, setDealDates] = useState(defaultDates)
  const [kitFee, setKitFee] = useState('')
  const [dealNotes, setDealNotes] = useState('')

  function pickTalentContact(nextId: string) {
    setTalentContactId(nextId)
    const person = contacts.find((item) => item.id === nextId)
    if (!person) return
    setTalentName(person.name)
    const ref = project.contacts.find((item) => item.contactId === nextId)
    if (ref?.role) setTalentRole(ref.role)
  }

  function pickLocation(nextId: string) {
    setLocationId(nextId)
    const loc = project.locations.find((item) => item.id === nextId)
    if (!loc) return
    setLocationName(loc.name)
    setLocationAddress(loc.address)
    if (loc.contactId) {
      const rep = contacts.find((item) => item.id === loc.contactId)
      if (rep) setOwnerName(rep.name)
    }
  }

  function pickCrewContact(nextId: string) {
    setCrewContactId(nextId)
    const person = contacts.find((item) => item.id === nextId)
    if (!person) return
    setCrewName(person.name)
    const ref = project.contacts.find((item) => item.contactId === nextId)
    if (ref) {
      setCrewRole(ref.role)
      const dept = project.departments?.find((item) => item.id === ref.departmentId)
      if (dept) setCrewDepartment(dept.name)
    }
  }

  async function runExport(
    kind: ReleaseDocKind,
    build: (fontBytes: Uint8Array) => Promise<Uint8Array>,
    fileKind: 'talent-release' | 'location-release' | 'deal-memo',
  ) {
    if (busy.current) return
    busy.current = true
    setExportingKind(kind)
    onStatus('')
    markExporting(true)
    const timer = window.setTimeout(() => onStatus(copy.buildingPdf), 1000)
    try {
      const fontBytes = await loadScriptFont()
      const bytes = await build(fontBytes)
      const saved = await saveReleasePdf(bytes, project.title, fileKind)
      if (saved === 'saved') onStatus(copy.releasePdfSaved)
    } catch {
      onStatus(copy.pdfFailed)
    } finally {
      window.clearTimeout(timer)
      busy.current = false
      setExportingKind(null)
      markExporting(false)
    }
  }

  return (
    <div className="setlog-stack">
      <p className="help setlog-legal-notice" data-testid="releases-legal-notice">
        {copy.releasesNotice}
      </p>

      <div className="ui-row-flex">
        <SegmentedControl
          value={docKind}
          options={releaseDocOptions}
          onChange={setDocKind}
          ariaLabel={copy.releasesHeading}
        />
      </div>

      {docKind === 'talent' ? (
        <form
          className="ui-doc-sheet"
          aria-label={copy.releaseTalentHeading}
          onSubmit={(event) => {
            event.preventDefault()
            const contact = contacts.find((item) => item.id === talentContactId)
            void runExport(
              'talent',
              (fontBytes) =>
                talentReleasePdf(
                  project,
                  {
                    talentName,
                    role: talentRole,
                    shootDates: talentDates,
                    compensation: talentComp,
                    notes: talentNotes,
                    ...(contact?.phone ? { phone: contact.phone } : {}),
                    ...(contact?.email ? { email: contact.email } : {}),
                  },
                  fontBytes,
                ),
              'talent-release',
            )
          }}
        >
          <div className="ui-row-between">
            <h2>{copy.releaseTalentHeading}</h2>
            <select
              className="ui-select-pill"
              aria-label={copy.releasePickContact}
              value={talentContactId}
              onChange={(event) => pickTalentContact(event.target.value)}
            >
              <option value="">{copy.releaseManualEntry}</option>
              {contacts.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </div>
          <div className="ui-prop-grid">
            <div className="ui-prop-item">
              <label className="ui-prop-label" htmlFor={`${baseId}-t-name`}>
                {copy.releaseTalentName}
              </label>
              <input
                id={`${baseId}-t-name`}
                className="ui-doc-blank"
                value={talentName}
                placeholder="Full legal name"
                onChange={(event) => setTalentName(event.target.value)}
              />
            </div>
            <div className="ui-prop-item">
              <label className="ui-prop-label" htmlFor={`${baseId}-t-role`}>
                {copy.releaseTalentRole}
              </label>
              <input
                id={`${baseId}-t-role`}
                className="ui-doc-blank"
                value={talentRole}
                placeholder="Character or capacity"
                onChange={(event) => setTalentRole(event.target.value)}
              />
            </div>
            <div className="ui-prop-item">
              <label className="ui-prop-label" htmlFor={`${baseId}-t-dates`}>
                {copy.releaseShootDates}
              </label>
              <input
                id={`${baseId}-t-dates`}
                className="ui-doc-blank"
                value={talentDates}
                placeholder="YYYY-MM-DD"
                onChange={(event) => setTalentDates(event.target.value)}
              />
            </div>
            <div className="ui-prop-item">
              <label className="ui-prop-label" htmlFor={`${baseId}-t-comp`}>
                {copy.releaseCompensation}
              </label>
              <input
                id={`${baseId}-t-comp`}
                className="ui-doc-blank"
                value={talentComp}
                placeholder="e.g. $250/day + credit"
                onChange={(event) => setTalentComp(event.target.value)}
              />
            </div>
          </div>
          <div className="ui-prop-item">
            <label className="ui-prop-label" htmlFor={`${baseId}-t-notes`}>
              {copy.releaseExtraNotes}
            </label>
            <textarea
              id={`${baseId}-t-notes`}
              className="ui-inline-textarea"
              rows={2}
              value={talentNotes}
              placeholder="Special terms, credit wording, usage notes…"
              onChange={(event) => setTalentNotes(event.target.value)}
            />
          </div>
          <div className="ui-row-between">
            <span className="ui-inline-label-muted">Production: {project.title}</span>
            <button type="submit" className="primary" disabled={exportingKind !== null}>
              {copy.releaseExportTalentPdf}
            </button>
          </div>
        </form>
      ) : null}

      {docKind === 'location' ? (
        <form
          className="ui-doc-sheet"
          aria-label={copy.releaseLocationHeading}
          onSubmit={(event) => {
            event.preventDefault()
            const loc = project.locations.find((item) => item.id === locationId)
            const rep = loc?.contactId ? contacts.find((item) => item.id === loc.contactId) : undefined
            void runExport(
              'location',
              (fontBytes) =>
                locationReleasePdf(
                  project,
                  {
                    locationName,
                    address: locationAddress,
                    ownerName,
                    shootDates: locationDates,
                    conditions: locationConditions,
                    ...(rep?.phone ? { phone: rep.phone } : {}),
                    ...(rep?.email ? { email: rep.email } : {}),
                  },
                  fontBytes,
                ),
              'location-release',
            )
          }}
        >
          <div className="ui-row-between">
            <h2>{copy.releaseLocationHeading}</h2>
            <select
              className="ui-select-pill"
              aria-label={copy.releasePickLocation}
              value={locationId}
              onChange={(event) => pickLocation(event.target.value)}
            >
              <option value="">{copy.releaseManualEntry}</option>
              {project.locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>
          </div>
          <div className="ui-prop-grid">
            <div className="ui-prop-item">
              <label className="ui-prop-label" htmlFor={`${baseId}-l-name`}>
                {copy.releaseLocationName}
              </label>
              <input
                id={`${baseId}-l-name`}
                className="ui-doc-blank"
                value={locationName}
                placeholder="Property or venue name"
                onChange={(event) => setLocationName(event.target.value)}
              />
            </div>
            <div className="ui-prop-item">
              <label className="ui-prop-label" htmlFor={`${baseId}-l-owner`}>
                {copy.releaseOwnerName}
              </label>
              <input
                id={`${baseId}-l-owner`}
                className="ui-doc-blank"
                value={ownerName}
                placeholder="Authorized representative"
                onChange={(event) => setOwnerName(event.target.value)}
              />
            </div>
            <div className="ui-prop-item">
              <label className="ui-prop-label" htmlFor={`${baseId}-l-addr`}>
                {copy.releaseLocationAddress}
              </label>
              <input
                id={`${baseId}-l-addr`}
                className="ui-doc-blank"
                value={locationAddress}
                placeholder="Street address"
                onChange={(event) => setLocationAddress(event.target.value)}
              />
            </div>
            <div className="ui-prop-item">
              <label className="ui-prop-label" htmlFor={`${baseId}-l-dates`}>
                {copy.releaseShootDates}
              </label>
              <input
                id={`${baseId}-l-dates`}
                className="ui-doc-blank"
                value={locationDates}
                placeholder="YYYY-MM-DD"
                onChange={(event) => setLocationDates(event.target.value)}
              />
            </div>
          </div>
          <div className="ui-prop-item">
            <label className="ui-prop-label" htmlFor={`${baseId}-l-cond`}>
              {copy.releaseConditions}
            </label>
            <textarea
              id={`${baseId}-l-cond`}
              className="ui-inline-textarea"
              rows={2}
              value={locationConditions}
              placeholder="Fee, parking rules, wrap time, restoration notes…"
              onChange={(event) => setLocationConditions(event.target.value)}
            />
          </div>
          <div className="ui-row-between">
            <span className="ui-inline-label-muted">Production: {project.title}</span>
            <button type="submit" className="primary" disabled={exportingKind !== null}>
              {copy.releaseExportLocationPdf}
            </button>
          </div>
        </form>
      ) : null}

      {docKind === 'deal' ? (
        <form
          className="ui-doc-sheet"
          aria-label={copy.releaseDealMemoHeading}
          onSubmit={(event) => {
            event.preventDefault()
            const contact = contacts.find((item) => item.id === crewContactId)
            void runExport(
              'deal',
              (fontBytes) =>
                dealMemoPdf(
                  project,
                  {
                    crewName,
                    department: crewDepartment,
                    role: crewRole,
                    dayRate,
                    shootDates: dealDates,
                    kitFee,
                    notes: dealNotes,
                    ...(contact?.phone ? { phone: contact.phone } : {}),
                    ...(contact?.email ? { email: contact.email } : {}),
                  },
                  fontBytes,
                ),
              'deal-memo',
            )
          }}
        >
          <div className="ui-row-between">
            <h2>{copy.releaseDealMemoHeading}</h2>
            <select
              className="ui-select-pill"
              aria-label={copy.releasePickContact}
              value={crewContactId}
              onChange={(event) => pickCrewContact(event.target.value)}
            >
              <option value="">{copy.releaseManualEntry}</option>
              {contacts.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </div>
          <div className="ui-prop-grid">
            <div className="ui-prop-item">
              <label className="ui-prop-label" htmlFor={`${baseId}-c-name`}>
                {copy.releaseCrewName}
              </label>
              <input
                id={`${baseId}-c-name`}
                className="ui-doc-blank"
                value={crewName}
                placeholder="Crew member name"
                onChange={(event) => setCrewName(event.target.value)}
              />
            </div>
            <div className="ui-prop-item">
              <label className="ui-prop-label" htmlFor={`${baseId}-c-dept`}>
                {copy.releaseCrewDepartment}
              </label>
              <input
                id={`${baseId}-c-dept`}
                className="ui-doc-blank"
                value={crewDepartment}
                placeholder="Department"
                onChange={(event) => setCrewDepartment(event.target.value)}
              />
            </div>
            <div className="ui-prop-item">
              <label className="ui-prop-label" htmlFor={`${baseId}-c-role`}>
                {copy.releaseCrewRole}
              </label>
              <input
                id={`${baseId}-c-role`}
                className="ui-doc-blank"
                value={crewRole}
                placeholder="Position"
                onChange={(event) => setCrewRole(event.target.value)}
              />
            </div>
            <div className="ui-prop-item">
              <label className="ui-prop-label" htmlFor={`${baseId}-c-rate`}>
                {copy.releaseDayRate}
              </label>
              <input
                id={`${baseId}-c-rate`}
                className="ui-doc-blank"
                value={dayRate}
                placeholder="e.g. $500 / 12hr"
                onChange={(event) => setDayRate(event.target.value)}
              />
            </div>
            <div className="ui-prop-item">
              <label className="ui-prop-label" htmlFor={`${baseId}-c-dates`}>
                {copy.releaseShootDates}
              </label>
              <input
                id={`${baseId}-c-dates`}
                className="ui-doc-blank"
                value={dealDates}
                placeholder="YYYY-MM-DD"
                onChange={(event) => setDealDates(event.target.value)}
              />
            </div>
            <div className="ui-prop-item">
              <label className="ui-prop-label" htmlFor={`${baseId}-c-kit`}>
                {copy.releaseKitFee}
              </label>
              <input
                id={`${baseId}-c-kit`}
                className="ui-doc-blank"
                value={kitFee}
                placeholder="e.g. $100/day"
                onChange={(event) => setKitFee(event.target.value)}
              />
            </div>
          </div>
          <div className="ui-prop-item">
            <label className="ui-prop-label" htmlFor={`${baseId}-c-notes`}>
              {copy.releaseDealNotes}
            </label>
            <textarea
              id={`${baseId}-c-notes`}
              className="ui-inline-textarea"
              rows={2}
              value={dealNotes}
              placeholder="Overtime, turnaround, mileage, kit terms…"
              onChange={(event) => setDealNotes(event.target.value)}
            />
          </div>
          <div className="ui-row-between">
            <span className="ui-inline-label-muted">Production: {project.title}</span>
            <button type="submit" className="primary" disabled={exportingKind !== null}>
              {copy.releaseExportDealMemoPdf}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  )
}

function parseMinutesHHMM(raw: string): number | null {
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})$/)
  if (!match) return null
  const hours = Number.parseInt(match[1]!, 10)
  const mins = Number.parseInt(match[2]!, 10)
  if (!Number.isFinite(hours) || !Number.isFinite(mins) || hours > 23 || mins > 59) return null
  return hours * 60 + mins
}

function formatElapsed(startRaw: string, endRaw: string): string {
  const start = parseMinutesHHMM(startRaw)
  const end = parseMinutesHHMM(endRaw)
  if (start === null || end === null) return ''
  const diff = end >= start ? end - start : end + 1440 - start
  if (diff <= 0) return ''
  const hours = Math.floor(diff / 60)
  const mins = diff % 60
  if (hours === 0) return `${mins}m`
  if (mins === 0) return `${hours}h`
  return `${hours}h ${mins}m`
}

function currentHHMM(): string {
  const now = new Date()
  const hh = String(now.getHours()).padStart(2, '0')
  const mm = String(now.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const secs = String(seconds % 60).padStart(2, '0')
  return `${mins}:${secs}`
}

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
import { contributeContextMenu, copyTextToClipboard } from './context-menu'
import {
  calculateDprProgress,
  formatEighths,
  nextTakeNumber,
  summarizeGear,
} from '../shoot/dpr'
import { listContacts } from '../store/db'
import { copy, fill } from './copy'
import { MediaThumb } from './media'
import { storeImageFile, type StoredImageResult } from './media-store'
import { setExporting as markExporting } from './update'

type SetLogTab = 'dpr' | 'takes' | 'gear' | 'releases'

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

const ownershipLabels: Record<GearOwnership, string> = {
  owned: copy.gearOwned,
  rented: copy.gearRented,
  borrowed: copy.gearBorrowed,
}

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
        <div className="setlog-toolbar">
          <label>
            {copy.shootDay}
            <select
              value={currentProgress.day.dayId}
              onChange={(event) => setPickedDayId(event.target.value)}
            >
              {days.map((day) => (
                <option key={day.dayId} value={day.dayId}>
                  {day.date ? `${day.label} (${day.date})` : day.label}
                </option>
              ))}
            </select>
          </label>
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
  onSave,
  onBlurCommit,
}: {
  report: DailyProductionReport | undefined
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
  const [crewCall, setCrewCall] = useState(report?.crewCall ?? '')
  const [firstShot, setFirstShot] = useState(report?.firstShot ?? '')
  const [mealIn, setMealIn] = useState(report?.mealIn ?? '')
  const [mealOut, setMealOut] = useState(report?.mealOut ?? '')
  const [secondMealIn, setSecondMealIn] = useState(report?.secondMealIn ?? '')
  const [secondMealOut, setSecondMealOut] = useState(report?.secondMealOut ?? '')
  const [cameraWrap, setCameraWrap] = useState(report?.cameraWrap ?? '')
  const [delays, setDelays] = useState(report?.delays ?? '')
  const [notes, setNotes] = useState(report?.notes ?? '')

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

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    onSave(buildPayload())
  }

  return (
    <form className="calendar-card" aria-label={copy.dprTimestampsHeading} onSubmit={handleSubmit}>
      <h2>{copy.dprTimestampsHeading}</h2>
      <div className="calendar-form-fields">
        <label>
          {copy.dprCrewCall}
          <input
            value={crewCall}
            placeholder="07:00"
            onChange={(event) => setCrewCall(event.target.value)}
            onBlur={(event) => commitIfChanged({ crewCall: event.target.value })}
          />
        </label>
        <label>
          {copy.dprFirstShot}
          <input
            value={firstShot}
            placeholder="07:45"
            onChange={(event) => setFirstShot(event.target.value)}
            onBlur={(event) => commitIfChanged({ firstShot: event.target.value })}
          />
        </label>
        <label>
          {copy.dprMealIn}
          <input
            value={mealIn}
            placeholder="13:00"
            onChange={(event) => setMealIn(event.target.value)}
            onBlur={(event) => commitIfChanged({ mealIn: event.target.value })}
          />
        </label>
        <label>
          {copy.dprMealOut}
          <input
            value={mealOut}
            placeholder="13:30"
            onChange={(event) => setMealOut(event.target.value)}
            onBlur={(event) => commitIfChanged({ mealOut: event.target.value })}
          />
        </label>
        <label>
          {copy.dprSecondMealIn}
          <input
            value={secondMealIn}
            placeholder="19:00"
            onChange={(event) => setSecondMealIn(event.target.value)}
            onBlur={(event) => commitIfChanged({ secondMealIn: event.target.value })}
          />
        </label>
        <label>
          {copy.dprSecondMealOut}
          <input
            value={secondMealOut}
            placeholder="19:30"
            onChange={(event) => setSecondMealOut(event.target.value)}
            onBlur={(event) => commitIfChanged({ secondMealOut: event.target.value })}
          />
        </label>
        <label>
          {copy.dprCameraWrap}
          <input
            value={cameraWrap}
            placeholder="19:15"
            onChange={(event) => setCameraWrap(event.target.value)}
            onBlur={(event) => commitIfChanged({ cameraWrap: event.target.value })}
          />
        </label>
        <label className="calendar-field-wide">
          {copy.dprDelays}
          <textarea
            rows={2}
            value={delays}
            onChange={(event) => setDelays(event.target.value)}
            onBlur={(event) => commitIfChanged({ delays: event.target.value })}
          />
        </label>
        <label className="calendar-field-wide">
          {copy.dprWrapNotes}
          <textarea
            rows={3}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            onBlur={(event) => commitIfChanged({ notes: event.target.value })}
          />
        </label>
      </div>
      <div className="calendar-form-actions">
        <button type="submit" className="primary">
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

  function handleAddTake(event: FormEvent) {
    event.preventDefault()
    const cleanScene = sceneNumber.trim()
    const cleanShot = shotNumber.trim()
    const cleanTake = takeNumber.trim() || nextTakeNumber(takes, cleanScene, cleanShot)
    if (!cleanScene && !cleanShot) return

    const parsedDuration =
      durationSec.trim() === '' ? undefined : Number.parseFloat(durationSec.trim())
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
      circled,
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

  return (
    <div className="setlog-stack">
      <form className="calendar-card" aria-label={copy.takeLogAddHeading} onSubmit={handleAddTake}>
        <h2>{copy.takeLogAddHeading}</h2>
        <div className="calendar-form-fields">
          {scenes.length > 0 ? (
            <label>
              {copy.takeLogSceneSelect}
              <select value={sceneId} onChange={(event) => handleScenePick(event.target.value)}>
                <option value="">{copy.noScene}</option>
                {scenes.map((scene) => (
                  <option key={scene.id} value={scene.id}>
                    Sc. {scene.number} — {scene.heading}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label>
            {copy.takeLogSceneNumber}
            <input
              value={sceneNumber}
              onChange={(event) => handleSceneNumberChange(event.target.value)}
            />
          </label>
          <label>
            {copy.takeLogShotNumber}
            <input
              value={shotNumber}
              onChange={(event) => handleShotNumberChange(event.target.value)}
            />
          </label>
          <label>
            {copy.takeLogTakeNumber}
            <input
              value={takeNumber}
              onChange={(event) => setTakeNumber(event.target.value)}
            />
          </label>
          <label>
            {copy.takeLogLens}
            <input
              list={lensListId}
              value={lens}
              placeholder="35mm"
              onChange={(event) => setLens(event.target.value)}
            />
          </label>
          <datalist id={lensListId}>
            {shotLenses.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
          <label>
            {copy.takeLogCameraRoll}
            <input
              value={cameraRoll}
              placeholder="A001"
              onChange={(event) => setCameraRoll(event.target.value)}
            />
          </label>
          <label>
            {copy.takeLogSoundRoll}
            <input
              value={soundRoll}
              placeholder="S001"
              onChange={(event) => setSoundRoll(event.target.value)}
            />
          </label>
          <label>
            {copy.takeLogDuration}
            <input
              type="number"
              min="0"
              step="1"
              value={durationSec}
              onChange={(event) => setDurationSec(event.target.value)}
            />
          </label>
          <label className="prep-task-check setlog-inline-check">
            <input
              type="checkbox"
              checked={circled}
              onChange={(event) => setCircled(event.target.checked)}
            />
            <span>{copy.takeLogCircle}</span>
          </label>
          <label className="calendar-field-wide">
            {copy.takeLogNotes}
            <input
              value={continuityNotes}
              placeholder="Props, eyelines, performance notes"
              onChange={(event) => setContinuityNotes(event.target.value)}
            />
          </label>
          <label className="calendar-field-wide">
            {copy.takeLogPhoto}
            <input type="file" accept="image/*" onChange={(event) => void handleFormStillUpload(event)} />
          </label>
        </div>
        {pendingStill ? (
          <div className="setlog-still-preview">
            <MediaThumb hash={pendingStill.hash} alt={pendingStill.media.name} className="setlog-still-thumb" />
            <button type="button" onClick={() => setPendingStill(null)}>
              {copy.takeLogRemovePhoto}
            </button>
          </div>
        ) : null}
        <div className="calendar-form-actions">
          <button
            type="submit"
            className="primary"
            disabled={sceneNumber.trim().length === 0 && shotNumber.trim().length === 0}
          >
            {copy.takeLogAddAction}
          </button>
        </div>
      </form>

      <section className="setlog-filter-bar" aria-label="Take log filters">
        <label>
          {copy.takeLogFilterScene}
          <select value={filterScene} onChange={(event) => setFilterScene(event.target.value)}>
            <option value="all">{copy.allScenes}</option>
            {sceneFilterOptions.map((num) => (
              <option key={num} value={num}>
                Sc. {num}
              </option>
            ))}
          </select>
        </label>
        <label className="prep-task-check">
          <input
            type="checkbox"
            checked={onlyCircled}
            onChange={(event) => setOnlyCircled(event.target.checked)}
          />
          <span>{copy.takeLogFilterCircled}</span>
        </label>
        <span className="setlog-count" data-testid="take-log-count">
          {fill(copy.takeLogSummary, { total: String(takes.length), circled: String(circledCount) })}
        </span>
        <button type="button" onClick={() => void handleExportCsv()}>
          {copy.takeLogExportCsv}
        </button>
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
  const [notes, setNotes] = useState(take.continuityNotes)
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
          <strong>{slateLabel}</strong>
          {take.lens ? <span className="setlog-badge">{take.lens}</span> : null}
          {take.cameraRoll ? <span className="setlog-badge">Cam {take.cameraRoll}</span> : null}
          {take.soundRoll ? <span className="setlog-badge">Snd {take.soundRoll}</span> : null}
          {take.durationSec !== undefined ? <span className="setlog-badge">{take.durationSec}s</span> : null}
        </div>
        <div className="setlog-item-actions">
          <label className="prep-task-check">
            <input
              type="checkbox"
              checked={take.circled}
              onChange={(event) => onToggleCircle(event.target.checked)}
            />
            <span>{copy.takeLogCircle}</span>
          </label>
          <button type="button" onClick={onDelete}>
            {copy.takeLogRemoveAction}
          </button>
        </div>
      </div>

      <div className="setlog-take-body">
        <label className="setlog-notes-field">
          {copy.takeLogNotes}
          <input
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            onBlur={() => {
              if (notes !== take.continuityNotes) onUpdateNotes(notes)
            }}
          />
        </label>

        <div className="setlog-still-actions">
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
          <button type="button" onClick={() => fileInputRef.current?.click()}>
            {take.photo ? copy.takeLogReplacePhoto : copy.takeLogUploadPhoto}
          </button>
          {take.photo ? (
            <button type="button" onClick={onRemoveStill}>
              {copy.takeLogRemovePhoto}
            </button>
          ) : null}
        </div>
      </div>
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

  const [name, setName] = useState('')
  const [department, setDepartment] = useState('Camera')
  const [ownership, setOwnership] = useState<GearOwnership>('owned')
  const [vendor, setVendor] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [notes, setNotes] = useState('')

  const [filterDepartment, setFilterDepartment] = useState('all')
  const [filterOwnership, setFilterOwnership] = useState('all')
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
    const parsedQty = Number.parseInt(quantity, 10)
    if (!cleanName || !Number.isFinite(parsedQty) || parsedQty < 1) return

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
    setQuantity('1')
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

      <form className="calendar-card" aria-label={copy.gearAddHeading} onSubmit={handleAddGear}>
        <h2>{copy.gearAddHeading}</h2>
        <div className="calendar-form-fields">
          <label>
            {copy.gearName}
            <input
              value={name}
              placeholder="e.g. FX6 Camera Body"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label>
            {copy.gearDepartment}
            <input
              list={deptListId}
              value={department}
              onChange={(event) => setDepartment(event.target.value)}
            />
          </label>
          <datalist id={deptListId}>
            {departmentOptions.map((dept) => (
              <option key={dept} value={dept} />
            ))}
          </datalist>
          <label>
            {copy.gearOwnership}
            <select
              value={ownership}
              onChange={(event) => setOwnership(event.target.value as GearOwnership)}
            >
              {gearOwnerships.map((kind) => (
                <option key={kind} value={kind}>
                  {ownershipLabels[kind]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {copy.gearVendor}
            <input
              value={vendor}
              placeholder="Rental house or owner"
              onChange={(event) => setVendor(event.target.value)}
            />
          </label>
          <label>
            {copy.gearQuantity}
            <input
              type="number"
              min="1"
              step="1"
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
            />
          </label>
          <label className="calendar-field-wide">
            {copy.gearNotes}
            <input
              value={notes}
              placeholder="Batteries, media cards, serial numbers"
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>
        </div>
        <div className="calendar-form-actions">
          <button type="submit" className="primary" disabled={name.trim().length === 0}>
            {copy.gearAddAction}
          </button>
        </div>
      </form>

      <section className="setlog-filter-bar" aria-label="Gear filters">
        <label>
          {copy.gearFilterDepartment}
          <select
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
        </label>
        <label>
          {copy.gearFilterOwnership}
          <select
            value={filterOwnership}
            onChange={(event) => setFilterOwnership(event.target.value)}
          >
            <option value="all">{copy.gearAllOwnership}</option>
            {gearOwnerships.map((kind) => (
              <option key={kind} value={kind}>
                {ownershipLabels[kind]}
              </option>
            ))}
          </select>
        </label>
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
  const [notes, setNotes] = useState(item.notes)
  const [qtyText, setQtyText] = useState(String(item.quantity))

  return (
    <li className="setlog-item-card" data-done={item.packed && item.returned ? 'true' : undefined}>
      <div className="setlog-item-head">
        <div className="setlog-item-title-group">
          <strong>{item.name}</strong>
          <span className="setlog-badge">{item.department || 'General'}</span>
          <span className="setlog-badge">{ownershipLabels[item.ownership]}</span>
          {item.vendor ? <span className="setlog-badge">{item.vendor}</span> : null}
        </div>
        <div className="setlog-item-actions">
          <label className="prep-task-check">
            <input
              type="checkbox"
              checked={item.packed}
              onChange={(event) => onUpdate({ packed: event.target.checked })}
            />
            <span>{copy.gearPacked}</span>
          </label>
          <label className="prep-task-check">
            <input
              type="checkbox"
              checked={item.returned}
              onChange={(event) => onUpdate({ returned: event.target.checked })}
            />
            <span>{copy.gearReturned}</span>
          </label>
          <button type="button" onClick={onRemove}>
            {copy.gearRemoveAction}
          </button>
        </div>
      </div>

      <div className="calendar-form-fields">
        <label>
          {copy.gearQuantity}
          <input
            type="number"
            min="1"
            step="1"
            value={qtyText}
            onChange={(event) => setQtyText(event.target.value)}
            onBlur={() => {
              const parsed = Number.parseInt(qtyText, 10)
              if (Number.isFinite(parsed) && parsed >= 1 && parsed !== item.quantity) {
                onUpdate({ quantity: parsed })
              } else {
                setQtyText(String(item.quantity))
              }
            }}
          />
        </label>
        <label className="calendar-field-wide">
          {copy.gearNotes}
          <input
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            onBlur={() => {
              if (notes !== item.notes) onUpdate({ notes })
            }}
          />
        </label>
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
  const [exportingKind, setExportingKind] = useState<'talent' | 'location' | 'deal' | null>(null)
  const busy = useRef(false)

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
    kind: 'talent' | 'location' | 'deal',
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

      <div className="setlog-releases-grid">
        <form
          className="calendar-card"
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
          <h2>{copy.releaseTalentHeading}</h2>
          <div className="calendar-form-fields">
            <label className="calendar-field-wide">
              {copy.releasePickContact}
              <select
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
            </label>
            <label>
              {copy.releaseTalentName}
              <input value={talentName} onChange={(event) => setTalentName(event.target.value)} />
            </label>
            <label>
              {copy.releaseTalentRole}
              <input value={talentRole} onChange={(event) => setTalentRole(event.target.value)} />
            </label>
            <label>
              {copy.releaseShootDates}
              <input value={talentDates} onChange={(event) => setTalentDates(event.target.value)} />
            </label>
            <label>
              {copy.releaseCompensation}
              <input
                value={talentComp}
                placeholder="e.g. $250/day + credit"
                onChange={(event) => setTalentComp(event.target.value)}
              />
            </label>
            <label className="calendar-field-wide">
              {copy.releaseExtraNotes}
              <textarea
                rows={2}
                value={talentNotes}
                onChange={(event) => setTalentNotes(event.target.value)}
              />
            </label>
          </div>
          <div className="calendar-form-actions">
            <button type="submit" className="primary" disabled={exportingKind !== null}>
              {copy.releaseExportTalentPdf}
            </button>
          </div>
        </form>

        <form
          className="calendar-card"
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
          <h2>{copy.releaseLocationHeading}</h2>
          <div className="calendar-form-fields">
            <label className="calendar-field-wide">
              {copy.releasePickLocation}
              <select value={locationId} onChange={(event) => pickLocation(event.target.value)}>
                <option value="">{copy.releaseManualEntry}</option>
                {project.locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {copy.releaseLocationName}
              <input
                value={locationName}
                onChange={(event) => setLocationName(event.target.value)}
              />
            </label>
            <label>
              {copy.releaseOwnerName}
              <input value={ownerName} onChange={(event) => setOwnerName(event.target.value)} />
            </label>
            <label className="calendar-field-wide">
              {copy.releaseLocationAddress}
              <input
                value={locationAddress}
                onChange={(event) => setLocationAddress(event.target.value)}
              />
            </label>
            <label className="calendar-field-wide">
              {copy.releaseShootDates}
              <input
                value={locationDates}
                onChange={(event) => setLocationDates(event.target.value)}
              />
            </label>
            <label className="calendar-field-wide">
              {copy.releaseConditions}
              <textarea
                rows={2}
                value={locationConditions}
                placeholder="Fee, parking rules, wrap time, restoration notes"
                onChange={(event) => setLocationConditions(event.target.value)}
              />
            </label>
          </div>
          <div className="calendar-form-actions">
            <button type="submit" className="primary" disabled={exportingKind !== null}>
              {copy.releaseExportLocationPdf}
            </button>
          </div>
        </form>

        <form
          className="calendar-card"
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
          <h2>{copy.releaseDealMemoHeading}</h2>
          <div className="calendar-form-fields">
            <label className="calendar-field-wide">
              {copy.releasePickContact}
              <select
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
            </label>
            <label>
              {copy.releaseCrewName}
              <input value={crewName} onChange={(event) => setCrewName(event.target.value)} />
            </label>
            <label>
              {copy.releaseCrewDepartment}
              <input
                value={crewDepartment}
                onChange={(event) => setCrewDepartment(event.target.value)}
              />
            </label>
            <label>
              {copy.releaseCrewRole}
              <input value={crewRole} onChange={(event) => setCrewRole(event.target.value)} />
            </label>
            <label>
              {copy.releaseDayRate}
              <input
                value={dayRate}
                placeholder="e.g. $500 / 12hr"
                onChange={(event) => setDayRate(event.target.value)}
              />
            </label>
            <label>
              {copy.releaseShootDates}
              <input value={dealDates} onChange={(event) => setDealDates(event.target.value)} />
            </label>
            <label>
              {copy.releaseKitFee}
              <input
                value={kitFee}
                placeholder="e.g. $100/day"
                onChange={(event) => setKitFee(event.target.value)}
              />
            </label>
            <label className="calendar-field-wide">
              {copy.releaseDealNotes}
              <textarea
                rows={2}
                value={dealNotes}
                onChange={(event) => setDealNotes(event.target.value)}
              />
            </label>
          </div>
          <div className="calendar-form-actions">
            <button type="submit" className="primary" disabled={exportingKind !== null}>
              {copy.releaseExportDealMemoPdf}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

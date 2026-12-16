import { useMemo, useRef, useState, type FormEvent } from 'react'
import { saveScheduleCsv } from '../export/schedule-csv'
import {
  nonShootDayKinds,
  type Command,
  type DoodCode,
  type NonShootDay,
  type NonShootDayKind,
  type Project,
  type Schedule,
} from '../model'
import { saveSchedulePdf } from '../pdf/save-schedule'
import { scheduleReportPdf } from '../pdf/schedule-report'
import { loadScriptFont } from '../pdf/script'
import { isIsoDate } from '../schedule/calendar'
import {
  DOOD_CODE_BY_KEY,
  DOOD_LEGEND,
  applyDropPickupToGap,
  clearDoodOverride,
  doodTracker,
  findGapBounds,
  restoreHoldForGap,
  setDoodOverride,
  type DoodDay,
  type DoodTrackerRow,
} from '../schedule/dood'
import { SegmentedControl, ToggleSwitch } from './controls'
import { copy, fill } from './copy'
import { setExporting as markExporting } from './update'

type CastFilterKind = 'all' | 'holds' | 'idle' | 'travel-rehearsal' | 'conflicts'
type BrushMode = 'inspect' | 'auto' | 'clear' | DoodCode

interface SelectedCell {
  elementId: string
  dayId: string
}

const AUTO_DROP_OPTIONS = [
  { value: '0', label: 'Off', title: copy.doodAutoDropOff },
  { value: '2', label: '2d', title: copy.doodAutoDrop2 },
  { value: '3', label: '3d', title: copy.doodAutoDrop3 },
  { value: '5', label: '5d', title: copy.doodAutoDrop5 },
  { value: '7', label: '7d', title: copy.doodAutoDrop7 },
] as const

const CAST_FILTER_OPTIONS: readonly { value: CastFilterKind; label: string }[] = [
  { value: 'all', label: copy.doodFilterAll },
  { value: 'holds', label: copy.doodFilterHolds },
  { value: 'idle', label: copy.doodFilterIdle },
  { value: 'travel-rehearsal', label: copy.doodFilterTravelRehearsal },
  { value: 'conflicts', label: copy.doodFilterConflicts },
]

function nonShootKindLabel(kind: NonShootDayKind): string {
  switch (kind) {
    case 'off':
      return copy.nonShootOff
    case 'holiday':
      return copy.nonShootHoliday
    case 'prep':
      return copy.nonShootPrep
    case 'travel':
      return copy.nonShootTravel
    case 'rehearsal':
      return copy.nonShootRehearsal
  }
}

function scheduleOptionLabel(item: Schedule): string {
  return item.unit ? `${item.name} (${item.unit})` : item.name
}

function formatShortDate(isoDate: string | undefined): string {
  if (!isoDate || !isIsoDate(isoDate)) return ''
  const [year, month, day] = isoDate.split('-').map(Number)
  if (!year || !month || !day) return isoDate
  const date = new Date(Date.UTC(year, month - 1, day))
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(date)
}

function codeToneClass(code: DoodCode | ''): string {
  if (!code) return 'dood-code-empty'
  const meta = DOOD_CODE_BY_KEY[code]
  return `dood-code-${meta.tone}`
}

function codeTitle(code: DoodCode | ''): string {
  if (!code) return copy.doodCodeEmpty
  const meta = DOOD_CODE_BY_KEY[code]
  return `${meta.code} — ${meta.label} (${meta.description})`
}

function dayKindTag(day: DoodDay): string {
  if (!day.kind || day.kind === 'shoot') return copy.doodDayKindShoot
  return nonShootKindLabel(day.kind)
}

export function DayOutOfDays({
  project,
  onCommand,
  embedded = false,
}: {
  project: Project | undefined
  onCommand: (command: Command) => void
  embedded?: boolean
}) {
  const [search, setSearch] = useState('')
  const [filterKind, setFilterKind] = useState<CastFilterKind>('all')
  const [includeUnscheduled, setIncludeUnscheduled] = useState(false)
  const [brush, setBrush] = useState<BrushMode>('inspect')
  const [selected, setSelected] = useState<SelectedCell | null>(null)
  const [nonShootDate, setNonShootDate] = useState('')
  const [nonShootKind, setNonShootKind] = useState<NonShootDayKind>('rehearsal')
  const [nonShootLabel, setNonShootLabel] = useState('')
  const [status, setStatus] = useState('')
  const [exporting, setExporting] = useState(false)
  const busy = useRef(false)

  const schedule = project?.schedules.find((item) => item.id === project.activeScheduleId)

  const tracker = useMemo(
    () =>
      project
        ? doodTracker(project, schedule?.id, { includeUnscheduled })
        : null,
    [includeUnscheduled, project, schedule?.id],
  )

  const filteredRows = useMemo(() => {
    if (!tracker) return []
    const needle = search.trim().toLowerCase()
    return tracker.rows.filter((row) => {
      if (needle) {
        const matchesName = row.name.toLowerCase().includes(needle)
        const matchesId = row.castId !== null && String(row.castId).includes(needle)
        if (!matchesName && !matchesId) return false
      }
      if (filterKind === 'holds' && row.summary.holdDays === 0) return false
      if (filterKind === 'idle' && row.summary.idleDays === 0 && row.summary.dropPickups === 0) return false
      if (filterKind === 'travel-rehearsal' && row.summary.travelDays === 0 && row.summary.rehearsalDays === 0) {
        return false
      }
      if (filterKind === 'conflicts' && row.summary.conflictCount === 0) return false
      return true
    })
  }, [filterKind, search, tracker])

  if (!project) {
    return (
      <section className="dood-workspace">
        <p>{copy.doodNoProject}</p>
      </section>
    )
  }

  if (!schedule || !tracker) {
    return (
      <section className="dood-workspace">
        <p>{copy.doodNoDays}</p>
        <a href="#/stripboard">{copy.doodOpenStripboard}</a>
      </section>
    )
  }

  const activeSchedule = schedule
  const activeProject = project
  const activeTracker = tracker
  const autoDropValue = String(activeSchedule.dood?.autoDropThreshold ?? 0)
  const hasDatedShootDays = tracker.days.some((day) => day.kind === 'shoot' && Boolean(day.date)) || Boolean(activeSchedule.startDate)
  const nonShootDays = activeSchedule.nonShootDays ?? []

  const selectedRow: DoodTrackerRow | null = selected
    ? (tracker.rows.find((row) => row.elementId === selected.elementId) ?? null)
    : null
  const selectedDayIndex = selected ? tracker.days.findIndex((day) => day.dayId === selected.dayId) : -1
  const selectedDay = selectedDayIndex >= 0 ? (tracker.days[selectedDayIndex] ?? null) : null
  const selectedGap =
    selectedRow && selectedDayIndex >= 0 ? findGapBounds(selectedRow.codes, selectedDayIndex) : null

  function commitDoodConfig(next: ReturnType<typeof clearDoodOverride>) {
    onCommand({
      type: 'update-schedule',
      scheduleId: activeSchedule.id,
      patch: { dood: next },
    })
  }

  function handleAutoDropChange(raw: string) {
    const num = Number(raw)
    const threshold = Number.isInteger(num) && num >= 1 ? num : undefined
    const existingOverrides = activeSchedule.dood?.overrides
    if (threshold === undefined && (!existingOverrides || existingOverrides.length === 0)) {
      commitDoodConfig(null)
      return
    }
    commitDoodConfig({
      ...(threshold !== undefined ? { autoDropThreshold: threshold } : {}),
      ...(existingOverrides && existingOverrides.length > 0 ? { overrides: existingOverrides } : {}),
    })
  }

  function handleCellClick(row: DoodTrackerRow, day: DoodDay) {
    if (brush === 'inspect') {
      const same = selected?.elementId === row.elementId && selected.dayId === day.dayId
      setSelected(same ? null : { elementId: row.elementId, dayId: day.dayId })
      return
    }
    if (brush === 'auto') {
      commitDoodConfig(clearDoodOverride(activeSchedule.dood, row.elementId, day.dayId))
      return
    }
    if (brush === 'clear') {
      commitDoodConfig(setDoodOverride(activeSchedule.dood, row.elementId, day.dayId, ''))
      return
    }
    commitDoodConfig(setDoodOverride(activeSchedule.dood, row.elementId, day.dayId, brush))
  }

  function assignCellCode(elementId: string, dayId: string, code: DoodCode | '') {
    commitDoodConfig(setDoodOverride(activeSchedule.dood, elementId, dayId, code))
  }

  function resetCellToAuto(elementId: string, dayId: string) {
    commitDoodConfig(clearDoodOverride(activeSchedule.dood, elementId, dayId))
  }

  function convertGapToDropPickup(row: DoodTrackerRow, dayIndex: number) {
    const next = applyDropPickupToGap(activeSchedule.dood, row.elementId, activeTracker.days, row.codes, dayIndex)
    commitDoodConfig(next)
  }

  function convertGapToHold(row: DoodTrackerRow, dayIndex: number) {
    const next = restoreHoldForGap(activeSchedule.dood, row.elementId, activeTracker.days, row.codes, dayIndex)
    commitDoodConfig(next)
  }

  function resetAllOverrides() {
    const threshold = activeSchedule.dood?.autoDropThreshold
    commitDoodConfig(threshold !== undefined ? { autoDropThreshold: threshold } : null)
    setStatus(copy.doodResetOverridesDone)
  }

  function updateStartDate(raw: string) {
    const next = raw.trim()
    const current = activeSchedule.startDate ?? ''
    if (next === current) return
    onCommand({
      type: 'update-schedule',
      scheduleId: activeSchedule.id,
      patch: { startDate: next.length > 0 ? next : null },
    })
  }

  function addNonShootDay(event: FormEvent) {
    event.preventDefault()
    const date = nonShootDate.trim()
    if (!isIsoDate(date)) return
    const nextEntry: NonShootDay = {
      date,
      kind: nonShootKind,
      ...(nonShootLabel.trim() ? { label: nonShootLabel.trim() } : {}),
    }
    const existing = nonShootDays.filter((item) => item.date !== date)
    onCommand({
      type: 'update-schedule',
      scheduleId: activeSchedule.id,
      patch: { nonShootDays: [...existing, nextEntry] },
    })
    setNonShootDate('')
    setNonShootLabel('')
  }

  function removeNonShootDay(date: string) {
    const next = nonShootDays.filter((item) => item.date !== date)
    onCommand({
      type: 'update-schedule',
      scheduleId: activeSchedule.id,
      patch: { nonShootDays: next.length > 0 ? next : null },
    })
  }

  async function onExport(format: 'pdf' | 'csv') {
    if (busy.current) return
    busy.current = true
    setExporting(true)
    setStatus('')
    markExporting(true)
    const timer = format === 'pdf' ? window.setTimeout(() => setStatus(copy.buildingPdf), 1000) : 0
    try {
      const saved =
        format === 'pdf'
          ? await saveSchedulePdf(
              await scheduleReportPdf(activeProject, 'dood', await loadScriptFont()),
              activeProject.title,
              'dood',
            )
          : await saveScheduleCsv(activeProject, 'dood')
      if (saved === 'saved') {
        setStatus(format === 'pdf' ? copy.doodPdfSaved : copy.doodCsvSaved)
      }
    } catch {
      if (format === 'pdf') setStatus(copy.pdfFailed)
    } finally {
      if (timer) window.clearTimeout(timer)
      busy.current = false
      setExporting(false)
      markExporting(false)
      setStatus((current) => (current === copy.buildingPdf ? '' : current))
    }
  }

  return (
    <section className="dood-workspace" aria-label={copy.doodHeading}>
      {!embedded ? (
        <div className="dood-schedule-bar">
          {activeProject.schedules.length > 1 ? (
            <label>
              <span className="ui-inline-label-muted">{copy.switchSchedule}</span>
              <select
                className="ui-select-pill"
                value={activeSchedule.id}
                onChange={(event) =>
                  onCommand({ type: 'set-active-schedule', scheduleId: event.target.value })
                }
              >
                {activeProject.schedules.map((item) => (
                  <option key={item.id} value={item.id}>
                    {scheduleOptionLabel(item)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label>
            {copy.scheduleStartDate}
            <input
              type="date"
              value={activeSchedule.startDate ?? ''}
              onChange={(event) => updateStartDate(event.target.value)}
            />
          </label>
          <a href="#/stripboard" className="dood-link-btn">
            {copy.doodOpenStripboard}
          </a>
        </div>
      ) : null}

      {/* Summary KPI bar */}
      <section className="strip-metrics-bar dood-metrics-bar" aria-label={copy.doodSummaryLabel}>
        <div className="strip-metric">
          <span className="strip-metric-label">{copy.doodMetricCast}</span>
          <strong className="strip-metric-value" data-dood-metric="cast">
            {tracker.rows.length}
          </strong>
        </div>
        <div className="strip-metric">
          <span className="strip-metric-label">{copy.doodMetricWork}</span>
          <strong className="strip-metric-value" data-dood-metric="work">
            {tracker.totals.workDays}
          </strong>
        </div>
        <div className="strip-metric">
          <span className="strip-metric-label">{copy.doodMetricHold}</span>
          <strong className="strip-metric-value" data-dood-metric="hold">
            {tracker.totals.holdDays}
          </strong>
        </div>
        <div className="strip-metric">
          <span className="strip-metric-label">{copy.doodMetricIdle}</span>
          <strong className="strip-metric-value" data-dood-metric="idle">
            {tracker.totals.idleDays}
          </strong>
        </div>
        <div className="strip-metric">
          <span className="strip-metric-label">{copy.doodMetricTravel}</span>
          <strong className="strip-metric-value" data-dood-metric="travel">
            {tracker.totals.travelDays}
          </strong>
        </div>
        <div className="strip-metric">
          <span className="strip-metric-label">{copy.doodMetricRehearsal}</span>
          <strong className="strip-metric-value" data-dood-metric="rehearsal">
            {tracker.totals.rehearsalDays}
          </strong>
        </div>
        <div className="strip-metric">
          <span className="strip-metric-label">{copy.doodMetricPaid}</span>
          <strong className="strip-metric-value" data-dood-metric="paid">
            {tracker.totals.paidDays}
          </strong>
        </div>
        {tracker.conflictCount > 0 ? (
          <div className="strip-metric">
            <span className="strip-metric-label">{copy.doodMetricConflicts}</span>
            <strong className="strip-metric-value strip-metric-alert" data-dood-metric="conflicts">
              ! {tracker.conflictCount}
            </strong>
          </div>
        ) : null}
      </section>

      {/* Filter, drop/pickup rule, and export toolbar */}
      <div className="dood-toolbar">
        <div className="dood-toolbar-group">
          <label className="ui-search-pill">
            <span className="sr-only">{copy.doodSearchCast}</span>
            <input
              type="search"
              placeholder={copy.doodSearchPlaceholder}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <div className="ui-prop-item">
            <span className="ui-prop-label">{copy.doodFilterLabel}</span>
            <SegmentedControl
              size="sm"
              ariaLabel={copy.doodFilterLabel}
              value={filterKind}
              options={CAST_FILTER_OPTIONS}
              onChange={setFilterKind}
            />
          </div>
          <div className="ui-prop-item">
            <span className="ui-prop-label">{copy.doodAutoDropLabel}</span>
            <SegmentedControl
              size="sm"
              ariaLabel={copy.doodAutoDropLabel}
              value={autoDropValue}
              options={AUTO_DROP_OPTIONS}
              onChange={handleAutoDropChange}
            />
          </div>
          <ToggleSwitch
            checked={includeUnscheduled}
            label={copy.doodShowUnscheduled}
            onChange={setIncludeUnscheduled}
          />
        </div>

        <div className="dood-toolbar-actions">
          {tracker.overrideCount > 0 ? (
            <button type="button" onClick={resetAllOverrides}>
              {fill(copy.doodResetOverrides, { count: String(tracker.overrideCount) })}
            </button>
          ) : null}
          <button
            type="button"
            disabled={exporting || tracker.days.length === 0}
            onClick={() => void onExport('csv')}
          >
            {copy.exportDoodCsv}
          </button>
          <button
            type="button"
            className="primary"
            disabled={exporting || tracker.days.length === 0}
            onClick={() => void onExport('pdf')}
          >
            {copy.exportDoodPdf}
          </button>
        </div>
      </div>

      {status ? (
        <p className="scene-note" role="status">
          {status}
        </p>
      ) : null}

      {/* Shorthand code legend & quick-paint palette */}
      <section className="dood-legend-panel" aria-label={copy.doodLegendHeading}>
        <div className="dood-legend-header">
          <span className="dood-legend-title">{copy.doodLegendHeading}</span>
          <span className="dood-legend-hint">{copy.doodBrushHint}</span>
        </div>
        <div className="dood-brush-bar" role="group" aria-label={copy.doodLegendHeading}>
          <button
            type="button"
            className="dood-brush-btn"
            aria-pressed={brush === 'inspect'}
            onClick={() => setBrush('inspect')}
          >
            {copy.doodBrushInspect}
          </button>
          {DOOD_LEGEND.map((item) => (
            <button
              key={item.code}
              type="button"
              className="dood-brush-btn"
              aria-pressed={brush === item.code}
              title={`${item.code} — ${item.label}: ${item.description}`}
              onClick={() => setBrush((current) => (current === item.code ? 'inspect' : item.code))}
            >
              <span className={`dood-code-pill ${codeToneClass(item.code)}`}>{item.code}</span>
              <span className="dood-brush-label">{item.label}</span>
            </button>
          ))}
          <button
            type="button"
            className="dood-brush-btn"
            aria-pressed={brush === 'clear'}
            onClick={() => setBrush((current) => (current === 'clear' ? 'inspect' : 'clear'))}
          >
            {copy.doodBrushClear}
          </button>
          <button
            type="button"
            className="dood-brush-btn"
            aria-pressed={brush === 'auto'}
            onClick={() => setBrush((current) => (current === 'auto' ? 'inspect' : 'auto'))}
          >
            {copy.doodBrushAuto}
          </button>
        </div>
      </section>

      {/* DOOD Grid Chart */}
      {tracker.days.length === 0 ? (
        <div className="dood-empty">
          <p>{copy.doodNoDays}</p>
          {!embedded ? <a href="#/stripboard">{copy.doodOpenStripboard}</a> : null}
        </div>
      ) : tracker.rows.length === 0 ? (
        <div className="dood-empty">
          <p>{copy.doodNoCast}</p>
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="dood-empty">
          <p>{copy.doodNoMatches}</p>
        </div>
      ) : (
        <div className="dood-grid-wrap">
          <table className="dood-table" aria-label={copy.doodTableCaption}>
            <thead>
              <tr>
                <th scope="col" className="dood-sticky-id">
                  {copy.doodColCastId}
                </th>
                <th scope="col" className="dood-sticky-name">
                  {copy.doodColCastName}
                </th>
                {tracker.days.map((day) => (
                  <th
                    key={day.dayId}
                    scope="col"
                    className={`dood-day-header ${day.kind && day.kind !== 'shoot' ? `dood-day-kind-${day.kind}` : ''}`}
                  >
                    <span className="dood-day-label">{day.label}</span>
                    {day.date ? (
                      <span className="dood-day-date">{formatShortDate(day.date)}</span>
                    ) : null}
                    {day.kind && day.kind !== 'shoot' ? (
                      <span className="dood-day-kind-badge">{dayKindTag(day)}</span>
                    ) : null}
                  </th>
                ))}
                <th scope="col" className="dood-sum-col">
                  {copy.doodColStart}
                </th>
                <th scope="col" className="dood-sum-col">
                  {copy.doodColFinish}
                </th>
                <th scope="col" className="dood-sum-col" title={copy.doodMetricWork}>
                  {copy.doodColWork}
                </th>
                <th scope="col" className="dood-sum-col" title={copy.doodMetricHold}>
                  {copy.doodColHold}
                </th>
                <th scope="col" className="dood-sum-col" title={copy.doodMetricIdle}>
                  {copy.doodColIdle}
                </th>
                <th scope="col" className="dood-sum-col" title={copy.doodMetricTravel}>
                  {copy.doodColTravel}
                </th>
                <th scope="col" className="dood-sum-col" title={copy.doodMetricRehearsal}>
                  {copy.doodColRehearsal}
                </th>
                <th scope="col" className="dood-sum-col dood-paid-col" title={copy.doodMetricPaid}>
                  {copy.doodColPaid}
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((row) => (
                <tr key={row.elementId}>
                  <th scope="row" className="dood-sticky-id dood-cast-id">
                    {row.castId ?? '—'}
                  </th>
                  <th scope="row" className="dood-sticky-name dood-cast-name">
                    <span className="dood-cast-name-text">{row.name}</span>
                    {!row.scheduled ? (
                      <span className="dood-unscheduled-tag">{copy.doodUnscheduledBadge}</span>
                    ) : null}
                  </th>
                  {tracker.days.map((day, dayIndex) => {
                    const code = row.codes[dayIndex] ?? ''
                    const isOverridden = row.overridden[dayIndex] ?? false
                    const isConflict = row.conflicts[dayIndex] ?? false
                    const isSelected =
                      selected?.elementId === row.elementId && selected.dayId === day.dayId
                    const cellParts = [
                      row.name,
                      day.date ? `${day.label} (${day.date})` : day.label,
                      codeTitle(code),
                    ]
                    if (isOverridden) cellParts.push(copy.doodManualMark)
                    if (isConflict) cellParts.push(copy.doodConflictMark)

                    return (
                      <td
                        key={day.dayId}
                        className={`dood-cell ${isConflict ? 'dood-cell-conflict' : ''}`}
                      >
                        <button
                          type="button"
                          className={`dood-cell-btn ${codeToneClass(code)} ${isOverridden ? 'dood-cell-overridden' : ''}`}
                          aria-pressed={isSelected}
                          aria-label={cellParts.join(', ')}
                          title={cellParts.join(' · ')}
                          onClick={() => handleCellClick(row, day)}
                        >
                          <span className="dood-cell-code">{code || '·'}</span>
                          {isOverridden ? (
                            <span className="dood-override-dot" aria-hidden="true">
                              *
                            </span>
                          ) : null}
                          {isConflict ? (
                            <span className="dood-conflict-badge" aria-hidden="true">
                              !
                            </span>
                          ) : null}
                        </button>
                      </td>
                    )
                  })}
                  <td className="dood-sum-cell">{row.summary.startLabel}</td>
                  <td className="dood-sum-cell">{row.summary.finishLabel}</td>
                  <td className="dood-sum-cell">{row.summary.workDays}</td>
                  <td className="dood-sum-cell">{row.summary.holdDays}</td>
                  <td className="dood-sum-cell">{row.summary.idleDays}</td>
                  <td className="dood-sum-cell">{row.summary.travelDays}</td>
                  <td className="dood-sum-cell">{row.summary.rehearsalDays}</td>
                  <td className="dood-sum-cell dood-paid-cell">{row.summary.paidDays}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="dood-totals-row">
                <th scope="row" colSpan={2} className="dood-sticky-total">
                  {copy.doodTotalsRow}
                </th>
                {tracker.daySummaries.map((summary) => (
                  <td
                    key={summary.dayId}
                    className="dood-day-total-cell"
                    title={`Work: ${summary.workingCount}, Hold: ${summary.holdCount}, Idle: ${summary.idleCount}, Travel: ${summary.travelCount}, Rehearsal: ${summary.rehearsalCount}`}
                  >
                    <strong>{summary.workingCount}</strong>
                    {summary.holdCount + summary.travelCount + summary.rehearsalCount > 0 ? (
                      <span className="dood-day-total-sub">
                        +{summary.holdCount + summary.travelCount + summary.rehearsalCount}
                      </span>
                    ) : null}
                  </td>
                ))}
                <td className="dood-sum-cell">—</td>
                <td className="dood-sum-cell">—</td>
                <td className="dood-sum-cell">
                  <strong>{tracker.totals.workDays}</strong>
                </td>
                <td className="dood-sum-cell">
                  <strong>{tracker.totals.holdDays}</strong>
                </td>
                <td className="dood-sum-cell">
                  <strong>{tracker.totals.idleDays}</strong>
                </td>
                <td className="dood-sum-cell">
                  <strong>{tracker.totals.travelDays}</strong>
                </td>
                <td className="dood-sum-cell">
                  <strong>{tracker.totals.rehearsalDays}</strong>
                </td>
                <td className="dood-sum-cell dood-paid-cell">
                  <strong>{tracker.totals.paidDays}</strong>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {/* Selected Cell Inspector / Editor */}
      {selectedRow && selectedDay && selectedDayIndex >= 0 ? (
        <section
          className="dood-cell-editor"
          aria-label={fill(copy.doodEditorHeading, { name: selectedRow.name, day: selectedDay.label })}
        >
          <div className="dood-cell-editor-header">
            <div>
              <h3>
                {fill(copy.doodEditorHeading, {
                  name: selectedRow.castId !== null ? `${selectedRow.castId}. ${selectedRow.name}` : selectedRow.name,
                  day: selectedDay.date ? `${selectedDay.label} (${selectedDay.date})` : selectedDay.label,
                })}
              </h3>
              <p className="dood-editor-meta">
                {fill(copy.doodEditorAuto, {
                  code: selectedRow.autoCodes[selectedDayIndex] || copy.doodCodeEmpty,
                })}
                {selectedRow.overridden[selectedDayIndex] ? ` · ${copy.doodEditorManual}` : ''}
                {' · '}
                {(selectedRow.scenesByDay[selectedDayIndex]?.length ?? 0) > 0
                  ? fill(copy.doodEditorScenes, {
                      scenes: selectedRow.scenesByDay[selectedDayIndex]!.join(', '),
                    })
                  : copy.doodEditorNoScenes}
              </p>
            </div>
            <button type="button" onClick={() => setSelected(null)}>
              {copy.doodEditorClose}
            </button>
          </div>

          {selectedRow.conflicts[selectedDayIndex] && selectedDay.date ? (
            <p className="dood-conflict-banner" role="alert">
              {fill(copy.doodEditorBlackoutWarning, {
                name: selectedRow.name,
                date: selectedDay.date,
              })}
            </p>
          ) : null}

          <div className="dood-editor-codes" role="group" aria-label={copy.doodEditorPickCode}>
            {DOOD_LEGEND.map((item) => {
              const currentCode = selectedRow.codes[selectedDayIndex] ?? ''
              return (
                <button
                  key={item.code}
                  type="button"
                  className="dood-editor-code-btn"
                  aria-pressed={currentCode === item.code}
                  onClick={() => assignCellCode(selectedRow.elementId, selectedDay.dayId, item.code)}
                >
                  <span className={`dood-code-pill ${codeToneClass(item.code)}`}>{item.code}</span>
                  <span>{item.label}</span>
                </button>
              )
            })}
            <button
              type="button"
              className="dood-editor-code-btn"
              aria-pressed={(selectedRow.codes[selectedDayIndex] ?? '') === ''}
              onClick={() => assignCellCode(selectedRow.elementId, selectedDay.dayId, '')}
            >
              {copy.doodEditorClearCell}
            </button>
            {selectedRow.overridden[selectedDayIndex] ? (
              <button
                type="button"
                className="dood-editor-code-btn"
                onClick={() => resetCellToAuto(selectedRow.elementId, selectedDay.dayId)}
              >
                {copy.doodEditorResetAuto}
              </button>
            ) : null}
          </div>

          {selectedGap ? (
            <div className="dood-gap-actions">
              {(selectedRow.codes[selectedDayIndex] ?? '') !== 'I' ? (
                <button
                  type="button"
                  onClick={() => convertGapToDropPickup(selectedRow, selectedDayIndex)}
                >
                  {copy.doodEditorDropGap}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => convertGapToHold(selectedRow, selectedDayIndex)}
                >
                  {copy.doodEditorRestoreHold}
                </button>
              )}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Travel, Rehearsal & Non-Shoot Calendar Days Panel */}
      <details className="dood-non-shoot-panel">
        <summary>
          {copy.doodNonShootHeading}
          {nonShootDays.length > 0 ? ` (${nonShootDays.length})` : ''}
        </summary>
        {!hasDatedShootDays ? (
          <p className="dood-editor-meta">{copy.doodNonShootNeedDate}</p>
        ) : (
          <div className="dood-non-shoot-body">
            <form className="dood-non-shoot-form ui-quick-add" onSubmit={addNonShootDay}>
              <label>
                <span className="ui-inline-label-muted">{copy.nonShootDate}</span>
                <input
                  type="date"
                  value={nonShootDate}
                  onChange={(event) => setNonShootDate(event.target.value)}
                />
              </label>
              <label>
                <span className="ui-inline-label-muted">{copy.nonShootKind}</span>
                <select
                  className="ui-select-pill"
                  value={nonShootKind}
                  onChange={(event) => setNonShootKind(event.target.value as NonShootDayKind)}
                >
                  {nonShootDayKinds.map((kind) => (
                    <option key={kind} value={kind}>
                      {nonShootKindLabel(kind)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="ui-inline-label-muted">{copy.nonShootLabel}</span>
                <input
                  type="text"
                  value={nonShootLabel}
                  placeholder="e.g. Table Read, Fly In"
                  onChange={(event) => setNonShootLabel(event.target.value)}
                />
              </label>
              <button type="submit" disabled={!isIsoDate(nonShootDate.trim())}>
                {copy.doodAddCalendarDay}
              </button>
            </form>
            {nonShootDays.length > 0 ? (
              <ul className="dood-non-shoot-list">
                {nonShootDays.map((item) => (
                  <li key={item.date}>
                    <span className={`dood-day-kind-badge dood-day-kind-${item.kind}`}>
                      {nonShootKindLabel(item.kind)}
                    </span>
                    <span>
                      {item.date}
                      {item.label ? ` — ${item.label}` : ''}
                    </span>
                    <button type="button" onClick={() => removeNonShootDay(item.date)}>
                      {copy.doodRemoveCalendarDay}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        )}
      </details>
    </section>
  )
}

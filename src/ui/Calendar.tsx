import { useId, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  calendarEventKinds,
  newId,
  type CalendarEvent,
  type CalendarEventKind,
  type Command,
  type Project,
} from '../model'
import { isIsoDate } from '../schedule/calendar'
import {
  buildCalendarEntries,
  entriesOnDate,
  saveCalendarIcs,
  type CalendarEntry,
} from '../schedule/ics'
import { SegmentedControl } from './controls'
import { copy, fill } from './copy'

const weekdayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

const defaultDepartments = [
  'Production',
  'Directing',
  'Casting',
  'Camera',
  'Grip & Electric',
  'Art',
  'Wardrobe',
  'Hair & Makeup',
  'Locations',
  'Sound',
  'Post',
] as const

const eventKindCopy: Record<CalendarEventKind, string> = {
  prep: copy.calendarKindPrep,
  casting: copy.calendarKindCasting,
  rehearsal: copy.calendarKindRehearsal,
  scout: copy.calendarKindScout,
  gear: copy.calendarKindGear,
  wrap: copy.calendarKindWrap,
  milestone: copy.calendarKindMilestone,
}

function entryKindLabel(entry: CalendarEntry): string {
  if (entry.kind === 'shoot') return copy.calendarKindShoot
  if (entry.kind === 'task') return copy.calendarKindTask
  if (entry.kind === 'off') return copy.nonShootOff
  if (entry.kind === 'holiday') return copy.nonShootHoliday
  if (entry.kind === 'travel') return copy.nonShootTravel
  if (entry.kind in eventKindCopy) return eventKindCopy[entry.kind as CalendarEventKind]
  return entry.kind
}

function todayIso(): string {
  const now = new Date()
  const y = String(now.getFullYear()).padStart(4, '0')
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function initialYearMonth(entries: readonly CalendarEntry[], startDate?: string): { year: number; month: number } {
  const seed = isIsoDate(startDate) ? startDate : entries[0]?.date
  if (seed && isIsoDate(seed)) {
    const [y, m] = seed.split('-').map(Number)
    if (y && m) return { year: y, month: m - 1 }
  }
  const now = new Date()
  return { year: now.getFullYear(), month: now.getMonth() }
}

function formatMonthTitle(year: number, month: number): string {
  const date = new Date(Date.UTC(year, month, 1))
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date)
}

function buildMonthGrid(year: number, month: number): Array<{ iso: string; dayNum: number; inMonth: boolean }> {
  const firstDow = new Date(Date.UTC(year, month, 1)).getUTCDay()
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  const totalCells = Math.ceil((firstDow + daysInMonth) / 7) * 7
  const cells: Array<{ iso: string; dayNum: number; inMonth: boolean }> = []
  for (let i = 0; i < totalCells; i += 1) {
    const date = new Date(Date.UTC(year, month, 1 - firstDow + i))
    const y = String(date.getUTCFullYear()).padStart(4, '0')
    const m = String(date.getUTCMonth() + 1).padStart(2, '0')
    const d = String(date.getUTCDate()).padStart(2, '0')
    cells.push({
      iso: `${y}-${m}-${d}`,
      dayNum: date.getUTCDate(),
      inMonth: date.getUTCMonth() === month,
    })
  }
  return cells
}

export function Calendar({
  project,
  onCommand,
}: {
  project: Project | undefined
  onCommand: (command: Command) => void
}) {
  if (!project) {
    return <p>{copy.calendarNoProject}</p>
  }
  return <CalendarWorkspace key={project.id} project={project} onCommand={onCommand} />
}

function CalendarWorkspace({
  project,
  onCommand,
}: {
  project: Project
  onCommand: (command: Command) => void
}) {
  const entries = useMemo(() => buildCalendarEntries(project), [project])
  const activeSchedule = useMemo(
    () => project.schedules.find((item) => item.id === project.activeScheduleId),
    [project.activeScheduleId, project.schedules],
  )

  const [tab, setTab] = useState<'schedule' | 'tasks'>('schedule')
  const [viewMode, setViewMode] = useState<'month' | 'agenda'>('month')
  const [cursor, setCursor] = useState(() => initialYearMonth(entries, activeSchedule?.startDate))
  const [statusMessage, setStatusMessage] = useState('')

  // Milestone add / edit state
  const [editingEventId, setEditingEventId] = useState<string | null>(null)
  const [eventTitle, setEventTitle] = useState('')
  const [eventKind, setEventKind] = useState<CalendarEventKind>('prep')
  const [eventDate, setEventDate] = useState(() => entries[0]?.date ?? activeSchedule?.startDate ?? todayIso())
  const [eventEndDate, setEventEndDate] = useState('')
  const [eventLocationId, setEventLocationId] = useState('')
  const [eventNotes, setEventNotes] = useState('')
  const eventTitleRef = useRef<HTMLInputElement>(null)
  const eventFormRef = useRef<HTMLFormElement>(null)

  // Prep tasks state
  const [taskTitle, setTaskTitle] = useState('')
  const [taskDept, setTaskDept] = useState('')
  const [taskDueDate, setTaskDueDate] = useState('')
  const [taskNotes, setTaskNotes] = useState('')
  const [deptFilter, setDeptFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'done'>('all')
  const deptListId = useId()

  const customEvents = useMemo(
    () => [...(project.calendarEvents ?? [])].sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title)),
    [project.calendarEvents],
  )
  const prepTasks = useMemo(() => project.prepTasks ?? [], [project.prepTasks])
  const locationsById = useMemo(
    () => new Map(project.locations.map((loc) => [loc.id, loc])),
    [project.locations],
  )

  const taskDepartments = useMemo(() => {
    const names = new Set<string>()
    for (const task of prepTasks) {
      const trimmed = task.department.trim()
      if (trimmed) names.add(trimmed)
    }
    return [...names].sort((a, b) => a.localeCompare(b))
  }, [prepTasks])

  const departmentSuggestions = useMemo(() => {
    const names = new Set<string>(defaultDepartments)
    for (const dept of project.departments ?? []) {
      if (dept.name.trim()) names.add(dept.name.trim())
    }
    for (const dept of taskDepartments) names.add(dept)
    return [...names].sort((a, b) => a.localeCompare(b))
  }, [project.departments, taskDepartments])

  const filteredTasks = useMemo(() => {
    return prepTasks.filter((task) => {
      if (deptFilter && task.department.trim().toLowerCase() !== deptFilter.toLowerCase()) return false
      if (statusFilter === 'open' && task.done) return false
      if (statusFilter === 'done' && !task.done) return false
      return true
    })
  }, [deptFilter, prepTasks, statusFilter])

  const doneCount = useMemo(() => prepTasks.filter((task) => task.done).length, [prepTasks])
  const monthCells = useMemo(() => buildMonthGrid(cursor.year, cursor.month), [cursor.month, cursor.year])

  function shiftMonth(delta: number) {
    setCursor((current) => {
      const next = new Date(Date.UTC(current.year, current.month + delta, 1))
      return { year: next.getUTCFullYear(), month: next.getUTCMonth() }
    })
  }

  function resetEventForm() {
    setEditingEventId(null)
    setEventTitle('')
    setEventKind('prep')
    setEventEndDate('')
    setEventLocationId('')
    setEventNotes('')
  }

  function startEditEvent(event: CalendarEvent) {
    setEditingEventId(event.id)
    setEventTitle(event.title)
    setEventKind(event.kind)
    setEventDate(event.date)
    setEventEndDate(event.endDate ?? '')
    setEventLocationId(event.locationId ?? '')
    setEventNotes(event.notes)
  }

  function pickCalendarDate(iso: string) {
    setEventDate(iso)
    eventFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    eventTitleRef.current?.focus()
  }

  function submitEvent(formEvent: FormEvent) {
    formEvent.preventDefault()
    const trimmed = eventTitle.trim()
    if (!trimmed || !isIsoDate(eventDate)) return
    const endDate = eventEndDate.trim()
    const validEnd = isIsoDate(endDate) && endDate >= eventDate ? endDate : undefined

    if (editingEventId) {
      onCommand({
        type: 'update-calendar-event',
        eventId: editingEventId,
        patch: {
          title: trimmed,
          kind: eventKind,
          date: eventDate,
          endDate: validEnd ?? null,
          locationId: eventLocationId || null,
          notes: eventNotes,
        },
      })
      resetEventForm()
      return
    }

    onCommand({
      type: 'add-calendar-event',
      event: {
        id: newId(),
        title: trimmed,
        kind: eventKind,
        date: eventDate,
        ...(validEnd ? { endDate: validEnd } : {}),
        ...(eventLocationId ? { locationId: eventLocationId } : {}),
        notes: eventNotes,
      },
    })
    const [y, m] = eventDate.split('-').map(Number)
    if (y && m) setCursor({ year: y, month: m - 1 })
    resetEventForm()
  }

  function submitTask(formEvent: FormEvent) {
    formEvent.preventDefault()
    const trimmed = taskTitle.trim()
    if (!trimmed) return
    const due = taskDueDate.trim()
    onCommand({
      type: 'add-prep-task',
      task: {
        id: newId(),
        title: trimmed,
        department: taskDept.trim(),
        ...(isIsoDate(due) ? { dueDate: due } : {}),
        done: false,
        notes: taskNotes,
      },
    })
    setTaskTitle('')
    setTaskDueDate('')
    setTaskNotes('')
  }

  async function onExportIcs() {
    const result = await saveCalendarIcs(project)
    if (result === 'saved') setStatusMessage(copy.calendarIcsSaved)
  }

  const scheduleTabId = 'calendar-tab-schedule'
  const tasksTabId = 'calendar-tab-tasks'
  const schedulePanelId = 'calendar-panel-schedule'
  const tasksPanelId = 'calendar-panel-tasks'

  return (
    <div className="calendar-screen">
      <div className="elements-tabs" role="tablist" aria-label="Calendar sections">
        <button
          id={scheduleTabId}
          type="button"
          role="tab"
          aria-selected={tab === 'schedule'}
          aria-controls={schedulePanelId}
          onClick={() => setTab('schedule')}
        >
          {copy.calendarTabSchedule}
        </button>
        <button
          id={tasksTabId}
          type="button"
          role="tab"
          aria-selected={tab === 'tasks'}
          aria-controls={tasksPanelId}
          onClick={() => setTab('tasks')}
        >
          {copy.calendarTabTasks} ({doneCount}/{prepTasks.length})
        </button>
      </div>

      {statusMessage ? (
        <p className="scene-note" role="status">
          {statusMessage}
        </p>
      ) : null}

      {tab === 'schedule' ? (
        <section
          id={schedulePanelId}
          role="tabpanel"
          aria-labelledby={scheduleTabId}
          className="calendar-section"
        >
          <div className="calendar-toolbar">
            <SegmentedControl
              ariaLabel="Calendar view"
              value={viewMode}
              options={[
                { value: 'month', label: copy.calendarViewMonth },
                { value: 'agenda', label: copy.calendarViewAgenda },
              ]}
              onChange={setViewMode}
            />

            {viewMode === 'month' ? (
              <div className="calendar-month-nav">
                <button type="button" onClick={() => shiftMonth(-1)}>
                  {copy.calendarPrevMonth}
                </button>
                <span className="calendar-month-label" data-testid="calendar-month-label">
                  {formatMonthTitle(cursor.year, cursor.month)}
                </span>
                <button type="button" onClick={() => shiftMonth(1)}>
                  {copy.calendarNextMonth}
                </button>
              </div>
            ) : null}

            <button type="button" className="primary" onClick={() => void onExportIcs()}>
              {copy.calendarExportIcs}
            </button>
          </div>

          {viewMode === 'month' ? (
            <div className="calendar-month-scroll">
              <div className="calendar-month-grid" role="grid" aria-label={formatMonthTitle(cursor.year, cursor.month)}>
                {weekdayLabels.map((label) => (
                  <div key={label} className="calendar-weekday" role="columnheader">
                    {label}
                  </div>
                ))}
                {monthCells.map((cell) => {
                  const dayEntries = entriesOnDate(entries, cell.iso)
                  return (
                    <div
                      key={cell.iso}
                      className="calendar-cell"
                      data-outside={!cell.inMonth ? 'true' : undefined}
                      data-date={cell.iso}
                      data-selected={eventDate === cell.iso ? 'true' : undefined}
                      role="gridcell"
                      style={{ cursor: 'pointer' }}
                      onClick={() => pickCalendarDate(cell.iso)}
                    >
                      <button
                        type="button"
                        className="calendar-cell-day ui-ghost-cue"
                        aria-label={`Select ${cell.iso} for new event`}
                        onClick={(event) => {
                          event.stopPropagation()
                          pickCalendarDate(cell.iso)
                        }}
                      >
                        {cell.dayNum}
                      </button>
                      {dayEntries.length > 0 ? (
                        <ul className="calendar-cell-list">
                          {dayEntries.map((entry) => (
                            <li
                              key={`${cell.iso}:${entry.id}`}
                              className="calendar-pill"
                              data-kind={entry.kind}
                              data-done={entry.done ? 'true' : undefined}
                              title={`${entryKindLabel(entry)}: ${entry.title}${entry.locationName ? ` (${entry.locationName})` : ''}`}
                            >
                              <span className="calendar-pill-kind">{entryKindLabel(entry)}</span>{' '}
                              <span>{entry.title}</span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </div>
          ) : entries.length === 0 ? (
            <p>{copy.calendarEmpty}</p>
          ) : (
            <ul className="calendar-agenda-list" data-testid="calendar-agenda-list">
              {entries.map((entry) => (
                <li key={entry.id} className="calendar-agenda-row">
                  <div className="calendar-agenda-head">
                    <span className="calendar-agenda-date">
                      {entry.endDate ? `${entry.date} → ${entry.endDate}` : entry.date}
                    </span>
                    <span className="calendar-pill" data-kind={entry.kind} data-done={entry.done ? 'true' : undefined}>
                      {entryKindLabel(entry)}
                    </span>
                    <strong className="calendar-agenda-title">{entry.title}</strong>
                    {entry.done ? <span className="calendar-done-tag">Done</span> : null}
                  </div>
                  {entry.locationName ? (
                    <p className="calendar-agenda-meta">Location: {entry.locationName}</p>
                  ) : null}
                  {entry.detail ? <p className="calendar-agenda-meta">{entry.detail}</p> : null}
                </li>
              ))}
            </ul>
          )}

          <div className="calendar-forms-grid">
            <form ref={eventFormRef} className="calendar-card" onSubmit={submitEvent}>
              <h2>{editingEventId ? copy.calendarEditEventHeading : copy.calendarAddEventHeading}</h2>
              <div className="ui-chip-bar" role="group" aria-label="Event kind quick select">
                {calendarEventKinds.map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    className="ui-chip-btn"
                    aria-pressed={eventKind === kind}
                    onClick={() => setEventKind(kind)}
                  >
                    {eventKindCopy[kind]}
                  </button>
                ))}
              </div>
              <div className="calendar-form-fields">
                <label>
                  <span className="ui-inline-label-muted">{copy.calendarEventTitle}</span>
                  <input
                    ref={eventTitleRef}
                    type="text"
                    className="ui-inline-input ui-inline-title"
                    required
                    placeholder={copy.calendarEventTitle}
                    value={eventTitle}
                    onChange={(e) => setEventTitle(e.target.value)}
                  />
                </label>
                <label>
                  <span className="ui-inline-label-muted">{copy.calendarEventKind}</span>
                  <select
                    className="ui-select-pill"
                    value={eventKind}
                    onChange={(e) => setEventKind(e.target.value as CalendarEventKind)}
                  >
                    {calendarEventKinds.map((kind) => (
                      <option key={kind} value={kind}>
                        {eventKindCopy[kind]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="ui-inline-label-muted">{copy.calendarEventDate}</span>
                  <input
                    type="date"
                    required
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                  />
                </label>
                <label>
                  <span className="ui-inline-label-muted">{copy.calendarEventEndDate}</span>
                  <input
                    type="date"
                    min={eventDate}
                    value={eventEndDate}
                    onChange={(e) => setEventEndDate(e.target.value)}
                  />
                </label>
                <label>
                  <span className="ui-inline-label-muted">{copy.calendarEventLocation}</span>
                  <select
                    className="ui-select-pill"
                    value={eventLocationId}
                    onChange={(e) => setEventLocationId(e.target.value)}
                  >
                    <option value="">{copy.calendarEventNoLocation}</option>
                    {project.locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="calendar-field-wide">
                  <span className="ui-inline-label-muted">{copy.calendarEventNotes}</span>
                  <textarea
                    rows={2}
                    className="ui-inline-textarea"
                    placeholder={copy.calendarEventNotes}
                    value={eventNotes}
                    onChange={(e) => setEventNotes(e.target.value)}
                  />
                </label>
              </div>
              <div className="calendar-form-actions">
                <button type="submit" className="primary">
                  {editingEventId ? copy.calendarSaveEventAction : copy.calendarAddEventAction}
                </button>
                {editingEventId ? (
                  <button type="button" onClick={resetEventForm}>
                    {copy.calendarCancelEdit}
                  </button>
                ) : null}
              </div>
            </form>

            {customEvents.length > 0 ? (
              <div className="calendar-card">
                <h2>{copy.calendarCustomEventsHeading}</h2>
                <ul className="calendar-event-list">
                  {customEvents.map((event) => {
                    const loc = event.locationId ? locationsById.get(event.locationId) : undefined
                    return (
                      <li key={event.id} className="calendar-event-row">
                        <div className="calendar-event-info">
                          <span className="calendar-agenda-date">
                            {event.endDate ? `${event.date} → ${event.endDate}` : event.date}
                          </span>
                          <span className="calendar-pill" data-kind={event.kind}>
                            {eventKindCopy[event.kind]}
                          </span>
                          <strong>{event.title}</strong>
                          {loc ? <span className="calendar-agenda-meta">({loc.name})</span> : null}
                          {event.notes.trim() ? (
                            <p className="calendar-agenda-meta">{event.notes.trim()}</p>
                          ) : null}
                        </div>
                        <div className="calendar-event-actions">
                          <button
                            type="button"
                            aria-label={`${copy.calendarEditEvent}, ${event.title}`}
                            onClick={() => startEditEvent(event)}
                          >
                            {copy.calendarEditEvent}
                          </button>
                          <button
                            type="button"
                            aria-label={`${copy.calendarRemoveEvent}, ${event.title}`}
                            onClick={() => {
                              if (editingEventId === event.id) resetEventForm()
                              onCommand({ type: 'remove-calendar-event', eventId: event.id })
                            }}
                          >
                            {copy.calendarRemoveEvent}
                          </button>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ) : null}
          </div>
        </section>
      ) : (
        <section
          id={tasksPanelId}
          role="tabpanel"
          aria-labelledby={tasksTabId}
          className="calendar-section"
        >
          <p className="prep-summary" data-testid="prep-tasks-summary">
            {fill(copy.prepTasksCompleteCount, {
              done: String(doneCount),
              total: String(prepTasks.length),
            })}
          </p>

          <form className="ui-quick-add" aria-label={copy.prepTasksHeading} onSubmit={submitTask}>
            <datalist id={deptListId}>
              {departmentSuggestions.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            <label>
              <span className="ui-inline-label-muted">{copy.prepTaskTitle}</span>
              <input
                type="text"
                required
                placeholder={copy.prepTaskTitle}
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
              />
            </label>
            <label>
              <span className="ui-inline-label-muted">{copy.prepTaskDepartment}</span>
              <input
                type="text"
                list={deptListId}
                placeholder={copy.prepTaskDepartment}
                value={taskDept}
                onChange={(e) => setTaskDept(e.target.value)}
              />
            </label>
            <label>
              <span className="ui-inline-label-muted">{copy.prepTaskDueDate}</span>
              <input
                type="date"
                value={taskDueDate}
                onChange={(e) => setTaskDueDate(e.target.value)}
              />
            </label>
            <label>
              <span className="ui-inline-label-muted">{copy.prepTaskNotes}</span>
              <input
                type="text"
                placeholder={copy.prepTaskNotes}
                value={taskNotes}
                onChange={(e) => setTaskNotes(e.target.value)}
              />
            </label>
            <button type="submit" className="primary">
              {copy.prepTaskAddAction}
            </button>
          </form>

          <div className="prep-toolbar">
            <label>
              <span className="ui-inline-label-muted">{copy.prepTaskFilterDepartment}</span>
              <select
                className="ui-select-pill"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
              >
                <option value="">{copy.prepAllDepartments}</option>
                {taskDepartments.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="ui-inline-label-muted">{copy.prepTaskFilterStatus}</span>
              <select
                className="ui-select-pill"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'open' | 'done')}
              >
                <option value="all">{copy.prepTaskStatusAll}</option>
                <option value="open">{copy.prepTaskStatusOpen}</option>
                <option value="done">{copy.prepTaskStatusDone}</option>
              </select>
            </label>
          </div>

          {prepTasks.length === 0 ? (
            <p>{copy.prepTasksEmpty}</p>
          ) : filteredTasks.length === 0 ? (
            <p>{copy.prepTasksFilteredEmpty}</p>
          ) : (
            <ul className="prep-task-list" data-testid="prep-task-list">
              {filteredTasks.map((task) => (
                <li key={task.id} className="prep-task-row" data-done={task.done ? 'true' : undefined}>
                  <label className="prep-task-check">
                    <input
                      type="checkbox"
                      checked={task.done}
                      aria-label={`Mark ${task.title} complete`}
                      onChange={(e) =>
                        onCommand({
                          type: 'update-prep-task',
                          taskId: task.id,
                          patch: { done: e.target.checked },
                        })
                      }
                    />
                    <span className="prep-task-title">{task.title}</span>
                  </label>
                  <div className="prep-task-meta">
                    {task.department.trim() ? (
                      <span className="calendar-pill" data-kind="prep">
                        {task.department.trim()}
                      </span>
                    ) : null}
                    {task.dueDate ? <span className="calendar-agenda-date">{task.dueDate}</span> : null}
                    {task.notes.trim() ? <span className="calendar-agenda-meta">{task.notes.trim()}</span> : null}
                  </div>
                  <button
                    type="button"
                    aria-label={`${copy.prepTaskRemoveAction}, ${task.title}`}
                    onClick={() => onCommand({ type: 'remove-prep-task', taskId: task.id })}
                  >
                    {copy.prepTaskRemoveAction}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}

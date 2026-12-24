import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react'
import { callSheetView } from '../callsheet/document'
import { callSheetPatch, dayFill, nextCalls, type DayFill } from '../callsheet/fill'
import { phoneCallSheetHtml } from '../export/callsheet-html'
import { callSheetFileName, callSheetHtmlName, callSheetZipName } from '../files/name'
import {
  newId,
  type CallSheet,
  type CallSheetPatch,
  type Command,
  type Contact,
  type Project,
} from '../model'
import type { CallSheetLink, CallSheetNote, CallTime, Hospital, Weather } from '../model/types'
import { weather } from '../net/weather'
import { callSheetPdf, callSheetZip } from '../pdf/callsheet'
import { saveCallSheetFile } from '../pdf/save-callsheet'
import { loadScriptFont } from '../pdf/script'
import { shootDays } from '../schedule/days'
import { plannedShotsForDay } from '../shoot/dpr'
import { listContacts } from '../store/db'
import { CallSheetPreview } from './CallSheetPreview'
import { ToggleSwitch } from './controls'
import { copy } from './copy'
import { setExporting as markExporting } from './update'

const CallSheetDispatchPanel = __LIVE_SYNC_ENABLED__
  ? lazy(() => import('./CallSheetDispatchPanel'))
  : null

type CallSheetTab = 'calls' | 'details' | 'weather' | 'notes' | 'dispatch'

const callPresets = ['06:00', '07:00', '08:00'] as const

export function CallSheets({
  project,
  onCommand,
}: {
  project: Project | undefined
  onCommand: (command: Command) => void
}) {
  const [picked, setPicked] = useState('')
  const [activeTab, setActiveTab] = useState<CallSheetTab>('calls')
  const [contacts, setContacts] = useState<Contact[] | null>(null)
  const ensured = useRef('')
  const days = project ? shootDays(project) : []
  const dayId = days.some((day) => day.dayId === picked) ? picked : (days[0]?.dayId ?? '')
  const fill = project && dayId ? dayFill(project, dayId) : null
  const sheet =
    project && dayId
      ? project.callSheets.find((item) => item.dayId === dayId && item.scheduleId === project.activeScheduleId)
      : undefined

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

  useEffect(() => {
    if (!project || !dayId) return
    const next = dayFill(project, dayId)
    if (!next) return
    const current = project.callSheets.find(
      (item) => item.dayId === dayId && item.scheduleId === project.activeScheduleId,
    )
    if (!current) {
      const signature = `add:${project.id}:${project.activeScheduleId}:${dayId}`
      // Set before dispatch. Strict mode runs this effect twice on the same ref.
      if (ensured.current === signature) return
      ensured.current = signature
      onCommand({
        type: 'add-call-sheet',
        callSheet: {
          id: newId(),
          dayId,
          scheduleId: project.activeScheduleId,
          generalCall: '',
          calls: nextCalls([], next.contactIds),
          locationIds: [...next.locationIds],
          notes: [],
          links: [],
          forCast: true,
        },
      })
      return
    }
    const patch = callSheetPatch(current, next)
    if (!patch) return
    const signature = `sync:${current.id}:${next.contactIds.join('\n')}:${next.locationIds.join('\n')}`
    if (ensured.current === signature) return
    ensured.current = signature
    onCommand({ type: 'update-call-sheet', callSheetId: current.id, patch })
  }, [project, dayId, onCommand])

  if (!project || days.length === 0) {
    return (
      <section className="call-sheet-form">
        <div className="guided-empty-card">
          <p>{copy.callSheetsEmpty}</p>
          {project ? (
            <a className="button-link primary" href="#/stripboard">
              {copy.openStripboard}
            </a>
          ) : null}
        </div>
      </section>
    )
  }

  function onDay(value: string) {
    ensured.current = ''
    setPicked(value)
  }

  const notesAndLinksCount = (sheet?.notes.length ?? 0) + (sheet?.links.length ?? 0)
  const missingCallTimes = sheet ? sheet.calls.filter((call) => call.time.trim() === '').length : 0

  return (
    <section className="call-sheet-form">
      <div className="cs-command-bar">
        <div className="ui-row-flex">
          <label className="cs-day-select">
            <span className="ui-prop-label">{copy.shootDay}</span>
            <select
              className="ui-select-pill"
              value={dayId}
              onChange={(event) => onDay(event.target.value)}
            >
              <option value="">{copy.shootDay}</option>
              {days.map((day) => (
                <option key={day.dayId} value={day.dayId}>
                  {day.label}
                </option>
              ))}
            </select>
          </label>
          {days.length > 1 && days.length <= 10 ? (
            <div className="ui-chip-bar" role="group" aria-label="Quick shoot day switcher">
              {days.map((day) => (
                <button
                  key={day.dayId}
                  type="button"
                  className="ui-chip-btn"
                  aria-pressed={day.dayId === dayId}
                  onClick={() => onDay(day.dayId)}
                >
                  {day.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        {fill && sheet ? (
          <div className="cs-summary-pills">
            <span className="meta-pill">
              {fill.scenes.length} {copy.scenes.toLowerCase()}
            </span>
            <span className="meta-pill">
              {sheet.calls.length} {copy.callTimes.toLowerCase()}
            </span>
            {sheet.generalCall.trim() ? (
              <span className="meta-pill meta-pill-accent">
                {copy.generalCall}: {sheet.generalCall}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      {!fill ? (
        <div className="guided-empty-card cs-start-card">
          <ol className="workflow-steps">
            <li className="workflow-step active">{copy.callSheetStepPickDay}</li>
            <li className="workflow-step">{copy.callSheetStepCallTimes}</li>
            <li className="workflow-step">{copy.callSheetStepExport}</li>
          </ol>
          <p className="help">{copy.callSheetSelectPrompt}</p>
          <div className="cs-day-chips">
            {days.map((day) => (
              <button
                key={day.dayId}
                type="button"
                className="primary"
                onClick={() => onDay(day.dayId)}
              >
                {day.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="cs-workspace">
          <div className="call-sheet-editor">
            <div className="subnav-tabs" role="tablist" aria-label={copy.callTimes}>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'calls'}
                onClick={() => setActiveTab('calls')}
              >
                {copy.callSheetTabCallTimes}
                {missingCallTimes > 0 ? <span className="subnav-badge">{missingCallTimes}</span> : null}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'details'}
                onClick={() => setActiveTab('details')}
              >
                {copy.callSheetTabDayDetails}
                <span className="subnav-badge">{fill.scenes.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'weather'}
                onClick={() => setActiveTab('weather')}
              >
                {copy.callSheetTabWeather}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'notes'}
                onClick={() => setActiveTab('notes')}
              >
                {copy.callSheetTabNotesLinks}
                {notesAndLinksCount > 0 ? <span className="subnav-badge">{notesAndLinksCount}</span> : null}
              </button>
              {CallSheetDispatchPanel ? (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'dispatch'}
                  onClick={() => setActiveTab('dispatch')}
                >
                  {copy.callSheetTabDispatch}
                </button>
              ) : null}
            </div>

            {activeTab === 'dispatch' && CallSheetDispatchPanel && project && sheet ? (
              <Suspense fallback={null}>
                <CallSheetDispatchPanel
                  project={project}
                  sheet={sheet}
                  contacts={contacts ?? []}
                />
              </Suspense>
            ) : null}

            {activeTab === 'calls' && sheet ? (
              <section aria-label={copy.callTimes} className="ui-card">
                <div className="ui-card-head">
                  <h2>{copy.callTimes}</h2>
                  {missingCallTimes > 0 ? (
                    <span className="meta-pill meta-pill-accent">{missingCallTimes} missing</span>
                  ) : sheet.calls.length > 0 ? (
                    <span className="meta-pill">All times set</span>
                  ) : null}
                </div>
                <GeneralCallField key={`${sheet.id}:${sheet.generalCall}`} sheet={sheet} onCommand={onCommand} />
                {sheet.calls.length === 0 ? (
                  <p className="help">{copy.callSheetNoCrewYet}</p>
                ) : (
                  <div className="ui-sheet-wrap">
                    <div className="ui-row-between" aria-hidden="true">
                      <span className="ui-prop-label">Crew &amp; department</span>
                      <span className="ui-prop-label">Call time · Offsets · Private note</span>
                    </div>
                    <div className="cs-call-rows">
                      {sheet.calls.map((call, index) => (
                        <CallTimeRow
                          key={`${index}:${call.contactId}:${call.time}:${call.privateNote ?? ''}`}
                          project={project}
                          sheet={sheet}
                          call={call}
                          contacts={contacts ?? []}
                          onCommand={onCommand}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </section>
            ) : null}

            {activeTab === 'details' ? <DayPreview project={project} dayId={dayId} fill={fill} /> : null}

            {activeTab === 'weather' && sheet ? (
              <WeatherEditor project={project} sheet={sheet} onCommand={onCommand} />
            ) : null}

            {activeTab === 'notes' && sheet ? (
              <NotesAndLinksEditor project={project} sheet={sheet} onCommand={onCommand} />
            ) : null}
          </div>

          {sheet ? (
            <div className="cs-export-col">
              <CallSheetExport project={project} sheet={sheet} contacts={contacts ?? []} onCommand={onCommand} />
            </div>
          ) : null}
        </div>
      )}
    </section>
  )
}

function DayPreview({ project, dayId, fill }: { project: Project; dayId: string; fill: DayFill }) {
  const locations = fill.locationIds.flatMap((id) => {
    const location = project.locations.find((item) => item.id === id)
    return location ? [location] : []
  })
  const plannedShots = plannedShotsForDay(project, dayId)
  return (
    <div className="cs-details-grid">
      <section aria-label={copy.scenes} className="ui-card">
        <h2>{copy.scenes}</h2>
        {fill.scenes.length === 0 ? (
          <p className="help">{copy.noScenesDay}</p>
        ) : (
          <ul className="cs-compact-list">
            {fill.scenes.map((scene) => (
              <li key={scene.key}>
                <h3>{scene.text}</h3>
              </li>
            ))}
          </ul>
        )}
      </section>
      {fill.cast.length === 0 ? null : (
        <section aria-label={copy.cast} className="ui-card">
          <h2>{copy.cast}</h2>
          <ul className="cs-compact-list">
            {fill.cast.map((member) => (
              <li key={member.id}>{`${member.castId} ${member.name}`}</li>
            ))}
          </ul>
        </section>
      )}
      {locations.length === 0 ? null : (
        <section aria-label={copy.locations} className="ui-card">
          <h2>{copy.locations}</h2>
          {locations.map((location) => (
            <article key={location.id} aria-label={location.name || undefined} className="cs-subcard">
              {location.name ? <p className="cs-item-title">{location.name}</p> : null}
              {location.address ? <p>{location.address}</p> : null}
              {location.parking ? <p className="help">{location.parking}</p> : null}
              {hospitalLines(location.hospital).map((line, index) => (
                <p key={`${index}:${line}`} className="help">{line}</p>
              ))}
            </article>
          ))}
        </section>
      )}
      {fill.agenda.length === 0 ? null : (
        <section aria-label={copy.agenda} className="ui-card">
          <h2>{copy.agenda}</h2>
          <ul className="cs-compact-list">
            {fill.agenda.map((item) => (
              <li key={item.key}>{item.text}</li>
            ))}
          </ul>
        </section>
      )}
      <section aria-label={copy.plannedShotsForDay} className="ui-card call-sheet-planned-shots">
        <div className="call-sheet-planned-head">
          <h2>{copy.plannedShotsForDay}</h2>
          <a className="button-link" href="#/set-log">
            {copy.openSetLogCheckoff}
          </a>
        </div>
        {plannedShots.length === 0 ? (
          <p className="help">{copy.plannedShotsEmpty}</p>
        ) : (
          <ul className="call-sheet-shot-list">
            {plannedShots.map((item) => {
              const specs = [item.shot.size, item.shot.angle, item.shot.movement, item.shot.lens]
                .filter((part) => part.trim().length > 0)
                .join(' · ')
              return (
                <li key={item.shot.id}>
                  <strong>
                    Sc. {item.sceneNumber} — Shot {item.shot.number}
                  </strong>
                  {item.shot.description ? `: ${item.shot.description}` : ''}
                  {specs ? <span className="call-sheet-shot-specs"> ({specs})</span> : null}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}

function NotesAndLinksEditor({
  project,
  sheet,
  onCommand,
}: {
  project: Project
  sheet: CallSheet
  onCommand: (command: Command) => void
}) {
  const production = sheet.notes.flatMap((note, index) => (note.departmentId === undefined ? [{ note, index }] : []))
  const departments = sheet.notes.flatMap((note, index) => (note.departmentId === undefined ? [] : [{ note, index }]))
  return (
    <div className="cs-notes-stack">
      <div className="ui-card">
        <section aria-label={copy.productionNotes}>
          <h2>{copy.productionNotes}</h2>
          <NoteList project={project} notes={production} onRemove={(index) => removeNote(sheet, index, onCommand)} />
        </section>
        <section aria-label={copy.departmentNotes}>
          <h2>{copy.departmentNotes}</h2>
          <NoteList project={project} notes={departments} onRemove={(index) => removeNote(sheet, index, onCommand)} />
        </section>
        <NoteForm key={sheet.id} project={project} sheet={sheet} onCommand={onCommand} />
      </div>
      <section aria-label={copy.bulletinBoard} className="ui-card">
        <h2>{copy.bulletinBoard}</h2>
        {sheet.links.length === 0 ? null : (
          <ul className="cs-compact-list">
            {sheet.links.map((link, index) => (
              <li key={`${index}:${link.label}:${link.url}`} className="cs-inline-item">
                <LinkLine link={link} />
                <button type="button" className="ui-ghost-cue" onClick={() => removeLink(sheet, index, onCommand)}>
                  {copy.removeLink}
                </button>
              </li>
            ))}
          </ul>
        )}
        <LinkForm key={sheet.id} sheet={sheet} onCommand={onCommand} />
      </section>
    </div>
  )
}

const previewLayouts = [
  ['desktop', copy.previewDesktop],
  ['phone', copy.previewPhone],
  ['print', copy.previewPrint],
] as const

function CallSheetExport({
  project,
  sheet,
  contacts,
  onCommand,
}: {
  project: Project
  sheet: CallSheet
  contacts: Contact[]
  onCommand: (command: Command) => void
}) {
  const view = callSheetView(project, sheet, contacts)
  const [layout, setLayout] = useState<(typeof previewLayouts)[number][0]>('desktop')
  const busy = useRef(false)
  const [holding, setHolding] = useState<'pdf' | 'zip' | 'html' | null>(null)
  const [status, setStatus] = useState('')
  if (!view) return null
  const current = view

  async function onExport(kind: 'pdf' | 'zip' | 'html') {
    if (busy.current) return
    if (kind === 'zip' && sheet.calls.length === 0) return
    busy.current = true
    setHolding(kind)
    setStatus('')
    markExporting(true)
    try {
      const saved = await exportCallSheet(kind)
      if (saved !== 'saved') setStatus('')
    } catch {
      setStatus(copy.pdfFailed)
    } finally {
      busy.current = false
      setHolding(null)
      markExporting(false)
    }
  }

  async function exportCallSheet(kind: 'pdf' | 'zip' | 'html'): Promise<'saved' | 'aborted'> {
    if (kind === 'html') {
      const bytes = new TextEncoder().encode(phoneCallSheetHtml(current))
      return saveCallSheetFile(bytes, callSheetHtmlName(current.date, current.dayNumber), 'html')
    }
    const fontBytes = await loadScriptFont()
    if (kind === 'pdf') {
      return saveCallSheetFile(
        await callSheetPdf(project, sheet, contacts, fontBytes),
        callSheetFileName(current.date, current.dayNumber),
        'pdf',
      )
    }
    return saveCallSheetFile(
      await callSheetZip(project, sheet, contacts, fontBytes),
      callSheetZipName(current.date, current.dayNumber),
      'zip',
    )
  }

  return (
    <section aria-label={copy.callSheetPreview} className="cs-export-stack">
      <div className="ui-card cs-export-card">
        <div className="ui-card-head">
          <h2>{copy.callSheetExportHeading}</h2>
        </div>
        <div className="call-sheet-actions">
          <button
            type="button"
            className="primary"
            disabled={holding !== null}
            aria-busy={holding === 'pdf'}
            onClick={() => void onExport('pdf')}
          >
            {copy.exportCallSheetPdf}
            {holding === 'pdf' ? <span className="call-sheet-spinner" aria-hidden="true" /> : null}
          </button>
          <button
            type="button"
            disabled={holding !== null}
            aria-busy={holding === 'html'}
            onClick={() => void onExport('html')}
          >
            {copy.exportPhoneCallSheet}
            {holding === 'html' ? <span className="call-sheet-spinner" aria-hidden="true" /> : null}
          </button>
          <button
            type="button"
            disabled={holding !== null || sheet.calls.length === 0}
            aria-busy={holding === 'zip'}
            onClick={() => void onExport('zip')}
          >
            {copy.exportPdfEachPerson}
            {holding === 'zip' ? <span className="call-sheet-spinner" aria-hidden="true" /> : null}
          </button>
        </div>
        <ToggleSwitch
          className="call-sheet-check"
          checked={sheet.forCast}
          onChange={(checked) =>
            onCommand({
              type: 'update-call-sheet',
              callSheetId: sheet.id,
              patch: { forCast: checked },
            })
          }
          label={copy.forCast}
        />
        {status ? <p role="alert" className="error">{status}</p> : null}
      </div>

      <div className="ui-card cs-preview-card">
        <div className="ui-card-head">
          <h2>{copy.callSheetPreview}</h2>
          <div className="call-sheet-tabs" role="tablist" aria-label={copy.callSheetPreview}>
            {previewLayouts.map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`call-sheet-tab-${id}`}
                aria-selected={layout === id}
                aria-controls="call-sheet-preview-panel"
                onClick={() => setLayout(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div role="tabpanel" id="call-sheet-preview-panel" aria-labelledby={`call-sheet-tab-${layout}`}>
          <CallSheetPreview view={view} layout={layout} />
        </div>
      </div>
    </section>
  )
}

function GeneralCallField({
  sheet,
  onCommand,
}: {
  sheet: CallSheet
  onCommand: (command: Command) => void
}) {
  const [draft, setDraft] = useState(sheet.generalCall)
  const inputId = useId()

  function applyPreset(preset: string) {
    setDraft(preset)
    if (preset !== sheet.generalCall) {
      onCommand({ type: 'update-call-sheet', callSheetId: sheet.id, patch: { generalCall: preset } })
    }
  }

  return (
    <div className="cs-general-call-row">
      <div className="ui-prop-item">
        <label className="ui-prop-label" htmlFor={inputId}>
          {copy.generalCall}
        </label>
        <input
          id={inputId}
          className="ui-inline-input"
          value={draft}
          placeholder="07:00"
          onChange={(event) => setDraft(event.target.value)}
          onBlur={(event) => {
            const next = event.relatedTarget
            if (next instanceof HTMLElement && next.dataset.callSheetAction === 'set-all') return
            if (draft === sheet.generalCall) return
            onCommand({ type: 'update-call-sheet', callSheetId: sheet.id, patch: { generalCall: draft } })
          }}
        />
      </div>
      <div className="ui-chip-bar" role="group" aria-label="General call presets">
        {callPresets.map((preset) => (
          <button
            key={preset}
            type="button"
            className="ui-chip-btn"
            aria-pressed={draft.trim() === preset}
            onClick={() => applyPreset(preset)}
          >
            {preset}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="ui-pill-btn"
        data-tone="accent"
        data-call-sheet-action="set-all"
        disabled={draft.trim() === '' || sheet.calls.length === 0}
        onClick={() => {
          const calls = sheet.calls.map((call) => withTime(call, draft))
          const patch: CallSheetPatch = { calls }
          if (draft !== sheet.generalCall) patch.generalCall = draft
          onCommand({ type: 'update-call-sheet', callSheetId: sheet.id, patch })
        }}
      >
        {copy.setAllCallTimes}
      </button>
    </div>
  )
}

function CallTimeRow({
  project,
  sheet,
  call,
  contacts,
  onCommand,
}: {
  project: Project
  sheet: CallSheet
  call: CallTime
  contacts: Contact[]
  onCommand: (command: Command) => void
}) {
  const [time, setTime] = useState(call.time)
  const [note, setNote] = useState(call.privateNote ?? '')
  const person = contacts.find((item) => item.id === call.contactId)
  const name = person?.name ?? ''
  const refs = project.contacts.flatMap((ref, index) => (ref.contactId === call.contactId ? [{ ref, index }] : []))

  function commit(nextTime: string, nextNote: string) {
    const trimmed = nextNote.trim()
    const previous = call.privateNote ?? ''
    if (nextTime === call.time && trimmed === previous) return
    const row: CallTime = { contactId: call.contactId, time: nextTime }
    if (trimmed.length > 0) row.privateNote = trimmed
    onCommand({
      type: 'update-call-sheet',
      callSheetId: sheet.id,
      patch: {
        calls: sheet.calls.map((item) => (item.contactId === call.contactId ? row : item)),
      },
    })
  }

  function applyOffset(deltaMinutes: number | 'gen') {
    if (deltaMinutes === 'gen') {
      const gen = sheet.generalCall.trim()
      if (!gen) return
      setTime(gen)
      commit(gen, note)
      return
    }
    const anchor = time.trim() || sheet.generalCall.trim()
    const shifted = shiftTimeHHMM(anchor, deltaMinutes)
    if (!shifted) return
    setTime(shifted)
    commit(shifted, note)
  }

  const canShift = parseTimeHHMM(time.trim() || sheet.generalCall.trim()) !== null
  const hasGen = sheet.generalCall.trim().length > 0

  return (
    <article aria-label={name || undefined} className="cs-call-row">
      <div className="cs-call-person">
        {name ? <p className="cs-item-title">{name}</p> : null}
        {refs.map(({ ref, index }) => {
          const department = project.departments?.find((item) => item.id === ref.departmentId)
          const parts = [department?.name ?? '', ref.role].filter((part) => part.trim() !== '')
          if (parts.length === 0) return null
          return (
            <p key={`${index}:${ref.departmentId}:${ref.role}`} className="help">
              {parts.join(' ')}
            </p>
          )
        })}
      </div>
      <div className="cs-call-inputs">
        <div className="ui-prop-item">
          <div className="ui-row-flex">
            <input
              className="ui-inline-input ui-milestone-time"
              aria-label={copy.callTime}
              placeholder="07:00"
              value={time}
              onChange={(event) => setTime(event.target.value)}
              onBlur={() => commit(time, note)}
            />
            {time.trim() === '' ? <span className="cs-missing-badge">{copy.noCallTime}</span> : null}
          </div>
          <div className="ui-chip-bar">
            <button
              type="button"
              className="ui-chip-btn"
              disabled={!canShift}
              title="30 minutes earlier"
              onClick={() => applyOffset(-30)}
            >
              −30m
            </button>
            <button
              type="button"
              className="ui-chip-btn"
              disabled={!hasGen}
              title="Match general call"
              onClick={() => applyOffset('gen')}
            >
              =Gen
            </button>
            <button
              type="button"
              className="ui-chip-btn"
              disabled={!canShift}
              title="30 minutes later"
              onClick={() => applyOffset(30)}
            >
              +30m
            </button>
          </div>
        </div>
        <div className="ui-prop-item">
          <input
            className="ui-inline-input"
            aria-label={copy.privateNote}
            placeholder="+ Note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            onBlur={() => commit(time, note)}
          />
        </div>
      </div>
    </article>
  )
}

function NoteList({
  project,
  notes,
  onRemove,
}: {
  project: Project
  notes: { note: CallSheetNote; index: number }[]
  onRemove: (index: number) => void
}) {
  if (notes.length === 0) return null
  return (
    <ul className="cs-compact-list">
      {notes.map(({ note, index }) => {
        const department = note.departmentId
          ? project.departments?.find((item) => item.id === note.departmentId)
          : undefined
        return (
          <li key={`${index}:${note.text}`} className="cs-inline-item">
            <div className="cs-note-body">
              {department ? <span className="meta-pill">{department.name}</span> : null}
              <p>{note.text}</p>
            </div>
            <button type="button" className="ui-ghost-cue" onClick={() => onRemove(index)}>
              {copy.removeNote}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function NoteForm({
  project,
  sheet,
  onCommand,
}: {
  project: Project
  sheet: CallSheet
  onCommand: (command: Command) => void
}) {
  const [departmentId, setDepartmentId] = useState('')
  const [text, setText] = useState('')
  const departments = project.departments ?? []
  const deptSelectId = useId()
  const noteInputId = useId()

  function submitNote() {
    const trimmed = text.trim()
    if (trimmed.length === 0) return
    const note: CallSheetNote = departmentId ? { departmentId, text: trimmed } : { text: trimmed }
    onCommand({
      type: 'update-call-sheet',
      callSheetId: sheet.id,
      patch: { notes: [...sheet.notes, note] },
    })
    setText('')
  }

  return (
    <form
      aria-label={copy.addNote}
      onSubmit={(event) => {
        event.preventDefault()
        submitNote()
      }}
    >
      <div className="ui-row-flex">
        <label htmlFor={deptSelectId} className="sr-only">
          {copy.department}
        </label>
        <select
          id={deptSelectId}
          className="ui-select-pill"
          aria-label={copy.department}
          value={departmentId}
          onChange={(event) => setDepartmentId(event.target.value)}
        >
          <option value="">{copy.productionNotes}</option>
          {departments.map((department) => (
            <option key={department.id} value={department.id}>
              {department.name}
            </option>
          ))}
        </select>
        {departments.length > 0 ? (
          <div className="ui-chip-bar" role="group" aria-label="Quick department tag">
            <button
              type="button"
              className="ui-chip-btn"
              aria-pressed={departmentId === ''}
              onClick={() => setDepartmentId('')}
            >
              All
            </button>
            {departments.map((department) => (
              <button
                key={department.id}
                type="button"
                className="ui-chip-btn"
                aria-pressed={departmentId === department.id}
                onClick={() => setDepartmentId(department.id)}
              >
                {department.name}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="ui-prop-item">
        <label htmlFor={noteInputId} className="ui-prop-label">
          {copy.note}
        </label>
        <textarea
          id={noteInputId}
          rows={2}
          className="ui-inline-textarea"
          placeholder="Add a note for crew… (Ctrl/Cmd+Enter to add)"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
              event.preventDefault()
              submitNote()
            }
          }}
        />
      </div>
      <div className="call-sheet-actions">
        <button type="submit" className="ui-pill-btn" data-tone="accent" disabled={text.trim().length === 0}>
          {copy.addNote}
        </button>
      </div>
    </form>
  )
}

function LinkLine({ link }: { link: CallSheetLink }) {
  const href = httpUrl(link.url)
  if (!href) return <p>{link.label}</p>
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {link.label}
    </a>
  )
}

function LinkForm({ sheet, onCommand }: { sheet: CallSheet; onCommand: (command: Command) => void }) {
  const [label, setLabel] = useState('')
  const [url, setUrl] = useState('')
  const [autoLabel, setAutoLabel] = useState('')
  const labelId = useId()
  const urlId = useId()

  function handleUrlChange(nextUrl: string) {
    setUrl(nextUrl)
    if (label.trim() === '' || label === autoLabel) {
      const inferred = inferLinkLabel(nextUrl)
      if (inferred) {
        setLabel(inferred)
        setAutoLabel(inferred)
      }
    }
  }

  return (
    <form
      aria-label={copy.addLink}
      onSubmit={(event) => {
        event.preventDefault()
        const nextLabel = label.trim()
        const nextUrl = url.trim()
        if (nextLabel.length === 0 || nextUrl.length === 0) return
        onCommand({
          type: 'update-call-sheet',
          callSheetId: sheet.id,
          patch: { links: [...sheet.links, { label: nextLabel, url: nextUrl }] },
        })
        setLabel('')
        setUrl('')
        setAutoLabel('')
      }}
    >
      <div className="ui-prop-grid">
        <div className="ui-prop-item">
          <label className="ui-prop-label" htmlFor={labelId}>
            {copy.linkLabel}
          </label>
          <input
            id={labelId}
            className="ui-inline-input"
            placeholder="Parking map, sides folder…"
            value={label}
            onChange={(event) => {
              setLabel(event.target.value)
              setAutoLabel('')
            }}
          />
        </div>
        <div className="ui-prop-item">
          <label className="ui-prop-label" htmlFor={urlId}>
            {copy.linkUrl}
          </label>
          <input
            id={urlId}
            className="ui-inline-input"
            placeholder="https://…"
            value={url}
            onChange={(event) => handleUrlChange(event.target.value)}
          />
        </div>
      </div>
      <div className="call-sheet-actions">
        <button
          type="submit"
          className="ui-pill-btn"
          data-tone="accent"
          disabled={label.trim().length === 0 || url.trim().length === 0}
        >
          {copy.addLink}
        </button>
      </div>
    </form>
  )
}

function WeatherEditor({
  project,
  sheet,
  onCommand,
}: {
  project: Project
  sheet: CallSheet
  onCommand: (command: Command) => void
}) {
  const online = useOnline()
  const mounted = useRef(true)
  const busyRef = useRef(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const point = forecastPoint(project, sheet)
  const day = shootDays(project).find((item) => item.dayId === sheet.dayId)
  const status = busy ? copy.gettingForecast : failed && online ? copy.forecastFailed : ''

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  async function onForecast() {
    if (!online || busyRef.current || !point) return
    busyRef.current = true
    setBusy(true)
    setFailed(false)
    try {
      const result = await weather.forecast(point.lat, point.lon, day?.date)
      if (!mounted.current) return
      if (result === 'outside') return
      if (result === null) {
        setFailed(true)
        return
      }
      onCommand({ type: 'update-call-sheet', callSheetId: sheet.id, patch: { weather: result } })
    } finally {
      busyRef.current = false
      if (mounted.current) setBusy(false)
    }
  }

  return (
    <section aria-label={copy.weather} className="ui-card">
      <div className="ui-card-head">
        <h2>{copy.weather}</h2>
        <button
          type="button"
          className="ui-pill-btn"
          data-tone="accent"
          disabled={!online || busy || !point}
          onClick={() => void onForecast()}
        >
          {copy.getForecast}
        </button>
      </div>
      {status ? <p role="status" className="help">{status}</p> : null}
      <WeatherFields key={weatherKey(sheet.weather)} sheet={sheet} onCommand={onCommand} />
    </section>
  )
}

function WeatherFields({
  sheet,
  onCommand,
}: {
  sheet: CallSheet
  onCommand: (command: Command) => void
}) {
  const saved = sheet.weather
  const [summary, setSummary] = useState(saved?.summary ?? '')
  const [high, setHigh] = useState(saved?.high ?? '')
  const [low, setLow] = useState(saved?.low ?? '')
  const [sunrise, setSunrise] = useState(saved?.sunrise ?? '')
  const [sunset, setSunset] = useState(saved?.sunset ?? '')
  const baseId = useId()

  function commit(next: { summary: string; high: string; low: string; sunrise: string; sunset: string }) {
    const sunriseText = next.sunrise.trim()
    const sunsetText = next.sunset.trim()
    const blank =
      next.summary.trim() === '' &&
      next.high.trim() === '' &&
      next.low.trim() === '' &&
      sunriseText === '' &&
      sunsetText === ''
    if (blank) {
      if (saved) onCommand({ type: 'update-call-sheet', callSheetId: sheet.id, patch: { weather: null } })
      return
    }
    if (
      saved &&
      saved.summary === next.summary &&
      saved.high === next.high &&
      saved.low === next.low &&
      (saved.sunrise ?? '') === sunriseText &&
      (saved.sunset ?? '') === sunsetText
    ) {
      return
    }
    const weatherPatch: Weather = {
      summary: next.summary,
      high: next.high,
      low: next.low,
      fetchedAt: new Date().toISOString(),
      source: 'manual',
    }
    if (sunriseText) weatherPatch.sunrise = sunriseText
    if (sunsetText) weatherPatch.sunset = sunsetText
    onCommand({ type: 'update-call-sheet', callSheetId: sheet.id, patch: { weather: weatherPatch } })
  }

  return (
    <div className="ui-prop-grid">
      <div className="ui-prop-item">
        <label className="ui-prop-label" htmlFor={`${baseId}-summary`}>
          {copy.weatherSummary}
        </label>
        <input
          id={`${baseId}-summary`}
          className="ui-inline-input"
          placeholder="Partly cloudy"
          value={summary}
          onChange={(event) => setSummary(event.target.value)}
          onBlur={(event) => commit({ summary: event.target.value, high, low, sunrise, sunset })}
        />
      </div>
      <div className="ui-prop-item">
        <label className="ui-prop-label" htmlFor={`${baseId}-high`}>
          {copy.weatherHigh}
        </label>
        <input
          id={`${baseId}-high`}
          className="ui-inline-input"
          placeholder="75 F"
          value={high}
          onChange={(event) => setHigh(event.target.value)}
          onBlur={(event) => commit({ summary, high: event.target.value, low, sunrise, sunset })}
        />
      </div>
      <div className="ui-prop-item">
        <label className="ui-prop-label" htmlFor={`${baseId}-low`}>
          {copy.weatherLow}
        </label>
        <input
          id={`${baseId}-low`}
          className="ui-inline-input"
          placeholder="55 F"
          value={low}
          onChange={(event) => setLow(event.target.value)}
          onBlur={(event) => commit({ summary, high, low: event.target.value, sunrise, sunset })}
        />
      </div>
      <div className="ui-prop-item">
        <label className="ui-prop-label" htmlFor={`${baseId}-sunrise`}>
          {copy.sunrise}
        </label>
        <input
          id={`${baseId}-sunrise`}
          className="ui-inline-input"
          placeholder="06:15"
          value={sunrise}
          onChange={(event) => setSunrise(event.target.value)}
          onBlur={(event) => commit({ summary, high, low, sunrise: event.target.value, sunset })}
        />
      </div>
      <div className="ui-prop-item">
        <label className="ui-prop-label" htmlFor={`${baseId}-sunset`}>
          {copy.sunset}
        </label>
        <input
          id={`${baseId}-sunset`}
          className="ui-inline-input"
          placeholder="19:45"
          value={sunset}
          onChange={(event) => setSunset(event.target.value)}
          onBlur={(event) => commit({ summary, high, low, sunrise, sunset: event.target.value })}
        />
      </div>
    </div>
  )
}

function parseTimeHHMM(raw: string): number | null {
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})$/)
  if (!match) return null
  const hours = Number.parseInt(match[1]!, 10)
  const mins = Number.parseInt(match[2]!, 10)
  if (!Number.isFinite(hours) || !Number.isFinite(mins) || hours > 23 || mins > 59) return null
  return hours * 60 + mins
}

function shiftTimeHHMM(raw: string, deltaMinutes: number): string | null {
  const mins = parseTimeHHMM(raw)
  if (mins === null) return null
  const wrapped = ((mins + deltaMinutes) % 1440 + 1440) % 1440
  const hh = String(Math.floor(wrapped / 60)).padStart(2, '0')
  const mm = String(wrapped % 60).padStart(2, '0')
  return `${hh}:${mm}`
}

function inferLinkLabel(rawUrl: string): string {
  const href = httpUrl(rawUrl.trim())
  if (!href) return ''
  try {
    const parsed = new URL(href)
    const parts = parsed.pathname.split('/').filter(Boolean)
    const last = parts[parts.length - 1]
    if (last && last.length >= 2 && last.length <= 40) {
      const cleaned = decodeURIComponent(last).replace(/[-_]+/g, ' ').replace(/\.[a-z0-9]{2,5}$/i, '').trim()
      if (cleaned.length >= 2) {
        return cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
      }
    }
    return parsed.hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function forecastPoint(project: Project, sheet: CallSheet): { lat: number; lon: number } | null {
  for (const id of sheet.locationIds) {
    const location = project.locations.find((item) => item.id === id)
    if (!location || location.lat === undefined || location.lon === undefined) continue
    if (!Number.isFinite(location.lat) || !Number.isFinite(location.lon)) continue
    return { lat: location.lat, lon: location.lon }
  }
  return null
}

function weatherKey(value: Weather | undefined): string {
  if (!value) return ''
  return [value.summary, value.high, value.low, value.sunrise ?? '', value.sunset ?? '', value.fetchedAt, value.source].join(
    '\n',
  )
}

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const markOnline = () => setOnline(true)
    const markOffline = () => setOnline(false)
    window.addEventListener('online', markOnline)
    window.addEventListener('offline', markOffline)
    return () => {
      window.removeEventListener('online', markOnline)
      window.removeEventListener('offline', markOffline)
    }
  }, [])
  return online
}

function hospitalLines(hospital: Hospital | undefined): string[] {
  if (!hospital) return []
  return [hospital.name, hospital.address, hospital.phone].filter((line) => line.trim() !== '')
}

function withTime(call: CallTime, time: string): CallTime {
  const next: CallTime = { contactId: call.contactId, time }
  if (call.privateNote) next.privateNote = call.privateNote
  return next
}

function removeNote(sheet: CallSheet, index: number, onCommand: (command: Command) => void) {
  onCommand({
    type: 'update-call-sheet',
    callSheetId: sheet.id,
    patch: { notes: sheet.notes.filter((_, noteIndex) => noteIndex !== index) },
  })
}

function removeLink(sheet: CallSheet, index: number, onCommand: (command: Command) => void) {
  onCommand({
    type: 'update-call-sheet',
    callSheetId: sheet.id,
    patch: { links: sheet.links.filter((_, linkIndex) => linkIndex !== index) },
  })
}

function httpUrl(value: string): string | null {
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url.href
  } catch {
    return null
  }
}

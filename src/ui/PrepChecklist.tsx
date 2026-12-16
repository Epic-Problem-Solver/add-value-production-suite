import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent } from 'react'
import {
  prepStatuses,
  type Command,
  type Contact,
  type Element,
  type PrepStatus,
  type Project,
} from '../model'
import { effectivePrepStatus, elementSceneNumbers } from '../model/continuity'
import { departmentPullListPdf, savePullListPdf } from '../pdf/prep-checklist'
import { loadScriptFont } from '../pdf/script'
import { listContacts } from '../store/db'
import { InlineInput, InlineTextarea, SegmentedControl, type PillTone } from './controls'
import { copy, fill } from './copy'
import { MediaThumb } from './media'
import { storeImageFile } from './media-store'
import { setExporting as markExporting } from './update'

const prepStatusCopy: Record<PrepStatus, string> = {
  needed: copy.prepStatusNeeded,
  sourced: copy.prepStatusSourced,
  rented: copy.prepStatusRented,
  ready: copy.prepStatusReady,
}

const prepStatusTone: Record<PrepStatus, PillTone> = {
  needed: 'muted',
  sourced: 'neutral',
  rented: 'accent',
  ready: 'success',
}

function nextPrepStatus(current: PrepStatus): PrepStatus {
  const idx = prepStatuses.indexOf(current)
  return prepStatuses[(idx + 1) % prepStatuses.length] ?? 'needed'
}

export function PrepChecklist({
  project,
  onCommand,
}: {
  project: Project
  onCommand: (command: Command) => void
}) {
  const [categoryFilter, setCategoryFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | PrepStatus>('all')
  const [contacts, setContacts] = useState<Contact[]>([])
  const [statusMessage, setStatusMessage] = useState('')
  const [exporting, setExporting] = useState(false)
  const busy = useRef(false)
  const vendorDatalistId = useId()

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

  const categoryById = useMemo(
    () => new Map(project.categories.map((category) => [category.id, category])),
    [project.categories],
  )

  const departmentElements = useMemo(
    () =>
      categoryFilter
        ? project.elements.filter((element) => element.categoryIds.includes(categoryFilter))
        : project.elements,
    [categoryFilter, project.elements],
  )

  const statusCounts = useMemo(() => {
    const counts: Record<PrepStatus, number> = {
      needed: 0,
      sourced: 0,
      rented: 0,
      ready: 0,
    }
    for (const el of departmentElements) {
      counts[effectivePrepStatus(el)] += 1
    }
    return counts
  }, [departmentElements])

  const visibleElements = useMemo(
    () =>
      statusFilter === 'all'
        ? departmentElements
        : departmentElements.filter((element) => effectivePrepStatus(element) === statusFilter),
    [departmentElements, statusFilter],
  )

  const readyCount = statusCounts.ready

  function updateVendor(element: Element, raw: string) {
    const trimmed = raw.trim()
    const currentVendor = element.vendor ?? ''
    if (trimmed === currentVendor) return
    const matchedContact = contacts.find(
      (contact) => contact.name.trim().toLowerCase() === trimmed.toLowerCase(),
    )
    onCommand({
      type: 'update-element',
      elementId: element.id,
      patch: {
        vendor: trimmed.length > 0 ? trimmed : null,
        vendorContactId: matchedContact ? matchedContact.id : null,
      },
    })
  }

  async function onPhotoSelected(element: Element, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const stored = await storeImageFile(file)
    onCommand({
      type: 'batch',
      commands: [
        { type: 'add-media', hash: stored.hash, media: stored.media },
        { type: 'update-element', elementId: element.id, patch: { photo: stored.hash } },
      ],
    })
    setStatusMessage(copy.prepPhotoSaved)
  }

  async function onExportPdf() {
    if (busy.current) return
    busy.current = true
    setExporting(true)
    setStatusMessage('')
    markExporting(true)
    const timer = window.setTimeout(() => setStatusMessage(copy.buildingPdf), 1000)
    try {
      const fontBytes = await loadScriptFont()
      const bytes = await departmentPullListPdf(project, fontBytes, {
        categoryId: categoryFilter || undefined,
        status: statusFilter,
        contacts,
      })
      const saved = await savePullListPdf(bytes, project.title)
      if (saved === 'saved') setStatusMessage(copy.pullListSaved)
    } catch {
      setStatusMessage(copy.pdfFailed)
    } finally {
      window.clearTimeout(timer)
      busy.current = false
      setExporting(false)
      markExporting(false)
      setStatusMessage((current) => (current === copy.buildingPdf ? '' : current))
    }
  }

  return (
    <section className="prep-checklist" aria-label={copy.elementsTabPrep}>
      <div className="prep-toolbar ui-row-between">
        <div className="ui-row-flex" style={{ minWidth: 0 }}>
          <label className="ui-prop-item">
            <span className="ui-prop-label">{copy.prepDepartmentFilter}</span>
            <select
              className="ui-select-pill"
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
            >
              <option value="">{copy.prepAllDepartments}</option>
              {project.categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <label className="ui-prop-item">
            <span className="ui-prop-label">{copy.prepStatusLabel}</span>
            <select
              className="ui-select-pill"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as 'all' | PrepStatus)}
            >
              <option value="all">{copy.prepStatusAll}</option>
              {prepStatuses.map((status) => (
                <option key={status} value={status}>
                  {prepStatusCopy[status]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <button type="button" className="primary" disabled={exporting} onClick={() => void onExportPdf()}>
          {copy.exportPullListPdf}
        </button>
      </div>

      <div className="ui-row-between">
        <p className="prep-summary" data-testid="prep-progress-summary">
          {fill(copy.prepProgressSummary, {
            ready: String(readyCount),
            total: String(departmentElements.length),
          })}
        </p>

        <SegmentedControl
          size="sm"
          ariaLabel="Filter by prep status"
          value={statusFilter}
          options={[
            { value: 'all', label: `All (${departmentElements.length})` },
            { value: 'needed', label: `Needed (${statusCounts.needed})` },
            { value: 'sourced', label: `Sourced (${statusCounts.sourced})` },
            { value: 'rented', label: `Rented (${statusCounts.rented})` },
            { value: 'ready', label: `Ready (${statusCounts.ready})` },
          ]}
          onChange={setStatusFilter}
        />
      </div>

      {statusMessage ? (
        <p className="scene-note" role="status">
          {statusMessage}
        </p>
      ) : null}

      <datalist id={vendorDatalistId}>
        {contacts.map((contact) => (
          <option key={contact.id} value={contact.name} />
        ))}
      </datalist>

      {visibleElements.length === 0 ? (
        <p>{copy.prepEmpty}</p>
      ) : (
        <ul className="prep-list">
          {visibleElements.map((element) => {
            const status = effectivePrepStatus(element)
            const scenes = elementSceneNumbers(project, element.id)
            const nextStatus = nextPrepStatus(status)
            return (
              <li
                key={element.id}
                className="prep-card ui-compact-row"
                style={{ gap: 'var(--space-2)' }}
              >
                <div className="prep-card-header">
                  <div className="ui-row-flex" style={{ minWidth: 0 }}>
                    <label
                      className="ui-avatar-drop"
                      style={{ width: '2.75rem', height: '2.75rem', flexShrink: 0 }}
                      title={`${element.photo ? copy.prepReplacePhoto : copy.prepUploadPhoto}, ${element.name}`}
                    >
                      {element.photo ? (
                        <MediaThumb
                          hash={element.photo}
                          alt={`${copy.prepPhotoLabel} — ${element.name}`}
                          className="element-photo-preview"
                        />
                      ) : (
                        <span className="ui-inline-label-muted" aria-hidden="true">
                          +
                        </span>
                      )}
                      <span className="sr-only">
                        {element.photo ? copy.prepReplacePhoto : copy.prepUploadPhoto}, {element.name}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(event) => void onPhotoSelected(element, event)}
                      />
                    </label>

                    {element.photo ? (
                      <button
                        type="button"
                        className="ui-ghost-cue"
                        aria-label={`${copy.prepRemovePhoto}, ${element.name}`}
                        title={copy.prepRemovePhoto}
                        onClick={() =>
                          onCommand({
                            type: 'update-element',
                            elementId: element.id,
                            patch: { photo: null },
                          })
                        }
                      >
                        ×
                      </button>
                    ) : null}

                    {element.categoryIds.map((categoryId) => {
                      const category = categoryById.get(categoryId)
                      if (!category) return null
                      return (
                        <span
                          key={category.id}
                          className="chip"
                          data-color={category.color}
                          title={category.name}
                        >
                          {category.letter}
                        </span>
                      )
                    })}

                    <span className="prep-card-title">
                      {element.castId !== undefined ? `${element.castId} ${element.name}` : element.name}
                    </span>

                    <span className="prep-card-scenes">
                      {scenes.length > 0 ? `Sc ${scenes.join(', ')}` : copy.noScene}
                    </span>
                  </div>

                  <div className="ui-row-flex" style={{ marginLeft: 'auto' }}>
                    <button
                      type="button"
                      className="ui-pill-btn"
                      data-tone={prepStatusTone[status]}
                      aria-label={`Advance status for ${element.name} to ${prepStatusCopy[nextStatus]}`}
                      title={`Click to advance to ${prepStatusCopy[nextStatus]}`}
                      onClick={() =>
                        onCommand({
                          type: 'update-element',
                          elementId: element.id,
                          patch: { prepStatus: nextStatus },
                        })
                      }
                    >
                      <span className="ui-pill-dot" data-tone={prepStatusTone[status]} aria-hidden="true" />
                      <span>{status === 'ready' ? '✓' : '→'}</span>
                    </button>

                    <select
                      className="ui-select-pill"
                      aria-label={`${copy.prepStatusLabel}, ${element.name}`}
                      value={status}
                      onChange={(event) => {
                        onCommand({
                          type: 'update-element',
                          elementId: element.id,
                          patch: { prepStatus: event.target.value as PrepStatus },
                        })
                      }}
                    >
                      {prepStatuses.map((option) => (
                        <option key={option} value={option}>
                          {prepStatusCopy[option]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="ui-prop-grid">
                  <label className="ui-prop-item">
                    <span className="ui-prop-label">{copy.prepVendorLabel}</span>
                    <InlineInput
                      value={element.vendor ?? ''}
                      list={vendorDatalistId}
                      ariaLabel={`${copy.prepVendorLabel}, ${element.name}`}
                      placeholder={copy.prepVendorPlaceholder}
                      onCommit={(next) => updateVendor(element, next)}
                    />
                  </label>

                  <label className="ui-prop-item">
                    <span className="ui-prop-label">{copy.elementNotes}</span>
                    <InlineTextarea
                      rows={1}
                      value={element.notes}
                      ariaLabel={`${copy.elementNotes}, ${element.name}`}
                      placeholder="Add prep notes…"
                      onCommit={(next) => {
                        if (next === element.notes) return
                        onCommand({
                          type: 'update-element',
                          elementId: element.id,
                          patch: { notes: next },
                        })
                      }}
                    />
                  </label>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

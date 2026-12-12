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

  const visibleElements = useMemo(
    () =>
      statusFilter === 'all'
        ? departmentElements
        : departmentElements.filter((element) => effectivePrepStatus(element) === statusFilter),
    [departmentElements, statusFilter],
  )

  const readyCount = useMemo(
    () => departmentElements.filter((element) => effectivePrepStatus(element) === 'ready').length,
    [departmentElements],
  )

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
      <div className="prep-toolbar">
        <label>
          {copy.prepDepartmentFilter}
          <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
            <option value="">{copy.prepAllDepartments}</option>
            {project.categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {copy.prepStatusLabel}
          <select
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
        <button type="button" className="primary" disabled={exporting} onClick={() => void onExportPdf()}>
          {copy.exportPullListPdf}
        </button>
      </div>

      <p className="prep-summary" data-testid="prep-progress-summary">
        {fill(copy.prepProgressSummary, {
          ready: String(readyCount),
          total: String(departmentElements.length),
        })}
      </p>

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
            const uploadId = `prep-photo-${element.id}`
            return (
              <li key={element.id} className="prep-card">
                <div className="prep-card-header">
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
                  <span className="prep-status-badge" data-status={status}>
                    {prepStatusCopy[status]}
                  </span>
                  <span className="prep-card-scenes">
                    {scenes.length > 0 ? `Sc ${scenes.join(', ')}` : copy.noScene}
                  </span>
                </div>

                <div className="prep-card-fields">
                  <label>
                    {copy.prepStatusLabel}
                    <select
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
                  </label>

                  <label>
                    {copy.prepVendorLabel}
                    <input
                      type="text"
                      list={vendorDatalistId}
                      aria-label={`${copy.prepVendorLabel}, ${element.name}`}
                      placeholder={copy.prepVendorPlaceholder}
                      key={`${element.id}:vendor:${element.vendor ?? ''}`}
                      defaultValue={element.vendor ?? ''}
                      onBlur={(event) => updateVendor(element, event.target.value)}
                    />
                  </label>

                  <label>
                    {copy.elementNotes}
                    <textarea
                      rows={2}
                      aria-label={`${copy.elementNotes}, ${element.name}`}
                      key={`${element.id}:notes:${element.notes}`}
                      defaultValue={element.notes}
                      onBlur={(event) => {
                        if (event.target.value === element.notes) return
                        onCommand({
                          type: 'update-element',
                          elementId: element.id,
                          patch: { notes: event.target.value },
                        })
                      }}
                    />
                  </label>
                </div>

                <div className="prep-card-photo">
                  <MediaThumb
                    hash={element.photo}
                    alt={`${copy.prepPhotoLabel} — ${element.name}`}
                    className="element-photo-preview"
                  />
                  <input
                    id={uploadId}
                    type="file"
                    accept="image/*"
                    className="file-input"
                    tabIndex={-1}
                    aria-hidden="true"
                    onChange={(event) => void onPhotoSelected(element, event)}
                  />
                  <button
                    type="button"
                    aria-label={`${element.photo ? copy.prepReplacePhoto : copy.prepUploadPhoto}, ${element.name}`}
                    onClick={() => document.getElementById(uploadId)?.click()}
                  >
                    {element.photo ? copy.prepReplacePhoto : copy.prepUploadPhoto}
                  </button>
                  {element.photo ? (
                    <button
                      type="button"
                      aria-label={`${copy.prepRemovePhoto}, ${element.name}`}
                      onClick={() =>
                        onCommand({
                          type: 'update-element',
                          elementId: element.id,
                          patch: { photo: null },
                        })
                      }
                    >
                      {copy.prepRemovePhoto}
                    </button>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

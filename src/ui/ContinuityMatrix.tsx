import { useId, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { newId, type Command, type ContinuityEntry, type Element, type Project } from '../model'
import {
  castElementsForContinuity,
  findContinuityEntry,
  formatStoryDayLabel,
  storyDaysForContinuity,
} from '../model/continuity'
import { continuitySheetPdf, saveContinuitySheetPdf } from '../pdf/prep-checklist'
import { loadScriptFont } from '../pdf/script'
import { copy, fill } from './copy'
import { MediaThumb } from './media'
import { storeImageFile } from './media-store'
import { setExporting as markExporting } from './update'

interface SelectedCell {
  elementId: string
  storyDay: string
}

export function ContinuityMatrix({
  project,
  onCommand,
}: {
  project: Project
  onCommand: (command: Command) => void
}) {
  const addDayId = useId()
  const [customDays, setCustomDays] = useState<string[]>([])
  const [dayDraft, setDayDraft] = useState('')
  const [selectedCell, setSelectedCell] = useState<SelectedCell | null>(null)
  const [statusMessage, setStatusMessage] = useState('')
  const [exporting, setExporting] = useState(false)
  const busy = useRef(false)

  const cast = useMemo(() => castElementsForContinuity(project), [project])
  const dayColumns = useMemo(
    () => storyDaysForContinuity(project, customDays),
    [customDays, project],
  )

  const selectedElement = selectedCell
    ? cast.find((item) => item.id === selectedCell.elementId) ?? null
    : null
  const selectedColumn = selectedCell
    ? dayColumns.find(
        (col) => col.storyDay.toLowerCase() === selectedCell.storyDay.toLowerCase(),
      ) ?? null
    : null
  const selectedEntry =
    selectedElement && selectedColumn
      ? findContinuityEntry(project, selectedElement.id, selectedColumn.storyDay)
      : undefined

  function addCustomStoryDay() {
    const trimmed = dayDraft.trim()
    if (!trimmed) return
    const exists = dayColumns.some(
      (col) => col.storyDay.toLowerCase() === trimmed.toLowerCase(),
    )
    if (!exists) {
      setCustomDays((current) => [...current, trimmed])
    }
    setDayDraft('')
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
      const bytes = await continuitySheetPdf(project, fontBytes)
      const saved = await saveContinuitySheetPdf(bytes, project.title)
      if (saved === 'saved') setStatusMessage(copy.continuityPdfSaved)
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
    <section className="continuity-section" aria-label={copy.continuityHeading}>
      <div className="continuity-toolbar">
        <form
          className="ui-quick-add"
          onSubmit={(event) => {
            event.preventDefault()
            addCustomStoryDay()
          }}
        >
          <label htmlFor={addDayId} className="sr-only">
            {copy.continuityAddStoryDayLabel}
          </label>
          <input
            id={addDayId}
            type="text"
            className="ui-inline-input"
            placeholder={copy.continuityAddStoryDayPlaceholder}
            value={dayDraft}
            onChange={(event) => setDayDraft(event.target.value)}
          />
          <button type="submit" disabled={dayDraft.trim().length === 0}>
            {copy.continuityAddStoryDayAction}
          </button>
        </form>
        <button type="button" className="primary" disabled={exporting} onClick={() => void onExportPdf()}>
          {copy.exportContinuityPdf}
        </button>
      </div>

      {statusMessage ? (
        <p className="scene-note" role="status">
          {statusMessage}
        </p>
      ) : null}

      {cast.length === 0 ? (
        <p>{copy.continuityNoCast}</p>
      ) : dayColumns.length === 0 ? (
        <p>{copy.continuityNoStoryDays}</p>
      ) : (
        <div className="continuity-matrix-wrap">
          <table className="continuity-table">
            <thead>
              <tr>
                <th scope="col">{copy.cast}</th>
                {dayColumns.map((column) => (
                  <th key={column.storyDay} scope="col">
                    {column.headerText}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {cast.map((actor) => (
                <tr key={actor.id}>
                  <th scope="row" className="continuity-cast-cell">
                    {actor.castId !== undefined ? `${actor.castId} ${actor.name}` : actor.name}
                  </th>
                  {dayColumns.map((column) => {
                    const entry = findContinuityEntry(project, actor.id, column.storyDay)
                    const isSelected =
                      selectedCell?.elementId === actor.id &&
                      selectedCell.storyDay.toLowerCase() === column.storyDay.toLowerCase()
                    const cellLabel = `${actor.name}, ${column.label}`
                    return (
                      <td key={column.storyDay}>
                        <button
                          type="button"
                          className="continuity-cell-btn"
                          aria-pressed={isSelected}
                          onClick={() =>
                            setSelectedCell(
                              isSelected
                                ? null
                                : { elementId: actor.id, storyDay: column.storyDay },
                            )
                          }
                        >
                          <span className="sr-only">{cellLabel}: </span>
                          {entry ? (
                            <>
                              <span className="continuity-cell-look">
                                {entry.lookLabel.trim() || copy.continuityEditLook}
                              </span>
                              {entry.wardrobe.trim() ? (
                                <span className="continuity-cell-meta">{entry.wardrobe.trim()}</span>
                              ) : null}
                              {entry.hairMakeup.trim() ? (
                                <span className="continuity-cell-meta">{entry.hairMakeup.trim()}</span>
                              ) : null}
                              {entry.photos.length > 0 ? (
                                <span className="continuity-cell-meta">
                                  {entry.photos.length}{' '}
                                  {entry.photos.length === 1 ? 'photo' : 'photos'}
                                </span>
                              ) : null}
                            </>
                          ) : (
                            <span className="continuity-cell-meta">{copy.continuityAddLook}</span>
                          )}
                        </button>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedElement && selectedColumn ? (
        <ContinuityCellEditor
          key={`${selectedElement.id}:${selectedColumn.storyDay}`}
          element={selectedElement}
          storyDay={selectedColumn.storyDay}
          entry={selectedEntry}
          onCommand={onCommand}
          onStatus={setStatusMessage}
          onClose={() => setSelectedCell(null)}
        />
      ) : null}
    </section>
  )
}

function ContinuityCellEditor({
  element,
  storyDay,
  entry,
  onCommand,
  onStatus,
  onClose,
}: {
  element: Element
  storyDay: string
  entry: ContinuityEntry | undefined
  onCommand: (command: Command) => void
  onStatus: (message: string) => void
  onClose: () => void
}) {
  const lookId = useId()
  const wardrobeId = useId()
  const hmuId = useId()
  const notesId = useId()
  const [lookLabel, setLookLabel] = useState(entry?.lookLabel ?? '')
  const [wardrobe, setWardrobe] = useState(entry?.wardrobe ?? '')
  const [hairMakeup, setHairMakeup] = useState(entry?.hairMakeup ?? '')
  const [notes, setNotes] = useState(entry?.notes ?? '')
  const [photos, setPhotos] = useState<string[]>(entry?.photos ?? [])
  const [syncedEntry, setSyncedEntry] = useState(entry)
  if (entry !== syncedEntry) {
    setSyncedEntry(entry)
    setLookLabel(entry?.lookLabel ?? '')
    setWardrobe(entry?.wardrobe ?? '')
    setHairMakeup(entry?.hairMakeup ?? '')
    setNotes(entry?.notes ?? '')
    setPhotos(entry?.photos ?? [])
  }
  const dayLabel = formatStoryDayLabel(storyDay)

  function isDirty(next: {
    lookLabel: string
    wardrobe: string
    hairMakeup: string
    notes: string
    photos: string[]
  }): boolean {
    if (!entry) {
      return (
        next.lookLabel.trim().length > 0 ||
        next.wardrobe.trim().length > 0 ||
        next.hairMakeup.trim().length > 0 ||
        next.notes.trim().length > 0 ||
        next.photos.length > 0
      )
    }
    return (
      next.lookLabel !== entry.lookLabel ||
      next.wardrobe !== entry.wardrobe ||
      next.hairMakeup !== entry.hairMakeup ||
      next.notes !== entry.notes ||
      next.photos.length !== entry.photos.length ||
      next.photos.some((hash, index) => hash !== entry.photos[index])
    )
  }

  function persist(
    next: { lookLabel: string; wardrobe: string; hairMakeup: string; notes: string; photos: string[] },
    announce: boolean,
  ) {
    if (!announce && !isDirty(next)) return
    if (entry) {
      if (isDirty(next)) {
        onCommand({
          type: 'update-continuity',
          entryId: entry.id,
          patch: {
            lookLabel: next.lookLabel,
            wardrobe: next.wardrobe,
            hairMakeup: next.hairMakeup,
            notes: next.notes,
            photos: next.photos,
          },
        })
      }
    } else if (announce || isDirty(next)) {
      onCommand({
        type: 'add-continuity',
        entry: {
          id: newId(),
          elementId: element.id,
          storyDay,
          lookLabel: next.lookLabel,
          wardrobe: next.wardrobe,
          hairMakeup: next.hairMakeup,
          notes: next.notes,
          photos: next.photos,
        },
      })
    }
    if (announce) {
      onStatus(fill(copy.continuitySaved, { name: element.name, day: dayLabel }))
    }
  }

  function autoSave(overrides?: Partial<{ lookLabel: string; wardrobe: string; hairMakeup: string; notes: string }>) {
    persist(
      {
        lookLabel: overrides?.lookLabel ?? lookLabel,
        wardrobe: overrides?.wardrobe ?? wardrobe,
        hairMakeup: overrides?.hairMakeup ?? hairMakeup,
        notes: overrides?.notes ?? notes,
        photos,
      },
      false,
    )
  }

  function save(nextPhotos: string[] = photos) {
    persist({ lookLabel, wardrobe, hairMakeup, notes, photos: nextPhotos }, true)
  }

  async function onUploadPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const stored = await storeImageFile(file)
    const nextPhotos = photos.includes(stored.hash) ? photos : [...photos, stored.hash]
    setPhotos(nextPhotos)
    if (entry) {
      onCommand({
        type: 'batch',
        commands: [
          { type: 'add-media', hash: stored.hash, media: stored.media },
          {
            type: 'update-continuity',
            entryId: entry.id,
            patch: { lookLabel, wardrobe, hairMakeup, notes, photos: nextPhotos },
          },
        ],
      })
    } else {
      onCommand({
        type: 'batch',
        commands: [
          { type: 'add-media', hash: stored.hash, media: stored.media },
          {
            type: 'add-continuity',
            entry: {
              id: newId(),
              elementId: element.id,
              storyDay,
              lookLabel,
              wardrobe,
              hairMakeup,
              notes,
              photos: nextPhotos,
            },
          },
        ],
      })
    }
    onStatus(copy.prepPhotoSaved)
  }

  function removePhoto(hash: string) {
    const nextPhotos = photos.filter((item) => item !== hash)
    setPhotos(nextPhotos)
    if (entry) {
      onCommand({
        type: 'update-continuity',
        entryId: entry.id,
        patch: { photos: nextPhotos },
      })
    }
  }

  function removeEntry() {
    if (!entry) return
    onCommand({ type: 'remove-continuity', entryId: entry.id })
    onStatus(fill(copy.continuityRemoved, { name: element.name, day: dayLabel }))
    onClose()
  }

  return (
    <section
      className="continuity-editor ui-card"
      aria-label={fill(copy.continuityEditorHeading, { name: element.name, day: dayLabel })}
    >
      <h3>{fill(copy.continuityEditorHeading, { name: element.name, day: dayLabel })}</h3>
      <div className="ui-prop-item">
        <label className="ui-prop-label" htmlFor={lookId}>
          {copy.continuityLookLabel}
        </label>
        <input
          id={lookId}
          type="text"
          className="ui-inline-input ui-inline-title"
          placeholder={copy.continuityLookPlaceholder}
          value={lookLabel}
          onChange={(event) => setLookLabel(event.target.value)}
          onBlur={() => autoSave()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              autoSave()
              event.currentTarget.blur()
            }
          }}
        />
      </div>
      <div className="ui-prop-grid">
        <div className="ui-prop-item">
          <label className="ui-prop-label" htmlFor={wardrobeId}>
            {copy.continuityWardrobe}
          </label>
          <textarea
            id={wardrobeId}
            className="ui-inline-textarea"
            rows={2}
            placeholder={copy.continuityWardrobe}
            value={wardrobe}
            onChange={(event) => setWardrobe(event.target.value)}
            onBlur={() => autoSave()}
          />
        </div>
        <div className="ui-prop-item">
          <label className="ui-prop-label" htmlFor={hmuId}>
            {copy.continuityHairMakeup}
          </label>
          <textarea
            id={hmuId}
            className="ui-inline-textarea"
            rows={2}
            placeholder={copy.continuityHairMakeup}
            value={hairMakeup}
            onChange={(event) => setHairMakeup(event.target.value)}
            onBlur={() => autoSave()}
          />
        </div>
      </div>
      <div className="ui-prop-item">
        <label className="ui-prop-label" htmlFor={notesId}>
          {copy.continuityNotes}
        </label>
        <textarea
          id={notesId}
          className="ui-inline-textarea"
          rows={2}
          placeholder={copy.continuityNotes}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          onBlur={() => autoSave()}
        />
      </div>
      <div className="element-photo-box">
        <span className="ui-prop-label">{copy.continuityPhotos}</span>
        {photos.length > 0 ? (
          <div className="continuity-photo-strip">
            {photos.map((hash, index) => (
              <div key={hash} className="continuity-photo-card">
                <MediaThumb
                  hash={hash}
                  alt={`${element.name} ${dayLabel} photo ${index + 1}`}
                  className="element-photo-preview"
                />
                <button
                  type="button"
                  aria-label={`${copy.prepRemovePhoto} ${index + 1}`}
                  onClick={() => removePhoto(hash)}
                >
                  {copy.prepRemovePhoto}
                </button>
              </div>
            ))}
          </div>
        ) : null}
        <label className="ui-drop-tile">
          <input
            type="file"
            accept="image/*"
            onChange={(event) => void onUploadPhoto(event)}
          />
          <span>{copy.continuityUploadPhoto}</span>
        </label>
      </div>
      <div className="continuity-editor-actions">
        <button type="button" className="primary" onClick={() => save()}>
          {copy.continuitySaveLook}
        </button>
        {entry ? (
          <button type="button" onClick={removeEntry}>
            {copy.continuityRemoveLook}
          </button>
        ) : null}
        <button type="button" onClick={onClose}>
          {copy.close}
        </button>
      </div>
    </section>
  )
}

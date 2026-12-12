import { useMemo, useRef, useState, type ChangeEvent } from 'react'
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
          onSubmit={(event) => {
            event.preventDefault()
            addCustomStoryDay()
          }}
        >
          <label>
            {copy.continuityAddStoryDayLabel}
            <input
              type="text"
              placeholder={copy.continuityAddStoryDayPlaceholder}
              value={dayDraft}
              onChange={(event) => setDayDraft(event.target.value)}
            />
          </label>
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
          key={`${selectedElement.id}:${selectedColumn.storyDay}:${selectedEntry?.id ?? 'new'}:${selectedEntry?.photos.length ?? 0}`}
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
  const [lookLabel, setLookLabel] = useState(entry?.lookLabel ?? '')
  const [wardrobe, setWardrobe] = useState(entry?.wardrobe ?? '')
  const [hairMakeup, setHairMakeup] = useState(entry?.hairMakeup ?? '')
  const [notes, setNotes] = useState(entry?.notes ?? '')
  const [photos, setPhotos] = useState<string[]>(entry?.photos ?? [])
  const photoInputRef = useRef<HTMLInputElement>(null)
  const dayLabel = formatStoryDayLabel(storyDay)

  function save(nextPhotos: string[] = photos) {
    if (entry) {
      onCommand({
        type: 'update-continuity',
        entryId: entry.id,
        patch: {
          lookLabel,
          wardrobe,
          hairMakeup,
          notes,
          photos: nextPhotos,
        },
      })
    } else {
      onCommand({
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
      })
    }
    onStatus(fill(copy.continuitySaved, { name: element.name, day: dayLabel }))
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
      className="continuity-editor"
      aria-label={fill(copy.continuityEditorHeading, { name: element.name, day: dayLabel })}
    >
      <h3>{fill(copy.continuityEditorHeading, { name: element.name, day: dayLabel })}</h3>
      <label>
        {copy.continuityLookLabel}
        <input
          type="text"
          placeholder={copy.continuityLookPlaceholder}
          value={lookLabel}
          onChange={(event) => setLookLabel(event.target.value)}
        />
      </label>
      <label>
        {copy.continuityWardrobe}
        <textarea
          rows={2}
          value={wardrobe}
          onChange={(event) => setWardrobe(event.target.value)}
        />
      </label>
      <label>
        {copy.continuityHairMakeup}
        <textarea
          rows={2}
          value={hairMakeup}
          onChange={(event) => setHairMakeup(event.target.value)}
        />
      </label>
      <label>
        {copy.continuityNotes}
        <textarea
          rows={2}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
      </label>
      <div className="element-photo-box">
        <span>{copy.continuityPhotos}</span>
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
        <div>
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            className="file-input"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => void onUploadPhoto(event)}
          />
          <button type="button" onClick={() => photoInputRef.current?.click()}>
            {copy.continuityUploadPhoto}
          </button>
        </div>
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

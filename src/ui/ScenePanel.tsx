import { useId, useMemo, useState } from 'react'
import { newId, type Command, type Project, type Scene } from '../model'
import { InlineInput, InlineTextarea } from './controls'
import { copy } from './copy'

const minutePresets = [15, 30, 45, 60, 90] as const

export function ScenePanel({
  project,
  scene,
  onCommand,
}: {
  project: Project
  scene: Scene
  onCommand: (command: Command) => void
}) {
  const [locationName, setLocationName] = useState('')
  const [addingLocation, setAddingLocation] = useState(false)
  const setId = useId()
  const storyDayId = useId()
  const locationSelectId = useId()
  const newLocationId = useId()
  const notesId = useId()
  const synopsisId = useId()
  const prepId = useId()
  const shootId = useId()
  const showAddLocation = addingLocation || project.locations.length === 0

  const existingStoryDays = useMemo(() => {
    const seen = new Set<string>()
    const days: string[] = []
    for (const item of project.scenes) {
      const value = item.storyDay?.trim()
      if (!value) continue
      const key = value.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      days.push(value)
    }
    return days
  }, [project.scenes])

  function patch(next: Command) {
    onCommand(next)
  }

  function commitText(current: string, value: string, field: 'set' | 'synopsis' | 'notes') {
    if (value === current) return
    patch({ type: 'update-scene', sceneId: scene.id, patch: { [field]: value } })
  }

  function commitStoryDay(value: string) {
    const next = value.trim()
    const current = scene.storyDay ?? ''
    if (next === current) return
    patch({
      type: 'update-scene',
      sceneId: scene.id,
      patch: { storyDay: next.length === 0 ? null : next },
    })
  }

  function commitMinutes(raw: string, current: number | undefined, field: 'estPrepMin' | 'estShootMin') {
    const trimmed = raw.trim()
    if (trimmed.length === 0) {
      if (current === undefined) return
      patch({ type: 'update-scene', sceneId: scene.id, patch: { [field]: null } })
      return
    }
    if (!/^\d+$/.test(trimmed)) return
    const minutes = Number(trimmed)
    if (minutes === current) return
    patch({ type: 'update-scene', sceneId: scene.id, patch: { [field]: minutes } })
  }

  function setPresetMinutes(minutes: number, current: number | undefined, field: 'estPrepMin' | 'estShootMin') {
    if (current === minutes) return
    patch({ type: 'update-scene', sceneId: scene.id, patch: { [field]: minutes } })
  }

  function addLocation() {
    const name = locationName.trim()
    if (!name) return
    const id = newId()
    patch({
      type: 'batch',
      commands: [
        {
          type: 'add-location',
          location: { id, name, address: '', parking: '', scoutingNotes: '' },
        },
        { type: 'update-scene', sceneId: scene.id, patch: { locationId: id } },
      ],
    })
    setLocationName('')
    setAddingLocation(false)
  }

  const timeParts: string[] = []
  if (scene.estPrepMin !== undefined) timeParts.push(`Prep ${scene.estPrepMin}m`)
  if (scene.estShootMin !== undefined) timeParts.push(`Shoot ${scene.estShootMin}m`)
  const timeSummary = timeParts.join(' · ')

  return (
    <section className="scene-panel ui-card">
      <h2>{scene.heading}</h2>
      <div className="ui-prop-grid">
        <div className="ui-prop-item">
          <label className="ui-prop-label" htmlFor={setId}>
            {copy.setName}
          </label>
          <InlineInput
            id={setId}
            key={`${scene.id}:set`}
            value={scene.set}
            placeholder={copy.setName}
            onCommit={(next) => commitText(scene.set, next, 'set')}
          />
        </div>
        <div className="ui-prop-item">
          <label className="ui-prop-label" htmlFor={storyDayId}>
            {copy.storyDay}
          </label>
          <InlineInput
            id={storyDayId}
            key={`${scene.id}:day`}
            value={scene.storyDay ?? ''}
            placeholder={copy.storyDay}
            onCommit={commitStoryDay}
          />
          {existingStoryDays.length > 0 ? (
            <div className="ui-chip-bar" aria-label={copy.storyDay}>
              {existingStoryDays.slice(0, 6).map((day) => {
                const active = (scene.storyDay ?? '').trim().toLowerCase() === day.toLowerCase()
                return (
                  <button
                    key={day}
                    type="button"
                    className="ui-chip-btn"
                    aria-pressed={active}
                    onClick={() => commitStoryDay(day)}
                  >
                    {day}
                  </button>
                )
              })}
            </div>
          ) : null}
        </div>
      </div>
      {project.locations.length === 0 ? <p className="help">{copy.locationsEmpty}</p> : null}
      <div className="scene-location-row ui-row-flex">
        <div className="ui-prop-item">
          <label className="ui-prop-label" htmlFor={locationSelectId}>
            {copy.shootLocation}
          </label>
          <select
            id={locationSelectId}
            className="ui-select-pill"
            value={scene.locationId ?? ''}
            onChange={(event) => {
              const locationId = event.target.value
              patch({
                type: 'update-scene',
                sceneId: scene.id,
                patch: { locationId: locationId.length === 0 ? null : locationId },
              })
            }}
          >
            <option value="">{copy.noShootLocation}</option>
            {project.locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </select>
        </div>
        {project.locations.length > 0 ? (
          <button
            type="button"
            className="ui-ghost-cue"
            aria-expanded={addingLocation}
            onClick={() => setAddingLocation((open) => !open)}
          >
            {copy.breakdownNewLocationToggle}
          </button>
        ) : null}
      </div>
      {showAddLocation ? (
        <form
          className="scene-add-location-form ui-quick-add"
          onSubmit={(event) => {
            event.preventDefault()
            addLocation()
          }}
        >
          <label htmlFor={newLocationId} className="sr-only">
            {copy.locationName}
          </label>
          <input
            id={newLocationId}
            className="ui-inline-input"
            placeholder={copy.locationName}
            value={locationName}
            onChange={(event) => setLocationName(event.target.value)}
          />
          <button type="submit" disabled={locationName.trim().length === 0}>
            {copy.addLocation}
          </button>
        </form>
      ) : null}
      <div className="ui-prop-item">
        <label className="ui-prop-label" htmlFor={notesId}>
          {copy.sceneNotes}
        </label>
        <InlineTextarea
          id={notesId}
          key={`${scene.id}:notes`}
          value={scene.notes}
          placeholder={copy.sceneNotes}
          onCommit={(next) => commitText(scene.notes, next, 'notes')}
        />
      </div>
      <details className="ui-submenu-disclosure">
        <summary>
          <span>{copy.breakdownMoreSceneDetails}</span>
          {timeSummary ? <span className="pill">{timeSummary}</span> : null}
        </summary>
        <div className="ui-submenu-body">
          <div className="ui-prop-item">
            <label className="ui-prop-label" htmlFor={synopsisId}>
              {copy.synopsis}
            </label>
            <InlineTextarea
              id={synopsisId}
              key={`${scene.id}:synopsis`}
              value={scene.synopsis}
              placeholder={copy.synopsis}
              onCommit={(next) => commitText(scene.synopsis, next, 'synopsis')}
            />
          </div>
          <div className="ui-prop-grid">
            <div className="ui-prop-item">
              <label className="ui-prop-label" htmlFor={prepId}>
                {copy.prepMinutes}
              </label>
              <InlineInput
                id={prepId}
                inputMode="numeric"
                key={`${scene.id}:prep:${scene.estPrepMin ?? ''}`}
                value={scene.estPrepMin === undefined ? '' : String(scene.estPrepMin)}
                placeholder="0"
                onCommit={(next) => commitMinutes(next, scene.estPrepMin, 'estPrepMin')}
              />
              <div className="ui-chip-bar">
                {minutePresets.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    className="ui-chip-btn"
                    aria-label={`${copy.prepMinutes} ${mins}m`}
                    aria-pressed={scene.estPrepMin === mins}
                    onClick={() => setPresetMinutes(mins, scene.estPrepMin, 'estPrepMin')}
                  >
                    {mins}m
                  </button>
                ))}
              </div>
            </div>
            <div className="ui-prop-item">
              <label className="ui-prop-label" htmlFor={shootId}>
                {copy.shootMinutes}
              </label>
              <InlineInput
                id={shootId}
                inputMode="numeric"
                key={`${scene.id}:shoot:${scene.estShootMin ?? ''}`}
                value={scene.estShootMin === undefined ? '' : String(scene.estShootMin)}
                placeholder="0"
                onCommit={(next) => commitMinutes(next, scene.estShootMin, 'estShootMin')}
              />
              <div className="ui-chip-bar">
                {minutePresets.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    className="ui-chip-btn"
                    aria-label={`${copy.shootMinutes} ${mins}m`}
                    aria-pressed={scene.estShootMin === mins}
                    onClick={() => setPresetMinutes(mins, scene.estShootMin, 'estShootMin')}
                  >
                    {mins}m
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </details>
    </section>
  )
}

import { useState } from 'react'
import { newId, type Command, type Project, type Scene } from '../model'
import { copy } from './copy'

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

  function commitMinutes(raw: string, current: number | undefined, field: 'estPrepMin' | 'estShootMin', input: HTMLInputElement) {
    const trimmed = raw.trim()
    if (trimmed.length === 0) {
      if (current === undefined) return
      patch({ type: 'update-scene', sceneId: scene.id, patch: { [field]: null } })
      return
    }
    if (!/^\d+$/.test(trimmed)) {
      input.value = current === undefined ? '' : String(current)
      return
    }
    const minutes = Number(trimmed)
    if (minutes === current) return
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
  }

  return (
    <section className="scene-panel">
      <h2>{scene.heading}</h2>
      <label>
        {copy.setName}
        <input
          key={`${scene.id}:set:${scene.set}`}
          defaultValue={scene.set}
          onBlur={(event) => commitText(scene.set, event.target.value, 'set')}
        />
      </label>
      {project.locations.length === 0 ? <p>{copy.locationsEmpty}</p> : null}
      <label>
        {copy.shootLocation}
        <select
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
      </label>
      <form
        className="element-form"
        onSubmit={(event) => {
          event.preventDefault()
          addLocation()
        }}
      >
        <label>
          {copy.locationName}
          <input value={locationName} onChange={(event) => setLocationName(event.target.value)} />
        </label>
        <button type="submit" disabled={locationName.trim().length === 0}>
          {copy.addLocation}
        </button>
      </form>
      <label>
        {copy.storyDay}
        <input
          key={`${scene.id}:day:${scene.storyDay ?? ''}`}
          defaultValue={scene.storyDay ?? ''}
          onBlur={(event) => commitStoryDay(event.target.value)}
        />
      </label>
      <label>
        {copy.synopsis}
        <textarea
          key={`${scene.id}:synopsis:${scene.synopsis}`}
          defaultValue={scene.synopsis}
          onBlur={(event) => commitText(scene.synopsis, event.target.value, 'synopsis')}
        />
      </label>
      <label>
        {copy.sceneNotes}
        <textarea
          key={`${scene.id}:notes:${scene.notes}`}
          defaultValue={scene.notes}
          onBlur={(event) => commitText(scene.notes, event.target.value, 'notes')}
        />
      </label>
      <label>
        {copy.prepMinutes}
        <input
          inputMode="numeric"
          key={`${scene.id}:prep:${scene.estPrepMin ?? ''}`}
          defaultValue={scene.estPrepMin ?? ''}
          onBlur={(event) => commitMinutes(event.target.value, scene.estPrepMin, 'estPrepMin', event.target)}
        />
      </label>
      <label>
        {copy.shootMinutes}
        <input
          inputMode="numeric"
          key={`${scene.id}:shoot:${scene.estShootMin ?? ''}`}
          defaultValue={scene.estShootMin ?? ''}
          onBlur={(event) => commitMinutes(event.target.value, scene.estShootMin, 'estShootMin', event.target)}
        />
      </label>
    </section>
  )
}

import { useMemo } from 'react'
import { estimate, estimateSentence, shootSummary } from '../estimate/estimate'
import { newId, type AtomicCommand, type Command, type Element, type Project, type Scene } from '../model'
import { copy, fill } from './copy'

export function Estimator({
  project,
  scene,
  onCommand,
}: {
  project: Project
  scene: Scene
  onCommand: (command: Command) => void
}) {
  const sentence = useMemo(() => estimateSentence(shootSummary(project)), [project])
  const pages = project.settings.eighthsPerDay / 8
  const suggested = useMemo(() => {
    const onScene = new Set<string>(scene.elementIds)
    for (const highlight of scene.highlights) onScene.add(highlight.elementId)
    return project.elements.filter((element) => element.status === 'suggested' && onScene.has(element.id))
  }, [project.elements, scene.elementIds, scene.highlights])

  function readScript() {
    const suggestions = estimate(project)
    if (suggestions.length === 0) return
    const existingByKey = new Map<string, string>()
    for (const element of project.elements) {
      const nameKey = element.name.toLowerCase()
      for (const categoryId of element.categoryIds) {
        const key = `${categoryId}\0${nameKey}`
        if (!existingByKey.has(key)) existingByKey.set(key, element.id)
      }
    }
    const commands: AtomicCommand[] = []
    for (const suggestion of suggestions) {
      const key = `${suggestion.categoryId}\0${suggestion.name.toLowerCase()}`
      let elementId = existingByKey.get(key)
      if (!elementId) {
        elementId = newId()
        const created: Element = {
          id: elementId,
          name: suggestion.name,
          categoryIds: [suggestion.categoryId],
          notes: '',
          source: 'estimator',
          status: 'suggested',
        }
        commands.push({ type: 'add-element', element: created })
        existingByKey.set(key, elementId)
      }
      commands.push({
        type: 'tag',
        sceneId: suggestion.sceneId,
        elementId,
        quote: suggestion.quote,
        occurrence: suggestion.occurrence,
      })
    }
    if (commands.length > 0) {
      onCommand(commands.length === 1 ? commands[0]! : { type: 'batch', commands })
    }
  }

  function acceptAll() {
    const commands: AtomicCommand[] = suggested
      .filter((element) => element.status !== 'accepted')
      .map((element) => ({ type: 'update-element', elementId: element.id, patch: { status: 'accepted' } }))
    if (commands.length > 0) {
      onCommand(commands.length === 1 ? commands[0]! : { type: 'batch', commands })
    }
  }

  function accept(element: Element) {
    if (element.status === 'accepted') return
    onCommand({ type: 'update-element', elementId: element.id, patch: { status: 'accepted' } })
  }

  function reject(element: Element) {
    const elsewhere = project.scenes.some(
      (item) =>
        item.id !== scene.id &&
        (item.elementIds.includes(element.id) ||
          item.highlights.some((highlight) => highlight.elementId === element.id)),
    )
    if (!elsewhere) {
      onCommand({ type: 'remove-element', elementId: element.id })
      return
    }
    onCommand({
      type: 'update-scene',
      sceneId: scene.id,
      patch: {
        elementIds: scene.elementIds.filter((id) => id !== element.id),
        highlights: scene.highlights.filter((highlight) => highlight.elementId !== element.id),
      },
    })
  }

  return (
    <section className="estimate ui-card" aria-label={copy.estimateWord}>
      <div className="estimate-bar">
        <p className="estimate-summary">{sentence}</p>
        <div className="estimate-controls">
          <label className="estimate-pace">
            <span>{copy.pagesPerDay}</span>
            <input
              type="number"
              min={1}
              step={1}
              key={project.settings.eighthsPerDay}
              defaultValue={String(pages)}
              onBlur={(event) => {
                const next = Number(event.target.value)
                if (!Number.isFinite(next) || next < 1) {
                  event.target.value = String(pages)
                  return
                }
                const eighths = Math.max(8, Math.round(next * 8))
                if (eighths === project.settings.eighthsPerDay) return
                onCommand({ type: 'set-settings', settings: { eighthsPerDay: eighths } })
              }}
            />
          </label>
          <button type="button" className="primary" onClick={readScript}>
            {copy.readScript}
          </button>
        </div>
      </div>
      {suggested.length > 0 ? (
        <div className="suggestions">
          <div className="suggestions-head">
            <p>{fill(copy.suggestionsHeader, { count: String(suggested.length) })}</p>
            <button type="button" className="primary" onClick={acceptAll}>
              {copy.acceptAllInScene}
            </button>
          </div>
          <ul className="suggestion-pill-list">
            {suggested.map((element) => (
              <li key={element.id} className="suggestion-actions">
                <span className="suggestion-name">{element.name}</span>
                <button type="button" aria-label={`${copy.accept} ${element.name}`} onClick={() => accept(element)}>
                  {copy.accept}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  aria-label={`${copy.reject} ${element.name}`}
                  onClick={() => reject(element)}
                >
                  {copy.reject}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}

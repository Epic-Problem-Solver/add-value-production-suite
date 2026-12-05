import { estimate, estimateSentence, shootSummary } from '../estimate/estimate'
import { newId, type Command, type Element, type Project, type Scene } from '../model'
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
  const sentence = estimateSentence(shootSummary(project))
  const pages = project.settings.eighthsPerDay / 8
  const suggested = project.elements.filter(
    (element) =>
      element.status === 'suggested' &&
      (scene.elementIds.includes(element.id) ||
        scene.highlights.some((highlight) => highlight.elementId === element.id)),
  )

  function readScript() {
    const suggestions = estimate(project)
    const ids = new Map<string, string>()
    for (const suggestion of suggestions) {
      const key = `${suggestion.categoryId}\0${suggestion.name.toLowerCase()}`
      let elementId = ids.get(key)
      if (!elementId) {
        const existing = project.elements.find(
          (element) =>
            element.categoryIds.includes(suggestion.categoryId) &&
            element.name.toLowerCase() === suggestion.name.toLowerCase(),
        )
        elementId = existing?.id ?? newId()
        if (!existing) {
          const created: Element = {
            id: elementId,
            name: suggestion.name,
            categoryIds: [suggestion.categoryId],
            notes: '',
            source: 'estimator',
            status: 'suggested',
          }
          onCommand({ type: 'add-element', element: created })
        }
        ids.set(key, elementId)
      }
      onCommand({
        type: 'tag',
        sceneId: suggestion.sceneId,
        elementId,
        quote: suggestion.quote,
        occurrence: suggestion.occurrence,
      })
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
    <section className="estimate" aria-label={copy.estimateWord}>
      <p>{sentence}</p>
      <label>
        {copy.pagesPerDay}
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
      <button type="button" onClick={readScript}>
        {copy.readScript}
      </button>
      {suggested.length > 0 ? (
        <div className="suggestions">
          <p>{fill(copy.suggestionsHeader, { count: String(suggested.length) })}</p>
          <ul className="element-list">
            {suggested.map((element) => (
              <li key={element.id} className="suggestion-actions">
                <span>{element.name}</span>
                <button type="button" aria-label={`${copy.accept} ${element.name}`} onClick={() => accept(element)}>
                  {copy.accept}
                </button>
                <button type="button" aria-label={`${copy.reject} ${element.name}`} onClick={() => reject(element)}>
                  {copy.reject}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => suggested.forEach(accept)}>
            {copy.acceptAllInScene}
          </button>
        </div>
      ) : null}
    </section>
  )
}

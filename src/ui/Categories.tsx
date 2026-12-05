import { useState } from 'react'
import { newId, unusedColor, unusedLetter, type Command, type Element, type Project } from '../model'
import { copy, fill } from './copy'
import { ExportElements } from './ExportElements'

function elementLabel(element: Element): string {
  return element.castId ? `${element.castId} ${element.name}` : element.name
}

function sameCategories(elements: readonly Element[]): boolean {
  const first = [...(elements[0]?.categoryIds ?? [])].sort().join('\0')
  return elements.every((element) => [...element.categoryIds].sort().join('\0') === first)
}

export function Categories({
  project,
  onCommand,
  profileElementId,
  onProfile,
  onSelectScene,
  onUndo,
}: {
  project: Project
  onCommand: (command: Command) => void
  profileElementId: string | null
  onProfile: (elementId: string | null) => void
  onSelectScene: (sceneId: string) => void
  onUndo: () => void
}) {
  const [categoryName, setCategoryName] = useState('')
  const [elementName, setElementName] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [askCategory, setAskCategory] = useState(false)
  const [newName, setNewName] = useState('')
  const [notice, setNotice] = useState('')
  const elementReady = elementName.trim().length > 0 && picked.length > 0
  const selected = project.elements.filter((element) => selectedIds.includes(element.id))
  const confirmedElements = project.elements.filter((element) => element.status !== 'suggested')
  const suggestedElements = project.elements.filter((element) => element.status === 'suggested')
  const profile = project.elements.find((element) => element.id === profileElementId) ?? null
  const appearances = profile
    ? project.scenes.filter(
        (scene) =>
          scene.elementIds.includes(profile.id) ||
          scene.highlights.some((highlight) => highlight.elementId === profile.id),
      )
    : []
  const conflictCategories = project.categories.filter((category) =>
    selected.some((element) => element.categoryIds.includes(category.id)),
  )

  function addCategory() {
    const name = categoryName.trim()
    if (!name) return
    onCommand({
      type: 'add-category',
      category: {
        id: newId(),
        name,
        letter: unusedLetter(name, project.categories.map((category) => category.letter)),
        color: unusedColor(project.categories.map((category) => category.color)),
        builtin: false,
      },
    })
    setCategoryName('')
  }

  function addElement() {
    const name = elementName.trim()
    if (!name || picked.length === 0) return
    onCommand({
      type: 'add-element',
      element: {
        id: newId(),
        name,
        categoryIds: picked,
        notes: '',
        source: 'manual',
        status: 'accepted',
      },
    })
    setElementName('')
    setPicked([])
  }

  function toggleSelected(elementId: string) {
    setAskCategory(false)
    setSelectedIds((current) =>
      current.includes(elementId) ? current.filter((id) => id !== elementId) : [...current, elementId],
    )
  }

  function mergeInto(categoryId: string | null) {
    const keeper = selected[0]
    if (!keeper || selected.length < 2) return
    if (categoryId) {
      for (const element of selected) {
        if (element.categoryIds.length === 1 && element.categoryIds[0] === categoryId) continue
        onCommand({
          type: 'update-element',
          elementId: element.id,
          patch: { categoryIds: [categoryId] },
        })
      }
    }
    onCommand({
      type: 'merge-elements',
      keepId: keeper.id,
      dropIds: selected.slice(1).map((element) => element.id),
    })
    setNotice(fill(copy.merged, { count: String(selected.length), name: keeper.name }))
    setSelectedIds([])
    setAskCategory(false)
  }

  function startMerge() {
    if (selected.length < 2) return
    if (!sameCategories(selected)) {
      setAskCategory(true)
      return
    }
    mergeInto(null)
  }

  function renameSelected() {
    const name = newName.trim()
    if (!name || selected.length < 2) return
    for (const element of selected) {
      if (element.name === name) continue
      onCommand({ type: 'update-element', elementId: element.id, patch: { name } })
    }
    setNewName('')
  }

  return (
    <section className="categories">
      <h2>{copy.categoriesHeading}</h2>
      {project.script ? (
        <button type="button" onClick={() => onCommand({ type: 'renumber-cast' })}>
          {copy.renumberCast}
        </button>
      ) : null}
      <ul className="category-list">
        {project.categories.map((category) => (
          <li key={category.id} className="category-row">
            <span className="chip" data-color={category.color}>
              {category.letter}
            </span>
            <label>
              {copy.categoryName}
              <input
                type="text"
                aria-label={`${copy.categoryName}, ${category.name}`}
                key={`${category.id}-name-${category.name}`}
                defaultValue={category.name}
                onBlur={(event) => {
                  const next = event.target.value.trim()
                  if (!next || next === category.name) {
                    event.target.value = category.name
                    return
                  }
                  onCommand({ type: 'update-category', categoryId: category.id, patch: { name: next } })
                }}
              />
            </label>
            <label>
              {copy.categoryLetter}
              <input
                type="text"
                aria-label={`${copy.categoryLetter}, ${category.name}`}
                key={`${category.id}-letter-${category.letter}`}
                defaultValue={category.letter}
                onBlur={(event) => {
                  const next = event.target.value.trim()
                  if (!next || next === category.letter) {
                    event.target.value = category.letter
                    return
                  }
                  onCommand({ type: 'update-category', categoryId: category.id, patch: { letter: next } })
                }}
              />
            </label>
            {category.builtin ? null : (
              <button
                type="button"
                aria-label={`${copy.removeCategory} ${category.name}`}
                onClick={() => onCommand({ type: 'remove-category', categoryId: category.id })}
              >
                {copy.removeCategory}
              </button>
            )}
          </li>
        ))}
      </ul>
      <form
        className="element-form"
        onSubmit={(event) => {
          event.preventDefault()
          addCategory()
        }}
      >
        <label>
          {copy.categoryName}
          <input
            type="text"
            value={categoryName}
            onChange={(event) => setCategoryName(event.target.value)}
          />
        </label>
        <button type="submit">{copy.addCategory}</button>
      </form>
      <form
        className="element-form"
        onSubmit={(event) => {
          event.preventDefault()
          addElement()
        }}
      >
        <label>
          {copy.elementName}
          <input
            type="text"
            value={elementName}
            onChange={(event) => setElementName(event.target.value)}
          />
        </label>
        <fieldset>
          <legend>{copy.elementCategories}</legend>
          {project.categories.map((category) => (
            <label key={category.id} className="choice">
              <input
                type="checkbox"
                checked={picked.includes(category.id)}
                onChange={() => {
                  setPicked((current) =>
                    current.includes(category.id)
                      ? current.filter((id) => id !== category.id)
                      : [...current, category.id],
                  )
                }}
              />
              {category.name}
            </label>
          ))}
        </fieldset>
        <button type="submit" disabled={!elementReady}>
          {copy.addElement}
        </button>
      </form>
      <ExportElements project={project} />
      {project.elements.length === 0 ? <p>{copy.elementsEmpty}</p> : null}
      {notice ? (
        <p className="scene-note" role="status">
          {notice}{' '}
          <button
            type="button"
            onClick={() => {
              setNotice('')
              onUndo()
            }}
          >
            {copy.undo}
          </button>
        </p>
      ) : null}
      {project.elements.length > 0 ? (
        <>
          {confirmedElements.length > 0 ? (
          <ul className="element-list">
            {confirmedElements.map((element) => (
              <li key={element.id} className="element-row">
                <label>
                  <input
                    type="checkbox"
                    aria-label={`${copy.selectElement} ${elementLabel(element)}`}
                    checked={selectedIds.includes(element.id)}
                    onChange={() => toggleSelected(element.id)}
                  />
                  {copy.selectElement}
                </label>
                <button
                  type="button"
                  aria-pressed={profile?.id === element.id}
                  aria-label={`${copy.elementProfile} ${elementLabel(element)}`}
                  onClick={() => onProfile(element.id)}
                >
                  {elementLabel(element)}
                </button>
                {element.categoryIds.map((categoryId) => {
                  const category = project.categories.find((item) => item.id === categoryId)
                  if (!category) return null
                  return (
                    <span key={category.id} className="chip" data-color={category.color}>
                      {category.letter}
                    </span>
                  )
                })}
              </li>
            ))}
          </ul>
          ) : null}
          {suggestedElements.length > 0 ? (
            <>
              <h3>{fill(copy.suggestedCount, { count: String(suggestedElements.length) })}</h3>
              <ul className="element-list">
                {suggestedElements.map((element) => (
                  <li key={element.id} className="element-row">
                    <label>
                      <input
                        type="checkbox"
                        aria-label={`${copy.selectElement} ${elementLabel(element)}`}
                        checked={selectedIds.includes(element.id)}
                        onChange={() => toggleSelected(element.id)}
                      />
                      {copy.selectElement}
                    </label>
                    <button
                      type="button"
                      aria-pressed={profile?.id === element.id}
                      aria-label={`${copy.elementProfile} ${elementLabel(element)}`}
                      onClick={() => onProfile(element.id)}
                    >
                      {elementLabel(element)}
                    </button>
                    {element.categoryIds.map((categoryId) => {
                      const category = project.categories.find((item) => item.id === categoryId)
                      if (!category) return null
                      return (
                        <span key={category.id} className="chip" data-color={category.color}>
                          {category.letter}
                        </span>
                      )
                    })}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <button type="button" disabled={selected.length < 2} onClick={startMerge}>
            {copy.mergeElements}
          </button>
          {askCategory && selected.length >= 2 && !sameCategories(selected) ? (
            <div>
              <p>{copy.mergeConflict}</p>
              {conflictCategories.map((category) => (
                <button key={category.id} type="button" onClick={() => mergeInto(category.id)}>
                  {category.name}
                </button>
              ))}
            </div>
          ) : null}
          <form
            className="element-form"
            onSubmit={(event) => {
              event.preventDefault()
              renameSelected()
            }}
          >
            <label>
              {copy.newName}
              <input value={newName} onChange={(event) => setNewName(event.target.value)} />
            </label>
            <button type="submit" disabled={newName.trim().length === 0 || selected.length < 2}>
              {copy.renameElements}
            </button>
          </form>
        </>
      ) : null}
      {profile ? (
        <section className="element-profile" aria-label={copy.elementProfile}>
          <h3>{elementLabel(profile)}</h3>
          <label>
            {copy.profileName}
            <input
              key={`${profile.id}:name:${profile.name}`}
              defaultValue={profile.name}
              onBlur={(event) => {
                const next = event.target.value.trim()
                if (!next || next === profile.name) {
                  event.target.value = profile.name
                  return
                }
                onCommand({ type: 'update-element', elementId: profile.id, patch: { name: next } })
              }}
            />
          </label>
          <label>
            {copy.elementNotes}
            <textarea
              key={`${profile.id}:notes:${profile.notes}`}
              defaultValue={profile.notes}
              onBlur={(event) => {
                if (event.target.value === profile.notes) return
                onCommand({ type: 'update-element', elementId: profile.id, patch: { notes: event.target.value } })
              }}
            />
          </label>
          <fieldset>
            <legend>{copy.elementCategories}</legend>
            {project.categories.map((category) => (
              <label key={category.id} className="choice">
                <input
                  type="checkbox"
                  aria-label={`${category.name}, ${elementLabel(profile)}`}
                  checked={profile.categoryIds.includes(category.id)}
                  onChange={() => {
                    const has = profile.categoryIds.includes(category.id)
                    const next = has
                      ? profile.categoryIds.filter((id) => id !== category.id)
                      : [...profile.categoryIds, category.id]
                    if (next.length === 0) return
                    onCommand({ type: 'update-element', elementId: profile.id, patch: { categoryIds: next } })
                  }}
                />
                {category.name}
              </label>
            ))}
          </fieldset>
          {appearances.length > 0 ? (
            <ul className="element-list">
              {appearances.map((scene) => (
                <li key={scene.id}>
                  <button type="button" onClick={() => onSelectScene(scene.id)}>
                    {scene.omitted ? copy.omitted : scene.heading}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <button
            type="button"
            onClick={() => {
              onCommand({ type: 'remove-element', elementId: profile.id })
              onProfile(null)
            }}
          >
            {copy.removeEverywhere}
          </button>
        </section>
      ) : null}
    </section>
  )
}

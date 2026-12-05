import { useState } from 'react'
import { newId, unusedColor, unusedLetter, type Command, type Project } from '../model'
import { copy } from './copy'

export function Categories({
  project,
  onCommand,
}: {
  project: Project
  onCommand: (command: Command) => void
}) {
  const [categoryName, setCategoryName] = useState('')
  const [elementName, setElementName] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const elementReady = elementName.trim().length > 0 && picked.length > 0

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
      <ul className="element-list">
        {project.elements.map((element) => (
          <li key={element.id} className="element-row">
            <span>{element.castId ? `${element.castId} ${element.name}` : element.name}</span>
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
    </section>
  )
}

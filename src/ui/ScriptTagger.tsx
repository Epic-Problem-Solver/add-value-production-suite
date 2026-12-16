import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { newId, type Command, type Element, type Project, type Scene } from '../model'
import {
  occurrenceOf,
  resolveHighlightRanges,
  reviseSceneText,
  sceneBody,
  sliceLineWithRanges,
} from '../model/tag'
import { copy, fill } from './copy'
import { contributeContextMenu, copyTextToClipboard, truncateLabel } from './context-menu'
import { TagAllPanel } from './TagAllPanel'

interface QuoteSelection {
  quote: string
  occurrence: number
}

export function ScriptTagger({
  project,
  scene,
  onCommand,
  selectedElementId = null,
}: {
  project: Project
  scene: Scene
  onCommand: (command: Command) => void
  selectedElementId?: string | null
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLButtonElement>(null)
  const manualInputRef = useRef<HTMLInputElement>(null)
  const manualNameId = useId()
  const manualCategoryId = useId()
  const editSceneTextId = useId()
  const selectionRef = useRef<QuoteSelection | null>(null)
  const [selection, setSelection] = useState<QuoteSelection | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [manualName, setManualName] = useState('')
  const [manualCategory, setManualCategory] = useState(project.categories[0]?.id ?? '')
  const [manualOpen, setManualOpen] = useState(false)
  const [editTextOpen, setEditTextOpen] = useState(false)
  const [taggerElementId, setTaggerElementId] = useState<string | null>(null)
  const [tagAllOpen, setTagAllOpen] = useState(false)
  const fountain = project.script?.fountain ?? null
  const body = useMemo(
    () => (fountain !== null ? sceneBody(fountain, scene) : ''),
    [fountain, scene],
  )
  const locked = project.script?.locked ?? false
  const elementById = useMemo(
    () => new Map(project.elements.map((element) => [element.id, element])),
    [project.elements],
  )
  const categoryById = useMemo(
    () => new Map(project.categories.map((category) => [category.id, category])),
    [project.categories],
  )
  const activeElement = useMemo(() => {
    const candidateIds = [taggerElementId, selectedElementId, scene.highlights[0]?.elementId ?? null]
    for (const id of candidateIds) {
      if (!id) continue
      const match = elementById.get(id)
      if (match) return match
    }
    return null
  }, [elementById, scene.highlights, selectedElementId, taggerElementId])
  const lineEntries = useMemo(() => {
    if (body.length === 0) return []
    const lines = body.split('\n')
    const ranges = resolveHighlightRanges(body, scene.highlights)
    const out: { slices: ReturnType<typeof sliceLineWithRanges> }[] = []
    let offset = 0
    for (const line of lines) {
      out.push({ slices: sliceLineWithRanges(offset, line.length, body, ranges) })
      offset += line.length + 1
    }
    return out
  }, [body, scene.highlights])

  function remember(next: QuoteSelection | null) {
    selectionRef.current = next
    setSelection(next)
  }

  function readSelection() {
    const root = rootRef.current
    remember(root ? quoteIn(root, body) : null)
  }

  const tagAs = useCallback(
    (categoryId: string) => {
      const picked = selectionRef.current
      const category = project.categories.find((item) => item.id === categoryId)
      if (!picked || !category) return
      const existing = scene.highlights.find(
        (highlight) =>
          highlight.quote === picked.quote && highlight.occurrence === picked.occurrence && !highlight.lost,
      )
      if (existing) {
        const element = project.elements.find((item) => item.id === existing.elementId)
        if (element && !element.categoryIds.includes(category.id)) {
          onCommand({
            type: 'update-element',
            elementId: element.id,
            patch: { categoryIds: [...element.categoryIds, category.id] },
          })
        }
        setTaggerElementId(existing.elementId)
      } else {
        const found = project.elements.find(
          (item) => item.name === picked.quote && item.categoryIds.includes(category.id),
        )
        const elementId = found?.id ?? newId()
        if (!found) {
          const created: Element = {
            id: elementId,
            name: picked.quote,
            categoryIds: [category.id],
            notes: '',
            source: 'script',
            status: 'accepted',
          }
          onCommand({ type: 'add-element', element: created })
        }
        onCommand({
          type: 'tag',
          sceneId: scene.id,
          elementId,
          quote: picked.quote,
          occurrence: picked.occurrence,
        })
        setTaggerElementId(elementId)
      }
      setNotice(fill(copy.tagged, { name: picked.quote, category: category.name }))
      setMenuOpen(false)
    },
    [onCommand, project, scene],
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (!/^[1-9]$/.test(event.key)) return
      const target = event.target
      if (target instanceof HTMLElement) {
        const name = target.tagName
        if (name === 'INPUT' || name === 'TEXTAREA' || name === 'SELECT' || target.isContentEditable) return
      }
      const root = rootRef.current
      const live = root ? quoteIn(root, body) : null
      if (live) remember(live)
      const category = project.categories[Number(event.key) - 1]
      if (!category || !(live ?? selectionRef.current)) return
      event.preventDefault()
      tagAs(category.id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [body, project.categories, tagAs])

  useEffect(() => {
    if (!menuOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setMenuOpen(false)
      menuRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuOpen])

  useEffect(() => {
    if (manualOpen && !locked) {
      manualInputRef.current?.focus()
    }
  }, [locked, manualOpen])

  const existingSuggestions = useMemo(() => {
    const onScene = new Set(scene.elementIds)
    const needle = manualName.trim().toLowerCase()
    return project.elements
      .filter((item) => !onScene.has(item.id) && (needle.length === 0 || item.name.toLowerCase().includes(needle)))
      .slice(0, 8)
  }, [manualName, project.elements, scene.elementIds])

  function addManual() {
    const name = manualName.trim()
    const category = categoryById.get(manualCategory)
    if (!name || !category) return
    const id = newId()
    onCommand({
      type: 'batch',
      commands: [
        {
          type: 'add-element',
          element: {
            id,
            name,
            categoryIds: [category.id],
            notes: '',
            source: 'manual',
            status: 'accepted',
          },
        },
        {
          type: 'update-scene',
          sceneId: scene.id,
          patch: { elementIds: [...scene.elementIds, id] },
        },
      ],
    })
    setTaggerElementId(id)
    setManualName('')
  }

  return (
    <div className="tagger ui-card">
      <div className="tagger-bar">
        <div className="tag-menu">
          <button
            type="button"
            ref={menuRef}
            className={selection ? 'primary' : undefined}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            disabled={!selection}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {copy.tagAs}
          </button>
          {menuOpen ? (
            <div className="tag-menu-list" role="menu">
              {project.categories.map((category, index) => (
                <button
                  key={category.id}
                  type="button"
                  role="menuitem"
                  onClick={() => tagAs(category.id)}
                >
                  <span className="chip chip-sm" data-color={category.color}>
                    {category.letter}
                  </span>
                  <span>{category.name}</span>
                  {index < 9 ? <kbd className="menu-kbd">{index + 1}</kbd> : null}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        {activeElement && project.script ? (
          <button
            type="button"
            aria-expanded={tagAllOpen}
            title={activeElement.name}
            onClick={() => setTagAllOpen((open) => !open)}
          >
            {copy.tagAllOccurrences}
          </button>
        ) : null}
        {!locked ? (
          <div className="tagger-secondary-actions">
            <button
              type="button"
              aria-expanded={manualOpen}
              onClick={() => setManualOpen((open) => !open)}
            >
              {copy.breakdownAddToSceneToggle}
            </button>
            <button
              type="button"
              className="btn-ghost"
              aria-expanded={editTextOpen}
              onClick={() => setEditTextOpen((open) => !open)}
            >
              {copy.breakdownEditTextToggle}
            </button>
          </div>
        ) : null}
      </div>
      <p className="help tagger-hint">{copy.breakdownTagHint}</p>
      {manualOpen && !locked ? (
        <form
          className="tagger-drawer-form"
          onSubmit={(event) => {
            event.preventDefault()
            addManual()
          }}
        >
          <div className="ui-prop-grid">
            <div className="ui-prop-item">
              <label className="ui-prop-label" htmlFor={manualNameId}>
                {copy.elementName}
              </label>
              <input
                ref={manualInputRef}
                id={manualNameId}
                type="text"
                className="ui-inline-input"
                placeholder={copy.elementName}
                aria-label={`${copy.elementName}, this scene`}
                value={manualName}
                onChange={(event) => setManualName(event.target.value)}
              />
              {existingSuggestions.length > 0 ? (
                <div className="ui-chip-bar">
                  {existingSuggestions.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="ui-chip-btn"
                      onClick={() => {
                        setManualName(item.name)
                        if (item.categoryIds[0]) setManualCategory(item.categoryIds[0])
                        manualInputRef.current?.focus()
                      }}
                    >
                      {item.name}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="ui-prop-item">
              <div className="ui-row-between">
                <label className="ui-prop-label" htmlFor={manualCategoryId}>
                  {copy.sceneCategory}
                </label>
                <select
                  id={manualCategoryId}
                  className="ui-select-pill"
                  value={manualCategory}
                  onChange={(event) => setManualCategory(event.target.value)}
                >
                  {project.categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ui-chip-bar">
                {project.categories.map((category) => (
                  <button
                    key={category.id}
                    type="button"
                    className="ui-chip-btn"
                    aria-pressed={manualCategory === category.id}
                    onClick={() => setManualCategory(category.id)}
                  >
                    <span className="chip chip-sm" data-color={category.color}>
                      {category.letter}
                    </span>
                    <span>{category.name}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="tagger-drawer-actions">
            <button
              type="submit"
              className="primary"
              disabled={manualName.trim().length === 0 || manualCategory.length === 0}
            >
              {copy.addToScene}
            </button>
          </div>
        </form>
      ) : null}
      {editTextOpen && !locked ? (
        <div className="tagger-drawer-form">
          <div className="ui-prop-item">
            <label className="ui-prop-label" htmlFor={editSceneTextId}>
              {copy.sceneText}
            </label>
            <textarea
              id={editSceneTextId}
              className="ui-inline-textarea"
              key={`${scene.id}:${body}`}
              defaultValue={body}
              onBlur={(event) => {
                if (!project.script || event.target.value === body) return
                const revised = reviseSceneText(project, scene.id, event.target.value)
                onCommand({ type: 'set-script', script: revised.script, scenes: revised.scenes })
              }}
            />
          </div>
        </div>
      ) : null}
      {tagAllOpen && activeElement && project.script ? (
        <TagAllPanel
          key={activeElement.id}
          project={project}
          element={activeElement}
          onCommand={onCommand}
          onDone={(count) =>
            setNotice(
              fill(copy.tagAllDone, {
                count: String(count),
                name: activeElement.name,
              }),
            )
          }
          onClose={() => setTagAllOpen(false)}
        />
      ) : null}
      {notice ? (
        <p className="scene-note meta-pill meta-pill-accent" role="status">
          {notice}
        </p>
      ) : null}
      <div
        className="script-text"
        ref={rootRef}
        onMouseUp={readSelection}
        onKeyUp={readSelection}
        onContextMenu={(event) => {
          const root = rootRef.current
          const live = root ? quoteIn(root, body) : null
          if (live) remember(live)
          const picked = live ?? selectionRef.current
          const tagItems = [
            ...(picked
              ? [
                  {
                    id: 'tagger-tag-as',
                    label: `Tag “${truncateLabel(picked.quote, 20)}” as`,
                    icon: 'tag' as const,
                    submenu: project.categories.map((category, index) => ({
                      id: `tag-cat-${category.id}`,
                      label: category.name,
                      categoryColor: category.color,
                      shortcut: index < 9 ? String(index + 1) : undefined,
                      onSelect: () => {
                        remember(picked)
                        tagAs(category.id)
                      },
                    })),
                  },
                ]
              : []),
            ...(activeElement && project.script
              ? [
                  {
                    id: 'tagger-tag-all',
                    label: `${copy.tagAllOccurrences} (${truncateLabel(activeElement.name, 16)})`,
                    icon: 'sparkles' as const,
                    onSelect: () => setTagAllOpen(true),
                  },
                ]
              : []),
            ...(!locked
              ? [
                  {
                    id: 'tagger-manual',
                    label: copy.breakdownAddToSceneToggle,
                    icon: 'add' as const,
                    checked: manualOpen,
                    onSelect: () => setManualOpen((open) => !open),
                  },
                  {
                    id: 'tagger-edit-text',
                    label: copy.breakdownEditTextToggle,
                    icon: 'edit' as const,
                    checked: editTextOpen,
                    onSelect: () => setEditTextOpen((open) => !open),
                  },
                ]
              : []),
          ]
          if (tagItems.length > 0) {
            contributeContextMenu(event, {
              contextLabel: picked ? `Tag “${truncateLabel(picked.quote, 22)}”` : `Scene ${scene.number} script`,
              contextDetail: 'Breakdown',
              phase: 'breakdown',
              groups: [{ id: 'script-tagger-actions', label: 'Script Tagger', items: tagItems }],
            })
          }
        }}
      >
        {lineEntries.map((entry, index) => (
          <span key={`${scene.id}-${index}`}>
            {index > 0 ? '\n' : null}
            {entry.slices.map((slice, sliceAt) => {
              if (!slice.elementId) return <span key={sliceAt}>{slice.text}</span>
              const element = elementById.get(slice.elementId)
              const letters = (element?.categoryIds ?? [])
                .map((id) => categoryById.get(id)?.letter)
                .filter((letter) => letter !== undefined)
              const firstCategoryId = element?.categoryIds[0]
              const color = firstCategoryId ? categoryById.get(firstCategoryId)?.color : undefined
              return (
                <mark
                  key={sliceAt}
                  className="tag-mark"
                  data-color={color}
                  onClick={() => {
                    if (slice.elementId) setTaggerElementId(slice.elementId)
                  }}
                  onContextMenu={(event) => {
                    const matchedHighlight = scene.highlights.find(
                      (h) => h.elementId === slice.elementId && h.quote === slice.text,
                    )
                    const label = element?.name ?? slice.text
                    contributeContextMenu(event, {
                      contextLabel: label,
                      contextDetail: 'Tagged element',
                      phase: 'breakdown',
                      groups: [
                        {
                          id: `tag-mark-${slice.elementId}-${sliceAt}`,
                          items: [
                            ...(project.script && slice.elementId
                              ? [
                                  {
                                    id: `tag-mark-all-${slice.elementId}`,
                                    label: copy.tagAllOccurrences,
                                    icon: 'sparkles' as const,
                                    onSelect: () => {
                                      setTaggerElementId(slice.elementId!)
                                      setTagAllOpen(true)
                                    },
                                  },
                                ]
                              : []),
                            {
                              id: `tag-mark-copy-${sliceAt}`,
                              label: 'Copy element name',
                              icon: 'copy',
                              onSelect: () => void copyTextToClipboard(label),
                            },
                            ...(matchedHighlight
                              ? [
                                  {
                                    id: `tag-mark-remove-${sliceAt}`,
                                    label: `${copy.removeTag} ${truncateLabel(label, 18)}`,
                                    icon: 'trash' as const,
                                    danger: true,
                                    onSelect: () =>
                                      onCommand({
                                        type: 'remove-tag',
                                        sceneId: scene.id,
                                        elementId: matchedHighlight.elementId,
                                        quote: matchedHighlight.quote,
                                        occurrence: matchedHighlight.occurrence,
                                      }),
                                  },
                                ]
                              : []),
                          ],
                        },
                      ],
                    })
                  }}
                >
                  {slice.text}
                  <span className="tag-letter">{letters.join(' ')}</span>
                </mark>
              )
            })}
          </span>
        ))}
      </div>
      {scene.highlights.length > 0 ? (
        <ul className="element-list tag-pill-list">
          {scene.highlights.map((highlight) => {
            const element = elementById.get(highlight.elementId)
            const name = element?.name ?? highlight.quote
            return (
              <li key={`${highlight.elementId}-${highlight.quote}-${highlight.occurrence}`} className="tag-pill-item">
                {highlight.lost ? <span className="error">{copy.tagNotFound}</span> : null}
                <span>{name}</span>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() =>
                    onCommand({
                      type: 'remove-tag',
                      sceneId: scene.id,
                      elementId: highlight.elementId,
                      quote: highlight.quote,
                      occurrence: highlight.occurrence,
                    })
                  }
                >
                  {copy.removeTag} {name}
                </button>
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}

function quoteIn(root: HTMLElement, text: string): QuoteSelection | null {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null
  const range = selection.getRangeAt(0)
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null
  const fragment = range.cloneContents()
  fragment.querySelectorAll('.tag-letter').forEach((node) => node.remove())
  const raw = fragment.textContent ?? ''
  const quote = raw.trim()
  if (!quote) return null
  const lead = raw.indexOf(quote)
  const start = offsetBefore(root, range.startContainer, range.startOffset) + (lead < 0 ? 0 : lead)
  if (text.slice(start, start + quote.length) !== quote) return null
  const occurrence = occurrenceOf(text, quote, start)
  if (occurrence < 1) return null
  return { quote, occurrence }
}

function offsetBefore(root: HTMLElement, container: Node, offset: number): number {
  const point = textPoint(container, offset)
  if (!point) return 0
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return node.parentElement?.closest('.tag-letter') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    },
  })
  let count = 0
  let current = walker.nextNode()
  while (current) {
    if (current === point.node) return count + Math.min(point.offset, current.textContent?.length ?? 0)
    count += current.textContent?.length ?? 0
    current = walker.nextNode()
  }
  return count
}

function textPoint(container: Node, offset: number): { node: Text; offset: number } | null {
  if (container instanceof Text) return { node: container, offset }
  const child = container.childNodes[offset] ?? container.childNodes[offset - 1]
  if (!child) return null
  if (child instanceof Text) {
    return {
      node: child,
      offset: container.childNodes[offset] ? 0 : (child.textContent?.length ?? 0),
    }
  }
  const nested = child instanceof HTMLElement ? firstText(child) : null
  return nested ? { node: nested, offset: 0 } : null
}

function firstText(root: HTMLElement): Text | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const node = walker.nextNode()
  return node instanceof Text ? node : null
}

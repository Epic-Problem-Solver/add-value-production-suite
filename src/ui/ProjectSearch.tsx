import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { Contact, Project } from '../model'
import { searchProject, type ProjectSearchHit } from '../search/project-search'
import { copy } from './copy'
import { OPEN_PROJECT_SEARCH_EVENT } from './context-menu'

export function ProjectSearch({
  project,
  contacts,
  onSelect,
}: {
  project: Project | undefined
  contacts: readonly Contact[]
  onSelect: (hit: ProjectSearchHit) => void
}) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [activeIdx, setActiveIdx] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const listId = useId()

  const hits = useMemo(
    () => searchProject(project, query, { contacts, limit: 10, includeHiddenModules: true }),
    [contacts, project, query],
  )
  const clampedIdx = hits.length > 0 ? Math.min(activeIdx, hits.length - 1) : 0

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen(true)
        inputRef.current?.focus()
        inputRef.current?.select()
      }
    }
    const onOpenSearch = (event: Event) => {
      const detail = (event as CustomEvent<{ query?: string }>).detail
      if (typeof detail?.query === 'string') {
        setQuery(detail.query)
        setActiveIdx(0)
      }
      setOpen(true)
      inputRef.current?.focus()
      inputRef.current?.select()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener(OPEN_PROJECT_SEARCH_EVENT, onOpenSearch)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener(OPEN_PROJECT_SEARCH_EVENT, onOpenSearch)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (!wrapRef.current) return
      if (!wrapRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    window.addEventListener('mousedown', onPointerDown)
    return () => window.removeEventListener('mousedown', onPointerDown)
  }, [open])

  function choose(hit: ProjectSearchHit) {
    setOpen(false)
    setQuery('')
    setActiveIdx(0)
    onSelect(hit)
  }

  return (
    <div ref={wrapRef} className="project-search" role="search" aria-label={copy.projectSearchLabel}>
      <div className="project-search-box">
        <span className="project-search-icon" aria-hidden="true">
          ⌕
        </span>
        <input
          ref={inputRef}
          type="search"
          className="project-search-input"
          role="combobox"
          aria-label={copy.projectSearchLabel}
          aria-expanded={open}
          aria-controls={open && hits.length > 0 ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={open && hits[clampedIdx] ? `${listId}-opt-${clampedIdx}` : undefined}
          placeholder={copy.projectSearchPlaceholder}
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value)
            setActiveIdx(0)
            setOpen(true)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              setOpen(false)
              inputRef.current?.blur()
              return
            }
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              setOpen(true)
              if (hits.length > 0) setActiveIdx((idx) => (idx + 1) % hits.length)
              return
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault()
              setOpen(true)
              if (hits.length > 0) setActiveIdx((idx) => (idx - 1 + hits.length) % hits.length)
              return
            }
            if (event.key === 'Enter' && open && hits[clampedIdx]) {
              event.preventDefault()
              choose(hits[clampedIdx]!)
            }
          }}
        />
        <kbd className="project-search-kbd" aria-hidden="true">
          Ctrl+K
        </kbd>
      </div>
      {open ? (
        <div className="project-search-popover">
          {hits.length === 0 ? (
            <p className="project-search-empty">{copy.projectSearchEmpty}</p>
          ) : (
            <ul id={listId} role="listbox" aria-label={copy.projectSearchLabel} className="project-search-list">
              {hits.map((hit, idx) => (
                <li
                  key={hit.id}
                  id={`${listId}-opt-${idx}`}
                  role="option"
                  aria-selected={idx === clampedIdx}
                  className={idx === clampedIdx ? 'project-search-item active' : 'project-search-item'}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onMouseDown={(event) => {
                    event.preventDefault()
                    choose(hit)
                  }}
                >
                  <span className="project-search-main">
                    <span className="project-search-title">{hit.title}</span>
                    {hit.snippet ? <span className="project-search-snippet">{hit.snippet}</span> : null}
                  </span>
                  <span
                    className={
                      hit.hiddenTool ? 'project-search-section project-search-section-hidden' : 'project-search-section'
                    }
                  >
                    {hit.sectionLabel}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  )
}

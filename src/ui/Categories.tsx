import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react'
import {
  newId,
  prepStatuses,
  unusedColor,
  unusedLetter,
  type AtomicCommand,
  type Command,
  type Contact,
  type Element,
  type PrepStatus,
  type Project,
} from '../model'
import { effectivePrepStatus } from '../model/continuity'
import { listContacts } from '../store/db'
import { ContinuityMatrix } from './ContinuityMatrix'
import { InlineInput, InlineTextarea, SegmentedControl } from './controls'
import { contributeContextMenu, copyTextToClipboard } from './context-menu'
import { copy, fill } from './copy'
import { ExportElements } from './ExportElements'
import { MediaThumb } from './media'
import { storeImageFile } from './media-store'
import { PrepChecklist } from './PrepChecklist'
import { TagAllPanel } from './TagAllPanel'

type ElementsTab = 'manage' | 'prep' | 'continuity'

const prepStatusCopy: Record<PrepStatus, string> = {
  needed: copy.prepStatusNeeded,
  sourced: copy.prepStatusSourced,
  rented: copy.prepStatusRented,
  ready: copy.prepStatusReady,
}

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
  showPrepTabs = false,
  sectionMode = 'all',
}: {
  project: Project
  onCommand: (command: Command) => void
  profileElementId: string | null
  onProfile: (elementId: string | null) => void
  onSelectScene: (sceneId: string) => void
  onUndo: () => void
  showPrepTabs?: boolean
  sectionMode?: 'all' | 'elements' | 'categories'
}) {
  const [activeTab, setActiveTab] = useState<ElementsTab>('manage')
  const [categoryName, setCategoryName] = useState('')
  const [elementName, setElementName] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [newElementOpen, setNewElementOpen] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [askCategory, setAskCategory] = useState(false)
  const [newName, setNewName] = useState('')
  const [notice, setNotice] = useState('')
  const [blackoutDraft, setBlackoutDraft] = useState('')
  const [tagAllOpenForId, setTagAllOpenForId] = useState<string | null>(null)
  const [contacts, setContacts] = useState<Contact[]>([])
  const profilePhotoInputRef = useRef<HTMLInputElement>(null)
  const addCategoryId = useId()
  const profileNameId = useId()
  const profileNotesId = useId()
  const profileStatusId = useId()
  const profileVendorId = useId()
  const profileVendorListId = useId()
  const blackoutDateId = useId()

  useEffect(() => {
    let cancel = false
    listContacts()
      .then((rows) => {
        if (!cancel) setContacts(rows)
      })
      .catch(() => {
        if (!cancel) setContacts([])
      })
    return () => {
      cancel = true
    }
  }, [])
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
    const commands: AtomicCommand[] = []
    if (categoryId) {
      for (const element of selected) {
        if (element.categoryIds.length === 1 && element.categoryIds[0] === categoryId) continue
        commands.push({
          type: 'update-element',
          elementId: element.id,
          patch: { categoryIds: [categoryId] },
        })
      }
    }
    commands.push({
      type: 'merge-elements',
      keepId: keeper.id,
      dropIds: selected.slice(1).map((element) => element.id),
    })
    onCommand(commands.length === 1 ? commands[0]! : { type: 'batch', commands })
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
    const commands: AtomicCommand[] = []
    for (const element of selected) {
      if (element.name === name) continue
      commands.push({ type: 'update-element', elementId: element.id, patch: { name } })
    }
    if (commands.length > 0) {
      onCommand(commands.length === 1 ? commands[0]! : { type: 'batch', commands })
    }
    setNewName('')
  }

  async function onProfilePhotoSelected(element: Element, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const stored = await storeImageFile(file)
    onCommand({
      type: 'batch',
      commands: [
        { type: 'add-media', hash: stored.hash, media: stored.media },
        { type: 'update-element', elementId: element.id, patch: { photo: stored.hash } },
      ],
    })
    setNotice(copy.prepPhotoSaved)
  }

  function updateProfileVendor(element: Element, raw: string) {
    const trimmed = raw.trim()
    const current = element.vendor ?? ''
    if (trimmed === current) return
    const matched = contacts.find(
      (contact) => contact.name.trim().toLowerCase() === trimmed.toLowerCase(),
    )
    onCommand({
      type: 'update-element',
      elementId: element.id,
      patch: {
        vendor: trimmed.length > 0 ? trimmed : null,
        vendorContactId: matched ? matched.id : null,
      },
    })
  }

  const currentTab: ElementsTab = showPrepTabs ? activeTab : 'manage'

  const categoryManager = (
    <div className="ui-card categories-manager-card">
      <div className="ui-card-head">
        <h2>{copy.categoriesHeading}</h2>
        <span className="meta-pill">{project.categories.length}</span>
      </div>
      <form
        className="element-form categories-add-form ui-quick-add"
        onSubmit={(event) => {
          event.preventDefault()
          addCategory()
        }}
      >
        <label htmlFor={addCategoryId} className="sr-only">
          {copy.categoryName}
        </label>
        <input
          id={addCategoryId}
          type="text"
          className="ui-inline-input"
          placeholder={copy.categoryName}
          value={categoryName}
          onChange={(event) => setCategoryName(event.target.value)}
        />
        <button type="submit" className="primary" disabled={categoryName.trim().length === 0}>
          {copy.addCategory}
        </button>
      </form>
      <ul className="category-list">
        {project.categories.map((category) => (
          <li
            key={category.id}
            className="category-row"
            onContextMenu={(event) => {
              contributeContextMenu(event, {
                contextLabel: category.name,
                contextDetail: category.builtin ? 'Built-in category' : 'Category',
                phase: 'breakdown',
                groups: [
                  {
                    id: `cat-row-${category.id}`,
                    items: [
                      {
                        id: `cat-copy-${category.id}`,
                        label: 'Copy category name',
                        icon: 'copy',
                        onSelect: () => void copyTextToClipboard(category.name),
                      },
                      ...(!category.builtin
                        ? [
                            {
                              id: `cat-del-${category.id}`,
                              label: `${copy.removeCategory} ${category.name}`,
                              icon: 'trash' as const,
                              danger: true,
                              onSelect: () => onCommand({ type: 'remove-category', categoryId: category.id }),
                            },
                          ]
                        : []),
                    ],
                  },
                ],
              })
            }}
          >
            <span className="chip" data-color={category.color}>
              {category.letter}
            </span>
            <label className="category-name-field">
              <span className="sr-only">{copy.categoryName}</span>
              <InlineInput
                ariaLabel={`${copy.categoryName}, ${category.name}`}
                key={`${category.id}-name-${category.name}`}
                value={category.name}
                onCommit={(raw) => {
                  const next = raw.trim()
                  if (!next || next === category.name) return
                  onCommand({ type: 'update-category', categoryId: category.id, patch: { name: next } })
                }}
              />
            </label>
            <label className="category-letter-field">
              <span className="sr-only">{copy.categoryLetter}</span>
              <InlineInput
                ariaLabel={`${copy.categoryLetter}, ${category.name}`}
                key={`${category.id}-letter-${category.letter}`}
                value={category.letter}
                onCommit={(raw) => {
                  const next = raw.trim()
                  if (!next || next === category.letter) return
                  onCommand({ type: 'update-category', categoryId: category.id, patch: { letter: next } })
                }}
              />
            </label>
            {category.builtin ? null : (
              <button
                type="button"
                className="btn-ghost"
                aria-label={`${copy.removeCategory} ${category.name}`}
                onClick={() => onCommand({ type: 'remove-category', categoryId: category.id })}
              >
                {copy.removeCategory}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )

  return (
    <section className="categories">
      {showPrepTabs ? (
        <div className="subnav-tabs elements-tabs" role="tablist" aria-label={copy.elementsTabManage}>
          <button
            type="button"
            role="tab"
            aria-selected={currentTab === 'manage'}
            onClick={() => setActiveTab('manage')}
          >
            {copy.elementsTabManage}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={currentTab === 'prep'}
            onClick={() => setActiveTab('prep')}
          >
            {copy.elementsTabPrep}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={currentTab === 'continuity'}
            onClick={() => setActiveTab('continuity')}
          >
            {copy.elementsTabContinuity}
          </button>
        </div>
      ) : null}
      {currentTab === 'prep' ? (
        <PrepChecklist project={project} onCommand={onCommand} />
      ) : null}
      {currentTab === 'continuity' ? (
        <ContinuityMatrix project={project} onCommand={onCommand} />
      ) : null}
      {currentTab === 'manage' && sectionMode === 'categories' ? categoryManager : null}
      {currentTab === 'manage' && sectionMode !== 'categories' ? (
        <>
          <div className="elements-toolbar">
            <button
              type="button"
              className="primary"
              aria-expanded={newElementOpen}
              onClick={() => setNewElementOpen((open) => !open)}
            >
              {copy.elementsNewElementToggle}
            </button>
            {project.script ? (
              <button type="button" onClick={() => onCommand({ type: 'renumber-cast' })}>
                {copy.renumberCast}
              </button>
            ) : null}
            <ExportElements project={project} />
          </div>

          {newElementOpen ? (
            <form
              className="ui-card new-element-card"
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
              <fieldset className="choice-pill-fieldset">
                <legend>{copy.elementCategories}</legend>
                <div className="choice-pill-grid">
                  {project.categories.map((category) => (
                    <label key={category.id} className="choice choice-pill">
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
                      <span className="chip chip-sm" data-color={category.color}>
                        {category.letter}
                      </span>
                      {category.name}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="new-element-actions">
                <button type="submit" className="primary" disabled={!elementReady}>
                  {copy.addElement}
                </button>
                <button type="button" className="btn-ghost" onClick={() => setNewElementOpen(false)}>
                  {copy.close}
                </button>
              </div>
            </form>
          ) : null}

          {notice ? (
            <p className="scene-note meta-pill meta-pill-accent" role="status">
              {notice}{' '}
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setNotice('')
                  onUndo()
                }}
              >
                {copy.undo}
              </button>
            </p>
          ) : null}

          {selected.length >= 2 ? (
            <div className="ui-card elements-bulk-bar" role="region" aria-label={copy.mergeElements}>
              <span className="meta-pill meta-pill-accent">
                {fill(copy.elementsBulkActionsLabel, { count: String(selected.length) })}
              </span>
              <button type="button" className="primary" onClick={startMerge}>
                {copy.mergeElements}
              </button>
              <form
                className="elements-bulk-rename"
                onSubmit={(event) => {
                  event.preventDefault()
                  renameSelected()
                }}
              >
                <label>
                  {copy.newName}
                  <input value={newName} onChange={(event) => setNewName(event.target.value)} />
                </label>
                <button type="submit" disabled={newName.trim().length === 0}>
                  {copy.renameElements}
                </button>
              </form>
              {askCategory && !sameCategories(selected) ? (
                <div className="merge-conflict-box">
                  <p>{copy.mergeConflict}</p>
                  <div className="merge-conflict-actions">
                    {conflictCategories.map((category) => (
                      <button key={category.id} type="button" onClick={() => mergeInto(category.id)}>
                        {category.name}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {project.elements.length === 0 ? (
            <div className="guided-empty-card">
              <p>{copy.elementsEmpty}</p>
            </div>
          ) : (
            <div className={profile ? 'elements-workspace has-profile' : 'elements-workspace'}>
              <div className="elements-list-col ui-card">
                {confirmedElements.length > 0 ? (
                  <ul className="element-list">
                    {confirmedElements.map((element) => (
                      <li
                        key={element.id}
                        className="element-row"
                        onContextMenu={(event) => {
                          const label = elementLabel(element)
                          contributeContextMenu(event, {
                            contextLabel: label,
                            contextDetail: 'Element',
                            phase: 'breakdown',
                            groups: [
                              {
                                id: `el-row-${element.id}`,
                                items: [
                                  {
                                    id: `el-profile-${element.id}`,
                                    label: 'Open element profile',
                                    icon: 'open',
                                    onSelect: () => onProfile(element.id),
                                  },
                                  {
                                    id: `el-select-${element.id}`,
                                    label: selectedIds.includes(element.id) ? 'Deselect element' : 'Select for merge',
                                    icon: 'check',
                                    checked: selectedIds.includes(element.id),
                                    onSelect: () => toggleSelected(element.id),
                                  },
                                  {
                                    id: `el-copy-${element.id}`,
                                    label: 'Copy element name',
                                    icon: 'copy',
                                    onSelect: () => void copyTextToClipboard(element.name),
                                  },
                                ],
                              },
                            ],
                          })
                        }}
                      >
                        <label className="element-select-check">
                          <input
                            type="checkbox"
                            aria-label={`${copy.selectElement} ${elementLabel(element)}`}
                            checked={selectedIds.includes(element.id)}
                            onChange={() => toggleSelected(element.id)}
                          />
                          <span className="sr-only">{copy.selectElement}</span>
                        </label>
                        <button
                          type="button"
                          className="element-open-btn"
                          aria-pressed={profile?.id === element.id}
                          aria-label={`${copy.elementProfile} ${elementLabel(element)}`}
                          onClick={() => onProfile(element.id)}
                        >
                          {elementLabel(element)}
                        </button>
                        <span className="element-chip-group">
                          {element.categoryIds.map((categoryId) => {
                            const category = project.categories.find((item) => item.id === categoryId)
                            if (!category) return null
                            return (
                              <span key={category.id} className="chip chip-sm" data-color={category.color}>
                                {category.letter}
                              </span>
                            )
                          })}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {suggestedElements.length > 0 ? (
                  <div className="elements-suggested-group">
                    <h3>{fill(copy.suggestedCount, { count: String(suggestedElements.length) })}</h3>
                    <ul className="element-list">
                      {suggestedElements.map((element) => (
                        <li key={element.id} className="element-row">
                          <label className="element-select-check">
                            <input
                              type="checkbox"
                              aria-label={`${copy.selectElement} ${elementLabel(element)}`}
                              checked={selectedIds.includes(element.id)}
                              onChange={() => toggleSelected(element.id)}
                            />
                            <span className="sr-only">{copy.selectElement}</span>
                          </label>
                          <button
                            type="button"
                            className="element-open-btn"
                            aria-pressed={profile?.id === element.id}
                            aria-label={`${copy.elementProfile} ${elementLabel(element)}`}
                            onClick={() => onProfile(element.id)}
                          >
                            {elementLabel(element)}
                          </button>
                          <span className="element-chip-group">
                            {element.categoryIds.map((categoryId) => {
                              const category = project.categories.find((item) => item.id === categoryId)
                              if (!category) return null
                              return (
                                <span key={category.id} className="chip chip-sm" data-color={category.color}>
                                  {category.letter}
                                </span>
                              )
                            })}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>

              {profile ? (
                <section className="element-profile ui-card" aria-label={copy.elementProfile}>
                  <h3 className="sr-only">{elementLabel(profile)}</h3>
                  <div className="ui-card-head">
                    <div className="ui-row-flex">
                      {profile.castId ? <span className="meta-pill">{profile.castId}</span> : null}
                      <label htmlFor={profileNameId} className="sr-only">
                        {copy.profileName}
                      </label>
                      <InlineInput
                        id={profileNameId}
                        key={`${profile.id}:name:${profile.name}`}
                        className="ui-inline-title-lg"
                        value={profile.name}
                        placeholder={copy.profileName}
                        onCommit={(raw) => {
                          const next = raw.trim()
                          if (!next || next === profile.name) return
                          onCommand({ type: 'update-element', elementId: profile.id, patch: { name: next } })
                        }}
                      />
                    </div>
                    <button type="button" className="btn-ghost" onClick={() => onProfile(null)}>
                      {copy.close}
                    </button>
                  </div>
                  <div className="ui-prop-item">
                    <label className="ui-prop-label" htmlFor={profileNotesId}>
                      {copy.elementNotes}
                    </label>
                    <InlineTextarea
                      id={profileNotesId}
                      key={`${profile.id}:notes:${profile.notes}`}
                      value={profile.notes}
                      placeholder={copy.elementNotes}
                      onCommit={(next) => {
                        if (next === profile.notes) return
                        onCommand({
                          type: 'update-element',
                          elementId: profile.id,
                          patch: { notes: next },
                        })
                      }}
                    />
                  </div>
                  <div className="ui-prop-grid">
                    <div className="ui-prop-item">
                      <div className="ui-row-between">
                        <label className="ui-prop-label" htmlFor={profileStatusId}>
                          {copy.prepStatusLabel}
                        </label>
                        <select
                          id={profileStatusId}
                          className="ui-select-pill"
                          value={effectivePrepStatus(profile)}
                          onChange={(event) =>
                            onCommand({
                              type: 'update-element',
                              elementId: profile.id,
                              patch: { prepStatus: event.target.value as PrepStatus },
                            })
                          }
                        >
                          {prepStatuses.map((status) => (
                            <option key={status} value={status}>
                              {prepStatusCopy[status]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <SegmentedControl
                        size="sm"
                        ariaLabel={`${copy.prepStatusLabel} options`}
                        value={effectivePrepStatus(profile)}
                        options={prepStatuses.map((status) => ({
                          value: status,
                          label: prepStatusCopy[status],
                        }))}
                        onChange={(next) =>
                          onCommand({
                            type: 'update-element',
                            elementId: profile.id,
                            patch: { prepStatus: next },
                          })
                        }
                      />
                    </div>
                    <div className="ui-prop-item">
                      <label className="ui-prop-label" htmlFor={profileVendorId}>
                        {copy.prepVendorLabel}
                      </label>
                      <InlineInput
                        id={profileVendorId}
                        list={profileVendorListId}
                        placeholder={copy.prepVendorPlaceholder}
                        key={`${profile.id}:vendor:${profile.vendor ?? ''}`}
                        value={profile.vendor ?? ''}
                        onCommit={(next) => updateProfileVendor(profile, next)}
                      />
                    </div>
                  </div>
                  <datalist id={profileVendorListId}>
                    {contacts.map((contact) => (
                      <option key={contact.id} value={contact.name} />
                    ))}
                  </datalist>
                  <div className="element-photo-box">
                    <span className="ui-prop-label">{copy.prepPhotoLabel}</span>
                    <div className="prep-card-photo ui-row-flex">
                      <label className="ui-avatar-drop" title={profile.photo ? copy.prepReplacePhoto : copy.prepUploadPhoto}>
                        <MediaThumb
                          hash={profile.photo}
                          alt={`${copy.prepPhotoLabel} — ${profile.name}`}
                          className="element-photo-preview"
                        />
                        <input
                          ref={profilePhotoInputRef}
                          type="file"
                          accept="image/*"
                          onChange={(event) => void onProfilePhotoSelected(profile, event)}
                        />
                      </label>
                      <button type="button" onClick={() => profilePhotoInputRef.current?.click()}>
                        {profile.photo ? copy.prepReplacePhoto : copy.prepUploadPhoto}
                      </button>
                      {profile.photo ? (
                        <button
                          type="button"
                          className="btn-ghost"
                          onClick={() =>
                            onCommand({
                              type: 'update-element',
                              elementId: profile.id,
                              patch: { photo: null },
                            })
                          }
                        >
                          {copy.prepRemovePhoto}
                        </button>
                      ) : null}
                    </div>
                  </div>
                  {project.script ? (
                    <div>
                      <button
                        type="button"
                        aria-expanded={tagAllOpenForId === profile.id}
                        onClick={() =>
                          setTagAllOpenForId((current) => (current === profile.id ? null : profile.id))
                        }
                      >
                        {copy.tagAllOccurrences}
                      </button>
                      {tagAllOpenForId === profile.id ? (
                        <TagAllPanel
                          key={profile.id}
                          project={project}
                          element={profile}
                          onCommand={onCommand}
                          onDone={(count) =>
                            setNotice(
                              fill(copy.tagAllDone, {
                                count: String(count),
                                name: profile.name,
                              }),
                            )
                          }
                          onClose={() => setTagAllOpenForId(null)}
                        />
                      ) : null}
                    </div>
                  ) : null}
                  <details className="ui-submenu-disclosure">
                    <summary>{copy.elementCategories}</summary>
                    <div className="ui-submenu-body choice-pill-grid">
                      {project.categories.map((category) => (
                        <label key={category.id} className="choice choice-pill">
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
                              onCommand({
                                type: 'update-element',
                                elementId: profile.id,
                                patch: { categoryIds: next },
                              })
                            }}
                          />
                          <span className="chip chip-sm" data-color={category.color}>
                            {category.letter}
                          </span>
                          {category.name}
                        </label>
                      ))}
                    </div>
                  </details>
                  <details className="ui-submenu-disclosure">
                    <summary>
                      <span>{copy.blackoutDates}</span>
                      {(profile.blackoutDates?.length ?? 0) > 0 ? (
                        <span className="meta-pill">{profile.blackoutDates?.length}</span>
                      ) : null}
                    </summary>
                    <div className="ui-submenu-body">
                      <div className="availability-row ui-quick-add">
                        <label htmlFor={blackoutDateId} className="ui-inline-label-muted">
                          {copy.blackoutDateInput}
                        </label>
                        <input
                          id={blackoutDateId}
                          type="date"
                          value={blackoutDraft}
                          onChange={(event) => {
                            const val = event.target.value
                            setBlackoutDraft(val)
                            if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
                              if (!(profile.blackoutDates ?? []).includes(val)) {
                                const next = [...new Set([...(profile.blackoutDates ?? []), val])].sort()
                                onCommand({
                                  type: 'update-element',
                                  elementId: profile.id,
                                  patch: { blackoutDates: next },
                                })
                              }
                            }
                          }}
                        />
                        <button
                          type="button"
                          disabled={!/^\d{4}-\d{2}-\d{2}$/.test(blackoutDraft)}
                          onClick={() => {
                            if (!/^\d{4}-\d{2}-\d{2}$/.test(blackoutDraft)) return
                            if (!(profile.blackoutDates ?? []).includes(blackoutDraft)) {
                              const next = [...new Set([...(profile.blackoutDates ?? []), blackoutDraft])].sort()
                              onCommand({
                                type: 'update-element',
                                elementId: profile.id,
                                patch: { blackoutDates: next },
                              })
                            }
                            setBlackoutDraft('')
                          }}
                        >
                          {copy.addBlackoutDate}
                        </button>
                      </div>
                      {(profile.blackoutDates?.length ?? 0) === 0 ? (
                        <p className="help">{copy.noBlackoutDates}</p>
                      ) : (
                        <ul className="date-pill-list">
                          {(profile.blackoutDates ?? []).map((date) => (
                            <li key={date} className="date-pill">
                              <span>{date}</span>
                              <button
                                type="button"
                                aria-label={fill(copy.removeBlackoutDate, { date })}
                                onClick={() => {
                                  const remaining = (profile.blackoutDates ?? []).filter((item) => item !== date)
                                  onCommand({
                                    type: 'update-element',
                                    elementId: profile.id,
                                    patch: { blackoutDates: remaining.length > 0 ? remaining : null },
                                  })
                                }}
                              >
                                ×
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </details>
                  {appearances.length > 0 ? (
                    <div className="element-appearances">
                      <h4>{copy.scenes}</h4>
                      <ul className="element-list">
                        {appearances.map((scene) => (
                          <li key={scene.id}>
                            <button type="button" className="btn-ghost" onClick={() => onSelectScene(scene.id)}>
                              {scene.omitted ? copy.omitted : scene.heading}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  <button
                    type="button"
                    className="btn-danger"
                    onClick={() => {
                      onCommand({ type: 'remove-element', elementId: profile.id })
                      onProfile(null)
                    }}
                  >
                    {copy.removeEverywhere}
                  </button>
                </section>
              ) : null}
            </div>
          )}

          {sectionMode === 'all' ? (
            <details className="ui-submenu-disclosure categories-disclosure">
              <summary>
                {copy.categoriesHeading} ({project.categories.length})
              </summary>
              <div className="ui-submenu-body">{categoryManager}</div>
            </details>
          ) : null}
        </>
      ) : null}
    </section>
  )
}

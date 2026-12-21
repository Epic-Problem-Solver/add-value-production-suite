import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import {
  newId,
  storyTagColors,
  type AtomicCommand,
  type Command,
  type FieldIdea,
  type Project,
  type StoryTag,
  type StoryTagColor,
} from '../model'
import { reviseScript } from '../model/tag'
import { exportSceneBoardPdf, type SceneBoardPdfMode } from '../pdf/scene-board'
import {
  formatEighths,
  reorderScenesInFountain,
  updateSceneSynopsisInFountain,
} from '../script/outline'
import { buildPreviewBlocks, parseEmphasis, type DialogueBlock } from '../script/preview'
import {
  BOARD_TEMPLATES,
  PARKING_LOT_SECTION_ID,
  addBoardSection,
  applyBoardTemplate,
  extractBoardModel,
  extractSceneSourceText,
  insertSceneInSection,
  moveSceneOnBoard,
  normalizeSceneHeading,
  removeBoardSection,
  renameBoardSection,
  type BoardCard,
  type BoardTemplateId,
} from '../script/scene-board'
import { SegmentedControl } from './controls'
import { copy } from './copy'
import {
  readSceneBoardPrefs,
  writeSceneBoardPrefs,
  type SceneBoardColorMode,
  type SceneBoardDensity,
  type SceneBoardFilterMode,
  type SceneBoardPrefs,
  type SceneBoardViewMode,
} from './editor-prefs'

const STORY_TAG_COLOR_LABELS: Record<StoryTagColor, string> = {
  amber: 'Amber',
  crimson: 'Crimson',
  cobalt: 'Cobalt',
  emerald: 'Emerald',
  violet: 'Violet',
  coral: 'Coral',
  teal: 'Teal',
  slate: 'Slate',
}

export function SceneBoard({
  project,
  fountain,
  locked,
  onOpenScene,
  onCommand,
}: {
  project: Project
  fountain: string
  locked: boolean
  onOpenScene: (charStart: number) => void
  onCommand: (command: Command) => void
}) {
  const [prefs, setPrefs] = useState<SceneBoardPrefs>(() => readSceneBoardPrefs())
  const [selectedTemplate, setSelectedTemplate] = useState<BoardTemplateId>('3-act')
  const [filterTagId, setFilterTagId] = useState('')
  const [filterCharacter, setFilterCharacter] = useState('')
  const [filterLocation, setFilterLocation] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [dragSceneIndex, setDragSceneIndex] = useState<number | null>(null)
  const [dropColumnId, setDropColumnId] = useState<string | null>(null)
  const [composerColumnId, setComposerColumnId] = useState<string | null>(null)
  const [addingSection, setAddingSection] = useState(false)
  const [newSectionTitle, setNewSectionTitle] = useState('')
  const [newSectionDepth, setNewSectionDepth] = useState<1 | 2>(1)
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null)
  const [editingSectionTitle, setEditingSectionTitle] = useState('')
  const [tagsOpen, setTagsOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportStatus, setExportStatus] = useState('')
  const [previewSceneIndex, setPreviewSceneIndex] = useState<number | null>(null)

  const templateSelectId = useId()
  const tagFilterId = useId()
  const charFilterId = useId()
  const locFilterId = useId()
  const searchInputId = useId()

  const board = useMemo(() => extractBoardModel(project, fountain), [project, fountain])
  const storyTags = useMemo(() => project.storyTags ?? [], [project.storyTags])
  const tagById = useMemo(() => new Map(storyTags.map((tag) => [tag.id, tag])), [storyTags])
  const ideas = useMemo(() => project.ideas ?? [], [project.ideas])

  function updatePrefs(patch: Partial<SceneBoardPrefs>) {
    setPrefs((prev) => writeSceneBoardPrefs({ ...prev, ...patch }))
  }

  function applyFountainChange(nextFountain: string) {
    if (locked || !project.script || nextFountain === project.script.fountain) return
    const revised = reviseScript(project, nextFountain)
    onCommand({ type: 'set-script', script: revised.script, scenes: revised.scenes })
  }

  function handleApplyTemplate(templateId: BoardTemplateId) {
    setSelectedTemplate(templateId)
    if (locked || templateId === 'custom') return
    const next = applyBoardTemplate(fountain, templateId)
    if (next !== fountain) {
      applyFountainChange(next)
    }
    if (prefs.view !== 'board') {
      updatePrefs({ view: 'board' })
    }
  }

  function handleAddSectionSubmit() {
    if (locked) return
    const clean = newSectionTitle.trim()
    if (!clean) return
    applyFountainChange(addBoardSection(fountain, clean, newSectionDepth))
    setNewSectionTitle('')
    setAddingSection(false)
    if (prefs.view !== 'board') {
      updatePrefs({ view: 'board' })
    }
  }

  function handleCreateScene(
    targetSectionId: string,
    payload: {
      heading: string
      synopsis: string
      tagIds: string[]
      ideaId?: string
    },
  ) {
    if (locked || !project.script) return
    const normalizedHeading = normalizeSceneHeading(payload.heading)
    const nextFountain = insertSceneInSection(fountain, targetSectionId, {
      heading: normalizedHeading,
      synopsis: payload.synopsis,
    })
    if (nextFountain === project.script.fountain) return

    const existingIds = new Set(project.scenes.map((scene) => scene.id))
    const revised = reviseScript(project, nextFountain)
    const createdScene = revised.scenes.find((scene) => !existingIds.has(scene.id))

    const scenesWithTags =
      createdScene && payload.tagIds.length > 0
        ? revised.scenes.map((scene) =>
            scene.id === createdScene.id ? { ...scene, storyTagIds: [...payload.tagIds] } : scene,
          )
        : revised.scenes

    const commands: AtomicCommand[] = [
      { type: 'set-script', script: revised.script, scenes: scenesWithTags },
    ]
    if (createdScene && payload.ideaId) {
      commands.push({
        type: 'update-idea',
        ideaId: payload.ideaId,
        patch: { sceneId: createdScene.id },
      })
    }
    if (commands.length === 1) {
      onCommand(commands[0]!)
    } else {
      onCommand({ type: 'batch', commands })
    }
    setComposerColumnId(null)
  }

  function handleToggleCardTag(card: BoardCard, tagId: string) {
    if (locked || !card.sceneId) return
    const has = card.storyTagIds.includes(tagId)
    const next = has
      ? card.storyTagIds.filter((id) => id !== tagId)
      : [...card.storyTagIds, tagId]
    onCommand({
      type: 'update-scene',
      sceneId: card.sceneId,
      patch: { storyTagIds: next },
    })
  }

  async function handleExportPdf(mode: SceneBoardPdfMode) {
    setExportOpen(false)
    setExportStatus('Generating PDF...')
    try {
      const result = await exportSceneBoardPdf(project, fountain, mode)
      setExportStatus(result === 'saved' ? 'PDF saved.' : '')
    } catch (error) {
      setExportStatus(error instanceof Error ? error.message : 'PDF export failed.')
    }
  }

  const hasActiveFilters = Boolean(
    filterTagId || filterCharacter || filterLocation || searchQuery.trim(),
  )

  function cardMatchesFilter(card: BoardCard): boolean {
    if (filterTagId && !card.storyTagIds.includes(filterTagId)) return false
    if (filterCharacter && !card.characters.includes(filterCharacter)) return false
    if (filterLocation && card.outline.set.trim() !== filterLocation) return false
    const q = searchQuery.trim().toLowerCase()
    if (q) {
      const hay = `${card.outline.number} ${card.outline.heading} ${card.outline.synopsis} ${card.characters.join(' ')}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  }

  function visibleCardsFor(cards: readonly BoardCard[]): Array<{ card: BoardCard; matched: boolean }> {
    const annotated = cards.map((card) => ({
      card,
      matched: hasActiveFilters ? cardMatchesFilter(card) : true,
    }))
    if (hasActiveFilters && prefs.filterMode === 'filter') {
      return annotated.filter((entry) => entry.matched)
    }
    return annotated
  }

  const activePreviewCard =
    previewSceneIndex !== null
      ? board.allCards.find((card) => card.outline.index === previewSceneIndex) ?? null
      : null

  const allTargetColumns: ReadonlyArray<{ id: string; title: string }> = useMemo(
    () => [
      ...board.columns.map((col) => ({ id: col.id, title: col.title })),
      { id: PARKING_LOT_SECTION_ID, title: board.parkingColumn.title },
    ],
    [board.columns, board.parkingColumn.title],
  )

  const flatCards = visibleCardsFor(board.allCards)

  return (
    <div id="panel-cards" role="tabpanel" aria-labelledby="tab-cards" className="beat-cards-pane scene-board">
      {/* Top Toolbar */}
      <div className="scene-board-toolbar" role="toolbar" aria-label="Scene board controls">
        <div className="scene-board-toolbar-group">
          <SegmentedControl<SceneBoardViewMode>
            size="sm"
            value={prefs.view}
            ariaLabel={copy.sceneBoardViewLabel}
            options={[
              { value: 'grid', label: copy.sceneBoardViewGrid },
              { value: 'board', label: copy.sceneBoardViewColumns },
            ]}
            onChange={(view) => updatePrefs({ view })}
          />

          <div className="scene-board-template-ctl">
            <label className="sr-only" htmlFor={templateSelectId}>
              {copy.sceneBoardTemplateLabel}
            </label>
            <select
              id={templateSelectId}
              className="ui-select-pill"
              aria-label={copy.sceneBoardTemplateLabel}
              disabled={locked}
              value={selectedTemplate}
              onChange={(event) => {
                const nextId = event.target.value as BoardTemplateId
                setSelectedTemplate(nextId)
              }}
            >
              {BOARD_TEMPLATES.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.label}
                </option>
              ))}
            </select>
            {!locked && selectedTemplate !== 'custom' ? (
              <button
                type="button"
                className="scene-board-btn"
                onClick={() => handleApplyTemplate(selectedTemplate)}
              >
                {copy.sceneBoardApplyTemplate}
              </button>
            ) : null}
          </div>

          {!locked ? (
            <button
              type="button"
              className="scene-board-btn"
              onClick={() => setAddingSection((open) => !open)}
            >
              {copy.sceneBoardAddSection}
            </button>
          ) : null}
        </div>

        <div className="scene-board-toolbar-group">
          <SegmentedControl<SceneBoardColorMode>
            size="sm"
            value={prefs.colorMode}
            ariaLabel={copy.sceneBoardColorLabel}
            options={[
              { value: 'int-ext', label: copy.sceneBoardColorIntExt },
              { value: 'story-tag', label: copy.sceneBoardColorTag },
            ]}
            onChange={(colorMode) => updatePrefs({ colorMode })}
          />

          <SegmentedControl<SceneBoardDensity>
            size="sm"
            value={prefs.density}
            ariaLabel={copy.sceneBoardDensityLabel}
            options={[
              { value: 'compact', label: copy.sceneBoardDensityCompact },
              { value: 'detailed', label: copy.sceneBoardDensityDetailed },
            ]}
            onChange={(density) => updatePrefs({ density })}
          />

          <div className="scene-board-popover-anchor">
            <button
              type="button"
              className="scene-board-btn"
              aria-expanded={tagsOpen}
              onClick={() => {
                setTagsOpen((open) => !open)
                setExportOpen(false)
              }}
            >
              {`${copy.sceneBoardManageTags} (${storyTags.length})`}
            </button>
            {tagsOpen ? (
              <StoryTagsPopover
                storyTags={storyTags}
                locked={locked}
                onCommand={onCommand}
                onClose={() => setTagsOpen(false)}
              />
            ) : null}
          </div>

          <div className="scene-board-popover-anchor">
            <button
              type="button"
              className="scene-board-btn"
              aria-expanded={exportOpen}
              onClick={() => {
                setExportOpen((open) => !open)
                setTagsOpen(false)
              }}
            >
              {copy.sceneBoardExportPdf}
            </button>
            {exportOpen ? (
              <div className="scene-board-popover" role="menu" aria-label={copy.sceneBoardExportPdf}>
                <button
                  type="button"
                  role="menuitem"
                  className="scene-board-menu-item"
                  onClick={() => void handleExportPdf('outline')}
                >
                  {copy.sceneBoardExportOutlinePdf}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="scene-board-menu-item"
                  onClick={() => void handleExportPdf('cards')}
                >
                  {copy.sceneBoardExportCardsPdf}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {exportStatus ? (
        <p className="scene-board-status" role="status">
          {exportStatus}
        </p>
      ) : null}

      {/* Inline Add Section Form */}
      {addingSection && !locked ? (
        <form
          className="scene-board-add-section-form"
          onSubmit={(event) => {
            event.preventDefault()
            handleAddSectionSubmit()
          }}
        >
          <select
            className="ui-select-pill"
            aria-label="Section level"
            value={String(newSectionDepth)}
            onChange={(event) => setNewSectionDepth(event.target.value === '2' ? 2 : 1)}
          >
            <option value="1"># Act</option>
            <option value="2">## Sequence</option>
          </select>
          <input
            type="text"
            className="scene-board-input"
            aria-label={copy.sceneBoardSectionPlaceholder}
            placeholder={copy.sceneBoardSectionPlaceholder}
            value={newSectionTitle}
            onChange={(event) => setNewSectionTitle(event.target.value)}
            autoFocus
          />
          <button type="submit" className="primary">
            Add
          </button>
          <button type="button" onClick={() => setAddingSection(false)}>
            Cancel
          </button>
        </form>
      ) : null}

      {/* Filter & Highlight Bar */}
      <div className="scene-board-filters" role="region" aria-label="Scene filters">
        <label className="sr-only" htmlFor={searchInputId}>
          {copy.sceneBoardSearchPlaceholder}
        </label>
        <input
          id={searchInputId}
          type="search"
          className="scene-board-search"
          placeholder={copy.sceneBoardSearchPlaceholder}
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
        />

        <label className="sr-only" htmlFor={tagFilterId}>
          {copy.sceneBoardFilterTag}
        </label>
        <select
          id={tagFilterId}
          className="ui-select-pill"
          aria-label={copy.sceneBoardFilterTag}
          value={filterTagId}
          onChange={(event) => setFilterTagId(event.target.value)}
        >
          <option value="">All tags</option>
          {storyTags.map((tag) => (
            <option key={tag.id} value={tag.id}>
              {tag.name}
            </option>
          ))}
        </select>

        <label className="sr-only" htmlFor={charFilterId}>
          {copy.sceneBoardFilterCharacter}
        </label>
        <select
          id={charFilterId}
          className="ui-select-pill"
          aria-label={copy.sceneBoardFilterCharacter}
          value={filterCharacter}
          onChange={(event) => setFilterCharacter(event.target.value)}
        >
          <option value="">All characters</option>
          {board.allCharacters.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>

        <label className="sr-only" htmlFor={locFilterId}>
          {copy.sceneBoardFilterLocation}
        </label>
        <select
          id={locFilterId}
          className="ui-select-pill"
          aria-label={copy.sceneBoardFilterLocation}
          value={filterLocation}
          onChange={(event) => setFilterLocation(event.target.value)}
        >
          <option value="">All locations</option>
          {board.allLocations.map((loc) => (
            <option key={loc} value={loc}>
              {loc}
            </option>
          ))}
        </select>

        <SegmentedControl<SceneBoardFilterMode>
          size="sm"
          value={prefs.filterMode}
          ariaLabel={copy.sceneBoardFilterModeLabel}
          options={[
            { value: 'filter', label: copy.sceneBoardFilterHide },
            { value: 'dim', label: copy.sceneBoardFilterDim },
          ]}
          onChange={(filterMode) => updatePrefs({ filterMode })}
        />

        {hasActiveFilters ? (
          <button
            type="button"
            className="scene-board-btn"
            onClick={() => {
              setFilterTagId('')
              setFilterCharacter('')
              setFilterLocation('')
              setSearchQuery('')
            }}
          >
            {copy.sceneBoardClearFilters}
          </button>
        ) : null}

        {prefs.view === 'grid' && !locked ? (
          <button
            type="button"
            className="scene-board-btn scene-board-add-inline-btn"
            onClick={() =>
              setComposerColumnId((cur) =>
                cur === PARKING_LOT_SECTION_ID ? null : PARKING_LOT_SECTION_ID,
              )
            }
          >
            {copy.sceneBoardAddScene}
          </button>
        ) : null}
      </div>

      {/* Live Act Pacing Bar */}
      <div className="scene-board-pacing" role="region" aria-label={copy.sceneBoardPacingLabel}>
        <div className="scene-board-pacing-head">
          <span className="scene-board-pacing-totals">
            {`${board.pacing.totalActiveScenes} ${board.pacing.totalActiveScenes === 1 ? 'scene' : 'scenes'} · ${board.pacing.totalActivePagesFormatted} pg`}
            {board.hasSections && board.pacing.parkingScenes > 0
              ? ` · ${board.pacing.parkingScenes} parked`
              : ''}
          </span>
          {!board.hasSections && prefs.view === 'board' ? (
            <span className="scene-board-pacing-hint">
              Apply a structure template or add # Act headers to track act pacing.
            </span>
          ) : null}
        </div>
        {board.pacing.segments.length > 0 ? (
          <div className="scene-board-pacing-track" data-testid="scene-board-pacing-bar">
            {board.pacing.segments.map((seg, idx) => (
              <div
                key={seg.columnId}
                className="scene-board-pacing-seg"
                data-seg-idx={String(idx % 6)}
                style={{ flexGrow: Math.max(1, seg.eighths) }}
                title={`${seg.title}: ${seg.sceneCount} scenes · ${seg.formattedPages} pg (${seg.percent}%)`}
              >
                <span className="scene-board-pacing-seg-title">{seg.title}</span>
                <span className="scene-board-pacing-seg-meta">
                  {`${seg.formattedPages} pg · ${seg.percent}%`}
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {/* Main Workspace: Flat Grid OR Act/Sequence Column Board */}
      <div className="scene-board-body" data-has-preview={activePreviewCard ? 'true' : 'false'}>
        <div className="scene-board-canvas">
          {prefs.view === 'grid' ? (
            <>
              {composerColumnId !== null && !locked ? (
                <SceneComposer
                  sectionTitle={
                    allTargetColumns.find((c) => c.id === composerColumnId)?.title ?? 'Script'
                  }
                  storyTags={storyTags}
                  ideas={ideas}
                  onCancel={() => setComposerColumnId(null)}
                  onCreate={(payload) => handleCreateScene(composerColumnId, payload)}
                />
              ) : null}
              {board.allCards.length === 0 ? (
                <p className="scene-board-empty">{copy.cardsEmpty}</p>
              ) : flatCards.length === 0 ? (
                <p className="scene-board-empty">No scenes match the active filters.</p>
              ) : (
                <ol
                  className="beat-cards-grid"
                  data-density={prefs.density}
                >
                  {flatCards.map(({ card, matched }) => (
                    <SceneCardItem
                      key={`${card.outline.index}-${card.outline.heading}`}
                      card={card}
                      totalScenes={board.allCards.length}
                      locked={locked}
                      density={prefs.density}
                      colorMode={prefs.colorMode}
                      matchState={
                        !hasActiveFilters ? 'normal' : matched ? 'highlight' : 'dim'
                      }
                      showSectionBadge={board.hasSections}
                      storyTags={storyTags}
                      tagById={tagById}
                      targetColumns={allTargetColumns}
                      onDragStart={() => setDragSceneIndex(card.outline.index)}
                      onDragEnd={() => {
                        setDragSceneIndex(null)
                        setDropColumnId(null)
                      }}
                      onDropOnCard={() => {
                        if (dragSceneIndex !== null && dragSceneIndex !== card.outline.index) {
                          applyFountainChange(
                            reorderScenesInFountain(fountain, dragSceneIndex, card.outline.index),
                          )
                        }
                        setDragSceneIndex(null)
                      }}
                      onUpdateSynopsis={(next) =>
                        applyFountainChange(
                          updateSceneSynopsisInFountain(fountain, card.outline.index, next),
                        )
                      }
                      onOpenScene={() => onOpenScene(card.outline.charStart)}
                      onPreviewScene={() => setPreviewSceneIndex(card.outline.index)}
                      onMoveEarlier={() =>
                        applyFountainChange(
                          reorderScenesInFountain(
                            fountain,
                            card.outline.index,
                            card.outline.index - 1,
                          ),
                        )
                      }
                      onMoveLater={() =>
                        applyFountainChange(
                          reorderScenesInFountain(
                            fountain,
                            card.outline.index,
                            card.outline.index + 1,
                          ),
                        )
                      }
                      onMoveToColumn={(targetColId) =>
                        applyFountainChange(
                          moveSceneOnBoard(fountain, card.outline.index, targetColId),
                        )
                      }
                      onToggleTag={(tagId) => handleToggleCardTag(card, tagId)}
                    />
                  ))}
                </ol>
              )}
            </>
          ) : (
            <div className="scene-board-columns" data-testid="scene-board-columns">
              {[...board.columns, board.parkingColumn].map((col) => {
                const colCards = visibleCardsFor(col.cards)
                const isEditing = editingSectionId === col.id
                return (
                  <section
                    key={col.id}
                    className="scene-board-column"
                    data-parking={col.isParkingLot ? 'true' : 'false'}
                    data-depth={String(col.depth)}
                    data-drop-active={dropColumnId === col.id ? 'true' : 'false'}
                    aria-label={col.title}
                    onDragOver={(event) => {
                      if (locked || dragSceneIndex === null) return
                      event.preventDefault()
                      if (dropColumnId !== col.id) setDropColumnId(col.id)
                    }}
                    onDragLeave={(event) => {
                      if (
                        event.currentTarget.contains(event.relatedTarget as Node | null)
                      ) {
                        return
                      }
                      if (dropColumnId === col.id) setDropColumnId(null)
                    }}
                    onDrop={(event) => {
                      event.preventDefault()
                      if (dragSceneIndex !== null && !locked) {
                        applyFountainChange(
                          moveSceneOnBoard(fountain, dragSceneIndex, col.id),
                        )
                      }
                      setDragSceneIndex(null)
                      setDropColumnId(null)
                    }}
                  >
                    <header className="scene-board-col-header">
                      <div className="scene-board-col-title-row">
                        {isEditing && !col.isParkingLot && !locked ? (
                          <form
                            className="scene-board-col-rename"
                            onSubmit={(event) => {
                              event.preventDefault()
                              applyFountainChange(
                                renameBoardSection(fountain, col.id, editingSectionTitle),
                              )
                              setEditingSectionId(null)
                            }}
                          >
                            <input
                              type="text"
                              className="scene-board-input"
                              aria-label="Rename section"
                              value={editingSectionTitle}
                              onChange={(event) => setEditingSectionTitle(event.target.value)}
                              autoFocus
                            />
                            <button type="submit" className="scene-board-mini-btn">
                              Save
                            </button>
                          </form>
                        ) : (
                          <>
                            <h3 className="scene-board-col-title">
                              {col.depth === 2 && !col.isParkingLot ? (
                                <span className="scene-board-seq-badge">SEQ</span>
                              ) : null}
                              {col.title}
                            </h3>
                            {!col.isParkingLot && !locked ? (
                              <div className="scene-board-col-head-actions">
                                <button
                                  type="button"
                                  className="scene-board-mini-btn"
                                  aria-label={`Rename ${col.title}`}
                                  onClick={() => {
                                    setEditingSectionId(col.id)
                                    setEditingSectionTitle(col.title)
                                  }}
                                >
                                  Rename
                                </button>
                                <button
                                  type="button"
                                  className="scene-board-mini-btn"
                                  aria-label={`Remove section ${col.title}`}
                                  onClick={() =>
                                    applyFountainChange(removeBoardSection(fountain, col.id))
                                  }
                                >
                                  ×
                                </button>
                              </div>
                            ) : null}
                          </>
                        )}
                      </div>
                      <div className="scene-board-col-stats">
                        <span>{`${col.sceneCount} ${col.sceneCount === 1 ? 'scene' : 'scenes'}`}</span>
                        <span>{`${col.formattedPages} pg`}</span>
                        {!col.isParkingLot ? <span>{`${col.percent}%`}</span> : null}
                      </div>
                      {col.isParkingLot && board.hasSections ? (
                        <p className="scene-board-col-hint">{copy.sceneBoardParkingLotHint}</p>
                      ) : null}
                    </header>

                    <ol className="scene-board-col-list" data-density={prefs.density}>
                      {colCards.length === 0 ? (
                        <li className="scene-board-col-empty">
                          {hasActiveFilters
                            ? 'No matching scenes'
                            : 'Drop scenes here or add a new beat.'}
                        </li>
                      ) : (
                        colCards.map(({ card, matched }, posInCol) => (
                          <SceneCardItem
                            key={`${card.outline.index}-${card.outline.heading}`}
                            card={card}
                            totalScenes={board.allCards.length}
                            locked={locked}
                            density={prefs.density}
                            colorMode={prefs.colorMode}
                            matchState={
                              !hasActiveFilters ? 'normal' : matched ? 'highlight' : 'dim'
                            }
                            showSectionBadge={false}
                            storyTags={storyTags}
                            tagById={tagById}
                            targetColumns={allTargetColumns}
                            onDragStart={() => setDragSceneIndex(card.outline.index)}
                            onDragEnd={() => {
                              setDragSceneIndex(null)
                              setDropColumnId(null)
                            }}
                            onDropOnCard={() => {
                              if (dragSceneIndex !== null && dragSceneIndex !== card.outline.index) {
                                applyFountainChange(
                                  moveSceneOnBoard(fountain, dragSceneIndex, col.id, posInCol),
                                )
                              }
                              setDragSceneIndex(null)
                              setDropColumnId(null)
                            }}
                            onUpdateSynopsis={(next) =>
                              applyFountainChange(
                                updateSceneSynopsisInFountain(fountain, card.outline.index, next),
                              )
                            }
                            onOpenScene={() => onOpenScene(card.outline.charStart)}
                            onPreviewScene={() => setPreviewSceneIndex(card.outline.index)}
                            onMoveEarlier={() =>
                              applyFountainChange(
                                reorderScenesInFountain(
                                  fountain,
                                  card.outline.index,
                                  card.outline.index - 1,
                                ),
                              )
                            }
                            onMoveLater={() =>
                              applyFountainChange(
                                reorderScenesInFountain(
                                  fountain,
                                  card.outline.index,
                                  card.outline.index + 1,
                                ),
                              )
                            }
                            onMoveToColumn={(targetColId) =>
                              applyFountainChange(
                                moveSceneOnBoard(fountain, card.outline.index, targetColId),
                              )
                            }
                            onToggleTag={(tagId) => handleToggleCardTag(card, tagId)}
                          />
                        ))
                      )}
                    </ol>

                    {!locked ? (
                      <div className="scene-board-col-footer">
                        {composerColumnId === col.id ? (
                          <SceneComposer
                            sectionTitle={col.title}
                            storyTags={storyTags}
                            ideas={ideas}
                            onCancel={() => setComposerColumnId(null)}
                            onCreate={(payload) => handleCreateScene(col.id, payload)}
                          />
                        ) : (
                          <button
                            type="button"
                            className="scene-board-add-btn"
                            onClick={() => setComposerColumnId(col.id)}
                          >
                            {copy.sceneBoardAddScene}
                          </button>
                        )}
                      </div>
                    ) : null}
                  </section>
                )
              })}
            </div>
          )}
        </div>

        {/* Quick Scene Preview Slide-Over */}
        {activePreviewCard ? (
          <ScenePreviewDrawer
            card={activePreviewCard}
            fountain={fountain}
            locked={locked}
            storyTags={storyTags}
            onClose={() => setPreviewSceneIndex(null)}
            onOpenScene={() => onOpenScene(activePreviewCard.outline.charStart)}
            onUpdateSynopsis={(next) =>
              applyFountainChange(
                updateSceneSynopsisInFountain(fountain, activePreviewCard.outline.index, next),
              )
            }
            onToggleTag={(tagId) => handleToggleCardTag(activePreviewCard, tagId)}
          />
        ) : null}
      </div>
    </div>
  )
}

function SceneCardItem({
  card,
  totalScenes,
  locked,
  density,
  colorMode,
  matchState,
  showSectionBadge,
  storyTags,
  tagById,
  targetColumns,
  onDragStart,
  onDragEnd,
  onDropOnCard,
  onUpdateSynopsis,
  onOpenScene,
  onPreviewScene,
  onMoveEarlier,
  onMoveLater,
  onMoveToColumn,
  onToggleTag,
}: {
  card: BoardCard
  totalScenes: number
  locked: boolean
  density: SceneBoardDensity
  colorMode: SceneBoardColorMode
  matchState: 'normal' | 'highlight' | 'dim'
  showSectionBadge: boolean
  storyTags: readonly StoryTag[]
  tagById: Map<string, StoryTag>
  targetColumns: ReadonlyArray<{ id: string; title: string }>
  onDragStart: () => void
  onDragEnd: () => void
  onDropOnCard: () => void
  onUpdateSynopsis: (next: string) => void
  onOpenScene: () => void
  onPreviewScene: () => void
  onMoveEarlier: () => void
  onMoveLater: () => void
  onMoveToColumn: (columnId: string) => void
  onToggleTag: (tagId: string) => void
}) {
  const [tagPickerOpen, setTagPickerOpen] = useState(false)
  const { outline } = card
  const assignedTags = card.storyTagIds
    .map((id) => tagById.get(id))
    .filter((tag): tag is StoryTag => Boolean(tag))
  const primaryTag = assignedTags[0]

  const headerProps =
    colorMode === 'story-tag'
      ? { 'data-story-tag': primaryTag?.color ?? 'none' }
      : { 'data-paper': paperTone(outline.intExt, outline.timeOfDay) }

  return (
    <li
      className="beat-card"
      data-density={density}
      data-match={matchState}
      data-omitted={card.omitted ? 'true' : undefined}
      draggable={!locked}
      onDragStart={(event) => {
        event.stopPropagation()
        onDragStart()
      }}
      onDragOver={(event) => {
        if (!locked) {
          event.preventDefault()
          event.stopPropagation()
        }
      }}
      onDrop={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onDropOnCard()
      }}
      onDragEnd={onDragEnd}
    >
      <div className="beat-card-header" {...headerProps}>
        <span className="beat-card-num">
          {`Scene ${outline.number}`}
          {card.omitted ? ' · OMIT' : ''}
        </span>
        <span className="beat-card-len">
          {`p.${outline.pageStart} · ${formatEighths(outline.eighths)} pg`}
        </span>
      </div>

      <div className="beat-card-heading-row">
        <p className="beat-card-heading">{outline.heading}</p>
        {showSectionBadge ? (
          <span className="beat-card-section-badge">{card.sectionTitle}</span>
        ) : null}
      </div>

      {density === 'compact' ? (
        <div className="beat-card-compact-body">
          {outline.synopsis ? (
            <p className="beat-card-synopsis-snippet">{outline.synopsis}</p>
          ) : null}
          {assignedTags.length > 0 ? (
            <div className="beat-card-tag-dots" aria-label="Story tags">
              {assignedTags.map((tag) => (
                <span
                  key={tag.id}
                  className="story-tag-chip story-tag-chip-sm"
                  data-story-tag={tag.color}
                >
                  {tag.name}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <>
          <label className="beat-card-synopsis">
            <span className="sr-only">{copy.beatSynopsisLabel}</span>
            <textarea
              key={`${outline.index}-${outline.synopsis}`}
              className="ui-inline-textarea"
              rows={3}
              readOnly={locked}
              defaultValue={outline.synopsis}
              placeholder="Write beat summary (saved as = synopsis in Fountain)..."
              onBlur={(event) => {
                const next = event.target.value
                if (next.trim() === outline.synopsis.trim()) return
                onUpdateSynopsis(next)
              }}
            />
          </label>

          {/* Metadata strip: characters, notes, and story tags */}
          <div className="beat-card-meta">
            {card.characters.length > 0 ? (
              <div className="beat-card-chars" aria-label="Characters in scene">
                {card.characters.slice(0, 4).map((name) => (
                  <span key={name} className="beat-card-char-pill">
                    {name}
                  </span>
                ))}
                {card.characters.length > 4 ? (
                  <span className="beat-card-char-pill">{`+${card.characters.length - 4}`}</span>
                ) : null}
              </div>
            ) : null}

            {outline.noteCount > 0 ? (
              <span className="beat-card-note-badge">
                {`${outline.noteCount} ${outline.noteCount === 1 ? 'note' : 'notes'}`}
              </span>
            ) : null}
          </div>

          <div className="beat-card-tags-row">
            {assignedTags.map((tag) => (
              <span key={tag.id} className="story-tag-chip" data-story-tag={tag.color}>
                {tag.name}
                {!locked && card.sceneId ? (
                  <button
                    type="button"
                    className="story-tag-chip-remove"
                    aria-label={`Remove tag ${tag.name} from Scene ${outline.number}`}
                    onClick={() => onToggleTag(tag.id)}
                  >
                    ×
                  </button>
                ) : null}
              </span>
            ))}
            {!locked && card.sceneId && storyTags.length > 0 ? (
              <button
                type="button"
                className="scene-board-mini-btn"
                aria-expanded={tagPickerOpen}
                onClick={() => setTagPickerOpen((open) => !open)}
              >
                + Tag
              </button>
            ) : null}
          </div>

          {tagPickerOpen && !locked && card.sceneId ? (
            <div className="beat-card-tag-picker" role="group" aria-label={`Assign tags to Scene ${outline.number}`}>
              {storyTags.map((tag) => {
                const active = card.storyTagIds.includes(tag.id)
                return (
                  <button
                    key={tag.id}
                    type="button"
                    className="story-tag-chip"
                    data-story-tag={tag.color}
                    data-selected={active ? 'true' : 'false'}
                    aria-pressed={active}
                    onClick={() => onToggleTag(tag.id)}
                  >
                    {active ? '✓ ' : ''}
                    {tag.name}
                  </button>
                )
              })}
            </div>
          ) : null}
        </>
      )}

      <div className="beat-card-actions">
        <button type="button" onClick={onPreviewScene}>
          {copy.sceneBoardPreviewScene}
        </button>
        <button type="button" onClick={onOpenScene}>
          {copy.openSceneInEditor}
        </button>
        {!locked && totalScenes > 1 && density === 'detailed' ? (
          <>
            <button
              type="button"
              disabled={outline.index === 0}
              aria-label={`${copy.moveSceneEarlier}: ${outline.heading}`}
              onClick={onMoveEarlier}
            >
              {copy.moveSceneEarlier}
            </button>
            <button
              type="button"
              disabled={outline.index === totalScenes - 1}
              aria-label={`${copy.moveSceneLater}: ${outline.heading}`}
              onClick={onMoveLater}
            >
              {copy.moveSceneLater}
            </button>
          </>
        ) : null}
        {!locked && targetColumns.length > 1 && density === 'detailed' ? (
          <select
            className="scene-board-move-select"
            aria-label={`${copy.sceneBoardMoveToColumn}: ${outline.heading}`}
            value={card.sectionId}
            onChange={(event) => {
              const target = event.target.value
              if (target && target !== card.sectionId) onMoveToColumn(target)
            }}
          >
            {targetColumns.map((col) => (
              <option key={col.id} value={col.id}>
                {col.title}
              </option>
            ))}
          </select>
        ) : null}
      </div>
    </li>
  )
}

function SceneComposer({
  sectionTitle,
  storyTags,
  ideas,
  onCancel,
  onCreate,
}: {
  sectionTitle: string
  storyTags: readonly StoryTag[]
  ideas: readonly FieldIdea[]
  onCancel: () => void
  onCreate: (payload: {
    heading: string
    synopsis: string
    tagIds: string[]
    ideaId?: string
  }) => void
}) {
  const [heading, setHeading] = useState('')
  const [synopsis, setSynopsis] = useState('')
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [showIdeas, setShowIdeas] = useState(false)
  const [linkedIdeaId, setLinkedIdeaId] = useState<string | undefined>(undefined)
  const headingId = useId()
  const synId = useId()

  const sortedIdeas = useMemo(() => {
    return [...ideas].sort((a, b) => {
      const aLinked = a.sceneId ? 1 : 0
      const bLinked = b.sceneId ? 1 : 0
      return aLinked - bLinked
    })
  }, [ideas])

  function applyIdea(idea: FieldIdea) {
    setHeading(normalizeSceneHeading(idea.title))
    setSynopsis(idea.text)
    setLinkedIdeaId(idea.id)
    setShowIdeas(false)
  }

  return (
    <form
      className="scene-board-composer"
      aria-label={`Add scene to ${sectionTitle}`}
      onSubmit={(event) => {
        event.preventDefault()
        if (!heading.trim()) return
        onCreate({
          heading,
          synopsis,
          tagIds: selectedTags,
          ...(linkedIdeaId ? { ideaId: linkedIdeaId } : {}),
        })
      }}
    >
      <div className="scene-board-composer-head">
        <strong>{`New scene in ${sectionTitle}`}</strong>
        {ideas.length > 0 ? (
          <button
            type="button"
            className="scene-board-mini-btn"
            aria-expanded={showIdeas}
            onClick={() => setShowIdeas((open) => !open)}
          >
            {copy.sceneBoardFromIdeas}
          </button>
        ) : null}
      </div>

      {showIdeas && sortedIdeas.length > 0 ? (
        <ul className="scene-board-ideas-list" aria-label={copy.sceneBoardFromIdeas}>
          {sortedIdeas.map((idea) => (
            <li key={idea.id}>
              <button
                type="button"
                className="scene-board-idea-option"
                onClick={() => applyIdea(idea)}
              >
                <span className="scene-board-idea-title">
                  {idea.title}
                  {idea.sceneId ? ' (linked)' : ''}
                </span>
                {idea.text ? (
                  <span className="scene-board-idea-preview">{idea.text.slice(0, 80)}</span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <label className="scene-board-field" htmlFor={headingId}>
        <span>Scene heading</span>
        <input
          id={headingId}
          type="text"
          className="scene-board-input"
          placeholder="INT. COFFEE SHOP - DAY"
          value={heading}
          onChange={(event) => setHeading(event.target.value)}
          autoFocus
        />
      </label>

      <label className="scene-board-field" htmlFor={synId}>
        <span>{copy.beatSynopsisLabel}</span>
        <textarea
          id={synId}
          className="ui-inline-textarea"
          rows={2}
          placeholder="What happens in this beat?"
          value={synopsis}
          onChange={(event) => setSynopsis(event.target.value)}
        />
      </label>

      {storyTags.length > 0 ? (
        <div className="scene-board-composer-tags" role="group" aria-label="Optional story tags">
          {storyTags.map((tag) => {
            const active = selectedTags.includes(tag.id)
            return (
              <button
                key={tag.id}
                type="button"
                className="story-tag-chip"
                data-story-tag={tag.color}
                data-selected={active ? 'true' : 'false'}
                aria-pressed={active}
                onClick={() =>
                  setSelectedTags((prev) =>
                    prev.includes(tag.id)
                      ? prev.filter((id) => id !== tag.id)
                      : [...prev, tag.id],
                  )
                }
              >
                {active ? '✓ ' : ''}
                {tag.name}
              </button>
            )
          })}
        </div>
      ) : null}

      <div className="scene-board-composer-actions">
        <button type="submit" className="primary" disabled={!heading.trim()}>
          Add scene
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}

function StoryTagsPopover({
  storyTags,
  locked,
  onCommand,
  onClose,
}: {
  storyTags: readonly StoryTag[]
  locked: boolean
  onCommand: (command: Command) => void
  onClose: () => void
}) {
  const [name, setName] = useState('')
  const [color, setColor] = useState<StoryTagColor>('amber')

  function handleAdd() {
    const clean = name.trim()
    if (!clean || locked) return
    onCommand({
      type: 'upsert-story-tag',
      tag: { id: newId(), name: clean, color },
    })
    setName('')
  }

  return (
    <div className="scene-board-popover scene-board-tags-popover" role="dialog" aria-label={copy.sceneBoardManageTags}>
      <div className="scene-board-popover-head">
        <strong>{copy.sceneBoardManageTags}</strong>
        <button type="button" className="scene-board-mini-btn" aria-label="Close tags panel" onClick={onClose}>
          ×
        </button>
      </div>

      {!locked ? (
        <form
          className="scene-board-tag-form"
          onSubmit={(event) => {
            event.preventDefault()
            handleAdd()
          }}
        >
          <input
            type="text"
            className="scene-board-input"
            aria-label={copy.sceneBoardNewTagPlaceholder}
            placeholder={copy.sceneBoardNewTagPlaceholder}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <div className="scene-board-swatch-row" role="radiogroup" aria-label="Tag color">
            {storyTagColors.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={color === c}
                aria-label={STORY_TAG_COLOR_LABELS[c]}
                className="story-tag-swatch"
                data-story-tag={c}
                data-selected={color === c ? 'true' : 'false'}
                onClick={() => setColor(c)}
              />
            ))}
          </div>
          <button type="submit" className="primary" disabled={!name.trim()}>
            {copy.sceneBoardAddTag}
          </button>
        </form>
      ) : null}

      {storyTags.length === 0 ? (
        <p className="scene-board-col-hint">No story tags yet. Add subplot or theme tags above.</p>
      ) : (
        <ul className="scene-board-tag-list">
          {storyTags.map((tag) => (
            <li key={tag.id} className="scene-board-tag-row">
              <span className="story-tag-chip" data-story-tag={tag.color}>
                {tag.name}
              </span>
              {!locked ? (
                <div className="scene-board-tag-row-actions">
                  <select
                    className="scene-board-mini-select"
                    aria-label={`Color for ${tag.name}`}
                    value={tag.color}
                    onChange={(event) =>
                      onCommand({
                        type: 'upsert-story-tag',
                        tag: { ...tag, color: event.target.value as StoryTagColor },
                      })
                    }
                  >
                    {storyTagColors.map((c) => (
                      <option key={c} value={c}>
                        {STORY_TAG_COLOR_LABELS[c]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="scene-board-mini-btn"
                    aria-label={`Delete tag ${tag.name}`}
                    onClick={() => onCommand({ type: 'remove-story-tag', tagId: tag.id })}
                  >
                    Delete
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function ScenePreviewDrawer({
  card,
  fountain,
  locked,
  storyTags,
  onClose,
  onOpenScene,
  onUpdateSynopsis,
  onToggleTag,
}: {
  card: BoardCard
  fountain: string
  locked: boolean
  storyTags: readonly StoryTag[]
  onClose: () => void
  onOpenScene: () => void
  onUpdateSynopsis: (next: string) => void
  onToggleTag: (tagId: string) => void
}) {
  const closeBtnRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    closeBtnRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const sceneSource = useMemo(
    () => extractSceneSourceText(fountain, card.outline.index),
    [fountain, card.outline.index],
  )
  const previewBlocks = useMemo(() => buildPreviewBlocks(sceneSource), [sceneSource])

  function handleKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
    }
  }

  return (
    <aside
      className="scene-preview-drawer"
      role="dialog"
      aria-label={`Scene preview: ${card.outline.heading}`}
      data-testid="scene-preview-drawer"
      onKeyDown={handleKeyDown}
    >
      <header className="scene-preview-header">
        <div>
          <p className="scene-preview-kicker">
            {`Scene ${card.outline.number} · ${card.sectionTitle} · p.${card.outline.pageStart} (${formatEighths(card.outline.eighths)} pg)`}
          </p>
          <h3 className="scene-preview-title">{card.outline.heading}</h3>
        </div>
        <div className="scene-preview-header-actions">
          <button type="button" className="primary" onClick={onOpenScene}>
            {copy.openSceneInEditor}
          </button>
          <button
            ref={closeBtnRef}
            type="button"
            aria-label={copy.sceneBoardClosePreview}
            onClick={onClose}
          >
            {copy.sceneBoardClosePreview}
          </button>
        </div>
      </header>

      <div className="scene-preview-meta">
        <label className="scene-board-field">
          <span>{copy.beatSynopsisLabel}</span>
          <textarea
            key={`preview-${card.outline.index}-${card.outline.synopsis}`}
            className="ui-inline-textarea"
            rows={2}
            readOnly={locked}
            defaultValue={card.outline.synopsis}
            placeholder="Write beat summary..."
            onBlur={(event) => {
              const next = event.target.value
              if (next.trim() === card.outline.synopsis.trim()) return
              onUpdateSynopsis(next)
            }}
          />
        </label>

        {storyTags.length > 0 && card.sceneId ? (
          <div className="scene-preview-tags" role="group" aria-label="Scene story tags">
            {storyTags.map((tag) => {
              const active = card.storyTagIds.includes(tag.id)
              return (
                <button
                  key={tag.id}
                  type="button"
                  disabled={locked}
                  className="story-tag-chip"
                  data-story-tag={tag.color}
                  data-selected={active ? 'true' : 'false'}
                  aria-pressed={active}
                  onClick={() => onToggleTag(tag.id)}
                >
                  {active ? '✓ ' : ''}
                  {tag.name}
                </button>
              )
            })}
          </div>
        ) : null}
      </div>

      <div className="scene-preview-script screenplay-preview">
        {previewBlocks.map((block, index) => {
          switch (block.kind) {
            case 'scene_heading':
              return (
                <p key={index} className="sp-heading sp-line">
                  {block.text}
                </p>
              )
            case 'action':
              return (
                <p key={index} className="sp-action sp-line">
                  <PreviewEmphasis text={block.text} />
                </p>
              )
            case 'dialogue':
              return <PreviewDialogue key={index} block={block.block} />
            case 'dual_dialogue':
              return (
                <div key={index} className="sp-dual">
                  <PreviewDialogue block={block.left} />
                  <PreviewDialogue block={block.right} />
                </div>
              )
            case 'transition':
              return (
                <p key={index} className="sp-transition sp-line">
                  {block.text}
                </p>
              )
            case 'centered':
              return (
                <p key={index} className="sp-centered sp-line">
                  <PreviewEmphasis text={block.text} />
                </p>
              )
            case 'synopsis':
              return (
                <p key={index} className="sp-synopsis sp-line">
                  {block.text}
                </p>
              )
            default:
              return null
          }
        })}
      </div>
    </aside>
  )
}

function PreviewDialogue({ block }: { block: DialogueBlock }) {
  return (
    <div className="sp-dialogue-group">
      <p className="sp-character sp-line">{block.character}</p>
      {block.items.map((item, idx) => (
        <p
          key={idx}
          className={item.kind === 'parenthetical' ? 'sp-parenthetical sp-line' : 'sp-dialogue sp-line'}
        >
          <PreviewEmphasis text={item.text} />
        </p>
      ))}
    </div>
  )
}

function PreviewEmphasis({ text }: { text: string }) {
  const runs = parseEmphasis(text)
  return (
    <>
      {runs.map((run, index) => {
        if (run.bold && run.italic) return <strong key={index}><em>{run.text}</em></strong>
        if (run.bold) return <strong key={index}>{run.text}</strong>
        if (run.italic) return <em key={index}>{run.text}</em>
        if (run.underline) return <u key={index}>{run.text}</u>
        return <span key={index}>{run.text}</span>
      })}
    </>
  )
}

function paperTone(intExt: 'INT' | 'EXT' | 'INT/EXT', timeOfDay: string): string {
  const night = /NIGHT|EVENING|DUSK|MIDNIGHT/i.test(timeOfDay)
  if (intExt === 'EXT') return night ? 'ext-night' : 'ext-day'
  return night ? 'int-night' : 'int-day'
}

import { useMemo, useState, type FormEvent } from 'react'
import {
  CAST_TIER_LABELS,
  EPISODE_STATUS_LABELS,
  activeEpisode,
  castTiers,
  episodeStatuses,
  newId,
  nextEpisodeDefaults,
  projectBlocks,
  projectEpisodes,
  scenesForEpisode,
  type CastTier,
  type Command,
  type Episode,
  type EpisodeStatus,
  type Project,
} from '../model'
import { formatEighths } from '../shoot/dpr'
import { revisionColorLabel } from '../script/revisions'
import { InlineInput } from './controls'
import { copy } from './copy'

export function Episodes({
  project,
  onCommand,
  onOpenScript,
}: {
  project: Project | undefined
  onCommand: (command: Command) => void
  onOpenScript: () => void
}) {
  const episodes = useMemo(() => projectEpisodes(project), [project])
  const blocks = useMemo(() => projectBlocks(project), [project])
  const current = activeEpisode(project)

  const defaults = useMemo(() => nextEpisodeDefaults(episodes), [episodes])
  const [epCode, setEpCode] = useState('')
  const [epTitle, setEpTitle] = useState('')
  const [epWriter, setEpWriter] = useState('')
  const [epBlockId, setEpBlockId] = useState('')
  const [blockName, setBlockName] = useState('')

  const castElements = useMemo(() => {
    if (!project) return []
    const castCatIds = new Set(
      project.categories
        .filter((cat) => cat.id === 'builtin-cast' || cat.name.trim().toLowerCase() === 'cast')
        .map((cat) => cat.id),
    )
    return project.elements
      .filter(
        (el) =>
          el.castId !== undefined || el.categoryIds.some((categoryId) => castCatIds.has(categoryId)),
      )
      .sort(
        (a, b) =>
          (a.castId ?? Number.MAX_SAFE_INTEGER) - (b.castId ?? Number.MAX_SAFE_INTEGER) ||
          a.name.localeCompare(b.name),
      )
  }, [project])

  if (!project) {
    return (
      <section className="episodes-workspace">
        <p className="help">{copy.noOpenProjectLead}</p>
      </section>
    )
  }

  function handleAddEpisode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const code = epCode.trim() || defaults.code
    const title = epTitle.trim() || defaults.title
    const episode: Episode = {
      id: newId(),
      code,
      title,
      seasonNumber: defaults.seasonNumber,
      episodeNumber: defaults.episodeNumber,
      status: 'draft',
      script: null,
      notes: '',
      ...(epWriter.trim() ? { writer: epWriter.trim() } : {}),
      ...(epBlockId ? { blockId: epBlockId } : {}),
    }
    onCommand({ type: 'add-episode', episode })
    setEpCode('')
    setEpTitle('')
    setEpWriter('')
  }

  function handleAddBlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = blockName.trim()
    if (!trimmed) return
    onCommand({
      type: 'add-block',
      block: {
        id: newId(),
        name: trimmed,
        notes: '',
      },
    })
    setBlockName('')
  }

  function openEpisodeScript(episodeId: string) {
    if (current?.id !== episodeId) {
      onCommand({ type: 'set-active-episode', episodeId })
    }
    onOpenScript()
  }

  return (
    <section className="episodes-workspace">
      <div className="episodes-grid">
        <div className="ui-card episodes-main-card">
          <div className="ui-card-head">
            <h2>{copy.episodesHeading}</h2>
            <span className="phase-pill" data-phase="write">
              {episodes.length} {episodes.length === 1 ? 'episode' : 'episodes'}
            </span>
          </div>

          <form className="episodes-add-form ui-quick-add" onSubmit={handleAddEpisode}>
            <label>
              <span className="ui-inline-label-muted">{copy.episodeCodeLabel}</span>
              <input
                type="text"
                value={epCode}
                placeholder={defaults.code}
                onChange={(event) => setEpCode(event.target.value)}
              />
            </label>
            <label>
              <span className="ui-inline-label-muted">{copy.episodeTitleLabel}</span>
              <input
                type="text"
                value={epTitle}
                placeholder={defaults.title}
                onChange={(event) => setEpTitle(event.target.value)}
              />
            </label>
            <label>
              <span className="ui-inline-label-muted">{copy.episodeWriterLabel}</span>
              <input
                type="text"
                value={epWriter}
                placeholder="Writer name"
                onChange={(event) => setEpWriter(event.target.value)}
              />
            </label>
            {blocks.length > 0 ? (
              <label>
                <span className="ui-inline-label-muted">{copy.episodeBlockLabel}</span>
                <select
                  className="ui-select-pill"
                  value={epBlockId}
                  onChange={(event) => setEpBlockId(event.target.value)}
                >
                  <option value="">{copy.episodeNoBlock}</option>
                  {blocks.map((block) => (
                    <option key={block.id} value={block.id}>
                      {block.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <button type="submit" className="primary">
              {copy.episodeAdd}
            </button>
          </form>

          {episodes.length === 0 ? (
            <p className="help">{copy.episodesEmpty}</p>
          ) : (
            <ul className="episodes-list">
              {episodes.map((episode) => {
                const isActive = current?.id === episode.id
                const epScenes = scenesForEpisode(project, episode.id).filter((scene) => !scene.omitted)
                const totalEighths = epScenes.reduce((sum, scene) => sum + scene.eighths, 0)
                const revColor = episode.script?.revisionColor
                return (
                  <li key={episode.id} className={isActive ? 'episode-card active' : 'episode-card'}>
                    <div className="episode-card-head">
                      <div className="episode-card-identity">
                        <span className="episode-code-pill">{episode.code}</span>
                        <InlineInput
                          className="episode-title-input ui-inline-title"
                          ariaLabel={`${copy.episodeTitleLabel} ${episode.code}`}
                          value={episode.title}
                          onCommit={(raw) => {
                            const next = raw.trim()
                            if (next && next !== episode.title) {
                              onCommand({
                                type: 'update-episode',
                                episodeId: episode.id,
                                patch: { title: next },
                              })
                            }
                          }}
                        />
                        {isActive ? <span className="toolkit-format-pill">{copy.episodeActiveBadge}</span> : null}
                        {revColor ? (
                          <span className="episode-rev-pill">{revisionColorLabel(revColor)}</span>
                        ) : null}
                      </div>
                      <div className="episode-card-actions">
                        <button
                          type="button"
                          className="primary"
                          onClick={() => openEpisodeScript(episode.id)}
                        >
                          {copy.episodeOpenScript}
                        </button>
                        {episodes.length > 1 ? (
                          <button
                            type="button"
                            className="btn-ghost"
                            aria-label={`${copy.episodeRemove} ${episode.code}`}
                            onClick={() => onCommand({ type: 'remove-episode', episodeId: episode.id })}
                          >
                            {copy.episodeRemove}
                          </button>
                        ) : null}
                      </div>
                    </div>

                    <div className="episode-card-meta">
                      <label>
                        <span>{copy.episodeStatusLabel}</span>
                        <select
                          className="ui-select-pill"
                          value={episode.status ?? 'draft'}
                          onChange={(event) =>
                            onCommand({
                              type: 'update-episode',
                              episodeId: episode.id,
                              patch: { status: event.target.value as EpisodeStatus },
                            })
                          }
                        >
                          {episodeStatuses.map((status) => (
                            <option key={status} value={status}>
                              {EPISODE_STATUS_LABELS[status]}
                            </option>
                          ))}
                        </select>
                      </label>
                      {blocks.length > 0 ? (
                        <label>
                          <span>{copy.episodeBlockLabel}</span>
                          <select
                            className="ui-select-pill"
                            value={episode.blockId ?? ''}
                            onChange={(event) =>
                              onCommand({
                                type: 'update-episode',
                                episodeId: episode.id,
                                patch: { blockId: event.target.value || null },
                              })
                            }
                          >
                            <option value="">{copy.episodeNoBlock}</option>
                            {blocks.map((block) => (
                              <option key={block.id} value={block.id}>
                                {block.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : null}
                      <label>
                        <span>{copy.episodeWriterLabel}</span>
                        <InlineInput
                          value={episode.writer ?? ''}
                          placeholder="Writer"
                          onCommit={(raw) => {
                            const next = raw.trim()
                            if (next !== (episode.writer ?? '')) {
                              onCommand({
                                type: 'update-episode',
                                episodeId: episode.id,
                                patch: { writer: next || null },
                              })
                            }
                          }}
                        />
                      </label>
                      <div className="episode-stats">
                        <span>
                          {epScenes.length} {epScenes.length === 1 ? 'scene' : 'scenes'}
                        </span>
                        <span>{formatEighths(totalEighths)} pgs</span>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        <div className="episodes-side-col">
          <div className="ui-card">
            <div className="ui-card-head">
              <h2>{copy.blocksHeading}</h2>
            </div>
            <p className="help">{copy.blocksHelp}</p>
            <form className="blocks-add-form ui-quick-add" onSubmit={handleAddBlock}>
              <label>
                <span className="sr-only">{copy.blockNameLabel}</span>
                <input
                  type="text"
                  value={blockName}
                  placeholder={copy.blockNamePlaceholder}
                  onChange={(event) => setBlockName(event.target.value)}
                />
              </label>
              <button type="submit" disabled={!blockName.trim()}>
                {copy.blockAdd}
              </button>
            </form>
            {blocks.length > 0 ? (
              <ul className="blocks-list">
                {blocks.map((block) => {
                  const memberEps = episodes.filter((ep) => ep.blockId === block.id)
                  return (
                    <li key={block.id} className="block-row">
                      <div>
                        <strong>{block.name}</strong>
                        <p className="help">
                          {memberEps.length > 0
                            ? memberEps.map((ep) => ep.code).join(', ')
                            : 'No episodes assigned'}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn-ghost"
                        aria-label={`${copy.blockRemove} ${block.name}`}
                        onClick={() => onCommand({ type: 'remove-block', blockId: block.id })}
                      >
                        ×
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : null}
          </div>

          <div className="ui-card">
            <div className="ui-card-head">
              <h2>{copy.seriesCastHeading}</h2>
              {castElements.length > 0 || episodes.some((ep) => Boolean(ep.script?.fountain.trim())) ? (
                <button
                  type="button"
                  onClick={() => onCommand({ type: 'renumber-cast' })}
                >
                  {copy.seriesCastRenumber}
                </button>
              ) : null}
            </div>
            <p className="help">{copy.seriesCastHelp}</p>
            {castElements.length === 0 ? (
              <p className="help">Write or import episode scripts to populate your cast list.</p>
            ) : (
              <ul className="series-cast-list">
                {castElements.map((member) => (
                  <li key={member.id} className="series-cast-row">
                    <span className="series-cast-id">{member.castId ?? '—'}</span>
                    <strong className="series-cast-name">{member.name}</strong>
                    <select
                      className="ui-select-pill"
                      aria-label={`${copy.castTierLabel} for ${member.name}`}
                      value={member.castTier ?? ''}
                      onChange={(event) => {
                        const next = event.target.value as CastTier | ''
                        onCommand({
                          type: 'update-element',
                          elementId: member.id,
                          patch: { castTier: next || null },
                        })
                      }}
                    >
                      <option value="">{copy.castTierNone}</option>
                      {castTiers.map((tier) => (
                        <option key={tier} value={tier}>
                          {CAST_TIER_LABELS[tier]}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={0}
                      max={99}
                      className="series-cast-guarantee ui-inline-input"
                      aria-label={`${copy.castGuaranteeLabel} for ${member.name}`}
                      placeholder="Eps"
                      value={member.episodeGuarantee ?? ''}
                      onChange={(event) => {
                        const raw = event.target.value.trim()
                        const parsed = raw === '' ? null : Number(raw)
                        if (parsed === null || (Number.isInteger(parsed) && parsed >= 0)) {
                          onCommand({
                            type: 'update-element',
                            elementId: member.id,
                            patch: { episodeGuarantee: parsed },
                          })
                        }
                      }}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

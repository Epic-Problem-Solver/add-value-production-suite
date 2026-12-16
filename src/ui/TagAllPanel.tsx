import { useId, useMemo, useState } from 'react'
import type { Command, Element, Project } from '../model'
import { buildTagAllCommand, findUntaggedOccurrences } from '../model/tag-all'
import { ToggleSwitch } from './controls'
import { copy, fill } from './copy'

export function TagAllPanel({
  project,
  element,
  onCommand,
  onDone,
  onClose,
}: {
  project: Project
  element: Element
  onCommand: (command: Command) => void
  onDone: (count: number) => void
  onClose: () => void
}) {
  const phraseId = useId()
  const [phrase, setPhrase] = useState(element.name)
  const [wholeWord, setWholeWord] = useState(true)
  const [excludedKeys, setExcludedKeys] = useState<string[]>([])

  const matches = useMemo(
    () => findUntaggedOccurrences(project, element.id, { phrase, wholeWord }),
    [element.id, phrase, project, wholeWord],
  )

  const excludedSet = useMemo(() => new Set(excludedKeys), [excludedKeys])
  const selectedMatches = useMemo(
    () => matches.filter((match) => !excludedSet.has(match.key)),
    [excludedSet, matches],
  )
  const sceneCount = useMemo(() => new Set(matches.map((match) => match.sceneId)).size, [matches])

  function toggleMatch(key: string) {
    setExcludedKeys((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    )
  }

  function confirm() {
    const command = buildTagAllCommand(element.id, selectedMatches)
    if (!command) return
    onCommand(command)
    onDone(selectedMatches.length)
    onClose()
  }

  return (
    <section
      className="tag-all-panel"
      aria-label={fill(copy.tagAllHeading, { name: element.name })}
    >
      <h4>{fill(copy.tagAllHeading, { name: element.name })}</h4>
      <div className="tag-all-controls ui-row-flex">
        <div className="ui-search-pill">
          <label htmlFor={phraseId} className="sr-only">
            {copy.tagAllPhrase}
          </label>
          <input
            id={phraseId}
            type="text"
            placeholder={copy.tagAllPhrase}
            value={phrase}
            onChange={(event) => {
              setPhrase(event.target.value)
              setExcludedKeys([])
            }}
          />
          {phrase ? (
            <button
              type="button"
              className="ui-ghost-cue"
              aria-label={copy.clearSearch}
              onClick={() => {
                setPhrase('')
                setExcludedKeys([])
              }}
            >
              ×
            </button>
          ) : null}
        </div>
        <ToggleSwitch
          checked={wholeWord}
          label={copy.tagAllWholeWord}
          onChange={(next) => {
            setWholeWord(next)
            setExcludedKeys([])
          }}
        />
      </div>
      {matches.length === 0 ? (
        <p className="help">{copy.tagAllNoMatches}</p>
      ) : (
        <>
          <div className="tag-all-actions">
            <p className="prep-summary">
              {fill(copy.tagAllMatchSummary, {
                count: String(matches.length),
                matches: matches.length === 1 ? 'match' : 'matches',
                scenes: String(sceneCount),
                sceneWord: sceneCount === 1 ? 'scene' : 'scenes',
              })}
            </p>
            <button type="button" onClick={() => setExcludedKeys([])}>
              {copy.tagAllSelectAll}
            </button>
            <button type="button" onClick={() => setExcludedKeys(matches.map((match) => match.key))}>
              {copy.tagAllClearAll}
            </button>
          </div>
          <ul className="tag-all-list">
            {matches.map((match) => {
              const checked = !excludedSet.has(match.key)
              return (
                <li key={match.key} className="tag-all-item">
                  <label>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleMatch(match.key)}
                    />
                    <span className="tag-all-item-body">
                      <span className="tag-all-scene">
                        Sc {match.sceneNumber} — {match.sceneHeading} ({match.quote} #{match.occurrence})
                      </span>
                      <span className="tag-all-snippet">{match.lineText}</span>
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
        </>
      )}
      <div className="tag-all-actions">
        <button
          type="button"
          className="primary"
          disabled={selectedMatches.length === 0}
          onClick={confirm}
        >
          {fill(copy.tagAllConfirm, { count: String(selectedMatches.length) })}
        </button>
        <button type="button" onClick={onClose}>
          {copy.close}
        </button>
      </div>
    </section>
  )
}

import { useMemo, useRef, useState, type FormEvent } from 'react'
import {
  budgetCategoryLabels,
  budgetLinkLabels,
  budgetUnitLabels,
  calculateBudget,
  formatMoney,
  resolveBudgetLineQuantity,
  type ResolvedBudgetLine,
} from '../budget/calc'
import { saveBudgetCsv } from '../export/budget-csv'
import {
  budgetCategories,
  budgetCurrencies,
  budgetLinkKinds,
  budgetUnits,
  newId,
  type BudgetCategory,
  type BudgetLinkKind,
  type BudgetUnit,
  type Command,
  type Element,
  type Location,
  type Project,
} from '../model'
import { budgetPdf, saveBudgetPdf } from '../pdf/budget'
import { loadScriptFont } from '../pdf/script'
import { InlineInput } from './controls'
import { copy, fill } from './copy'
import { contributeContextMenu, copyTextToClipboard } from './context-menu'
import { setExporting as markExporting } from './update'

function castCandidates(project: Project): Element[] {
  const cast = project.elements.filter(
    (el) => el.castId !== undefined || el.categoryIds.includes('builtin-cast'),
  )
  const list = cast.length > 0 ? cast : project.elements
  return [...list].sort((a, b) => {
    if (a.castId !== undefined && b.castId !== undefined && a.castId !== b.castId) {
      return a.castId - b.castId
    }
    if (a.castId !== undefined) return -1
    if (b.castId !== undefined) return 1
    return a.name.localeCompare(b.name)
  })
}

function needsCastTarget(kind: BudgetLinkKind): boolean {
  return kind === 'cast-work-days' || kind === 'cast-hold-days'
}

export function Budget({
  project,
  onCommand,
}: {
  project: Project | undefined
  onCommand: (command: Command) => void
}) {
  if (!project) {
    return <p>{copy.budgetNoProject}</p>
  }
  return <BudgetWorkspace key={project.id} project={project} onCommand={onCommand} />
}

function BudgetWorkspace({
  project,
  onCommand,
}: {
  project: Project
  onCommand: (command: Command) => void
}) {
  const summary = useMemo(() => calculateBudget(project), [project])
  const castOptions = useMemo(() => castCandidates(project), [project])
  const locations = project.locations

  const [category, setCategory] = useState<BudgetCategory>('cast')
  const [description, setDescription] = useState('')
  const [linkedKind, setLinkedKind] = useState<BudgetLinkKind>('manual')
  const [linkedId, setLinkedId] = useState('')
  const [rate, setRate] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [unit, setUnit] = useState<BudgetUnit>('day')
  const [actual, setActual] = useState('')
  const [notes, setNotes] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [exporting, setExporting] = useState(false)
  const busy = useRef(false)

  const previewAutoQty = useMemo(() => {
    if (linkedKind === 'manual') return null
    return resolveBudgetLineQuantity(
      {
        id: 'preview',
        category,
        description: 'preview',
        rate: 0,
        quantity: 0,
        unit,
        linkedKind,
        ...(linkedId ? { linkedId } : {}),
        notes: '',
      },
      summary.facts,
    )
  }, [category, linkedId, linkedKind, summary.facts, unit])

  function handleAddLinkModeChange(next: BudgetLinkKind) {
    setLinkedKind(next)
    if (next !== 'manual') {
      setUnit('day')
    }
    if (needsCastTarget(next)) {
      if (!castOptions.some((el) => el.id === linkedId)) {
        setLinkedId(castOptions[0]?.id ?? '')
      }
    } else if (next === 'location-days') {
      if (!locations.some((loc) => loc.id === linkedId)) {
        setLinkedId(locations[0]?.id ?? '')
      }
    } else {
      setLinkedId('')
    }
  }

  function submitLine(event: FormEvent) {
    event.preventDefault()
    const trimmed = description.trim()
    const parsedRate = Number(rate)
    if (!trimmed || !Number.isFinite(parsedRate) || parsedRate < 0) return
    const parsedQty = linkedKind === 'manual' ? Number(quantity) : previewAutoQty ?? 0
    if (!Number.isFinite(parsedQty) || parsedQty < 0) return
    const parsedActual = actual.trim() === '' ? undefined : Number(actual)
    if (parsedActual !== undefined && (!Number.isFinite(parsedActual) || parsedActual < 0)) return

    const useTarget = (needsCastTarget(linkedKind) || linkedKind === 'location-days') && linkedId.trim().length > 0
    onCommand({
      type: 'add-budget-line',
      line: {
        id: newId(),
        category,
        description: trimmed,
        rate: parsedRate,
        quantity: parsedQty,
        unit,
        linkedKind,
        ...(useTarget ? { linkedId } : {}),
        ...(parsedActual !== undefined ? { actual: parsedActual } : {}),
        notes,
      },
    })
    setDescription('')
    setRate('')
    setQuantity('1')
    setActual('')
    setNotes('')
  }

  async function onExportCsv() {
    const saved = await saveBudgetCsv(project)
    if (saved === 'saved') setStatusMessage(copy.budgetCsvSaved)
  }

  async function onExportPdf() {
    if (busy.current) return
    busy.current = true
    setExporting(true)
    setStatusMessage('')
    markExporting(true)
    const timer = window.setTimeout(() => setStatusMessage(copy.buildingPdf), 1000)
    try {
      const fontBytes = await loadScriptFont()
      const bytes = await budgetPdf(project, fontBytes)
      const saved = await saveBudgetPdf(bytes, project.title)
      if (saved === 'saved') setStatusMessage(copy.budgetPdfSaved)
    } catch {
      setStatusMessage(copy.pdfFailed)
    } finally {
      window.clearTimeout(timer)
      busy.current = false
      setExporting(false)
      markExporting(false)
      setStatusMessage((current) => (current === copy.buildingPdf ? '' : current))
    }
  }

  const money = (amount: number) => formatMoney(amount, summary.currency)

  return (
    <div
      className="budget-screen"
      onContextMenu={(event) => {
        contributeContextMenu(event, {
          contextLabel: 'Budget',
          contextDetail: money(summary.estimatedTotal),
          phase: 'plan',
          groups: [
            {
              id: 'budget-workspace-actions',
              label: 'Export',
              items: [
                {
                  id: 'budget-ctx-csv',
                  label: copy.budgetExportCsv,
                  icon: 'export',
                  onSelect: () => void onExportCsv(),
                },
                {
                  id: 'budget-ctx-pdf',
                  label: copy.budgetExportPdf,
                  icon: 'export',
                  disabled: exporting,
                  onSelect: () => void onExportPdf(),
                },
              ],
            },
          ],
        })
      }}
    >
      <section className="budget-summary-bar" aria-label="Budget summary" data-testid="budget-summary">
        <div className="budget-stat-grid">
          <div className="budget-stat">
            <span className="budget-stat-label">{copy.budgetEstimatedTotal}</span>
            <strong className="budget-stat-value" data-testid="budget-estimated-total">
              {money(summary.estimatedTotal)}
            </strong>
          </div>
          <div className="budget-stat">
            <span className="budget-stat-label">{copy.budgetActualTotal}</span>
            <strong className="budget-stat-value" data-testid="budget-actual-total">
              {money(summary.actualTotal)}
            </strong>
          </div>
          <div className="budget-stat" data-negative={summary.varianceTotal < 0 ? 'true' : undefined}>
            <span className="budget-stat-label">{copy.budgetVarianceTotal}</span>
            <strong className="budget-stat-value" data-testid="budget-variance-total">
              {money(summary.varianceTotal)}
            </strong>
          </div>
          <div className="budget-stat budget-stat-accent">
            <span className="budget-stat-label">{copy.budgetCastHoldCost}</span>
            <strong className="budget-stat-value" data-testid="budget-hold-day-cost">
              {money(summary.impact.castHoldCost)}
            </strong>
          </div>
        </div>

        <div className="budget-toolbar-actions">
          <label className="ui-row-flex" style={{ flexDirection: 'row', alignItems: 'center' }}>
            <span className="ui-prop-label">{copy.budgetCurrencyLabel}</span>
            <select
              className="ui-select-pill"
              value={summary.currency}
              onChange={(e) => onCommand({ type: 'set-budget-currency', currency: e.target.value })}
            >
              {budgetCurrencies.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={() => void onExportCsv()}>
            {copy.budgetExportCsv}
          </button>
          <button type="button" className="primary" disabled={exporting} onClick={() => void onExportPdf()}>
            {copy.budgetExportPdf}
          </button>
        </div>
      </section>

      <section className="budget-impact-bar" aria-label={copy.budgetImpactHeading} data-testid="budget-schedule-impact">
        <span>
          <strong>{copy.metricShootDays}:</strong> {summary.impact.shootDaysCount} ({money(summary.impact.shootDaysCost)})
        </span>
        <span>
          <strong>{copy.budgetCastWorkCost}:</strong> {summary.impact.castWorkDays}d ({money(summary.impact.castWorkCost)})
        </span>
        <span>
          <strong>{copy.budgetCastHoldCost}:</strong> {summary.impact.castHoldDays}d ({money(summary.impact.castHoldCost)})
        </span>
        <span>
          <strong>{copy.budgetLocationDayCost}:</strong> {summary.impact.locationDays}d ({money(summary.impact.locationDaysCost)})
        </span>
      </section>

      {statusMessage ? (
        <p className="scene-note" role="status">
          {statusMessage}
        </p>
      ) : null}

      <form className="calendar-card" onSubmit={submitLine}>
        <div className="ui-row-between">
          <h2>{copy.budgetAddLineHeading}</h2>
          <button type="submit" className="primary">
            {copy.budgetAddLineAction}
          </button>
        </div>

        <div className="ui-quick-add">
          <label className="ui-prop-item" style={{ flex: '0 1 auto' }}>
            <span className="ui-prop-label">{copy.budgetCategoryLabel}</span>
            <select
              className="ui-select-pill"
              value={category}
              onChange={(e) => setCategory(e.target.value as BudgetCategory)}
            >
              {budgetCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {budgetCategoryLabels[cat]}
                </option>
              ))}
            </select>
          </label>

          <label className="ui-prop-item" style={{ flex: '2 1 12rem' }}>
            <span className="ui-prop-label">{copy.budgetDescriptionLabel}</span>
            <input
              type="text"
              required
              className="ui-inline-input"
              placeholder="Line item description…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>

          <label className="ui-prop-item" style={{ flex: '0 1 auto' }}>
            <span className="ui-prop-label">{copy.budgetLinkModeLabel}</span>
            <select
              className="ui-select-pill"
              value={linkedKind}
              onChange={(e) => handleAddLinkModeChange(e.target.value as BudgetLinkKind)}
            >
              {budgetLinkKinds.map((kind) => (
                <option key={kind} value={kind}>
                  {budgetLinkLabels[kind]}
                </option>
              ))}
            </select>
          </label>

          {needsCastTarget(linkedKind) ? (
            <label className="ui-prop-item" style={{ flex: '0 1 auto' }}>
              <span className="ui-prop-label">{copy.budgetLinkTargetCast}</span>
              <select
                className="ui-select-pill"
                value={linkedId}
                onChange={(e) => setLinkedId(e.target.value)}
              >
                <option value="">{copy.budgetPickTarget}</option>
                {castOptions.map((el) => (
                  <option key={el.id} value={el.id}>
                    {el.castId !== undefined ? `${el.castId} ${el.name}` : el.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {linkedKind === 'location-days' ? (
            <label className="ui-prop-item" style={{ flex: '0 1 auto' }}>
              <span className="ui-prop-label">{copy.budgetLinkTargetLocation}</span>
              <select
                className="ui-select-pill"
                value={linkedId}
                onChange={(e) => setLinkedId(e.target.value)}
              >
                <option value="">{copy.budgetPickTarget}</option>
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <label className="ui-prop-item" style={{ flex: '0 0 auto' }}>
            <span className="ui-prop-label">{copy.budgetRateLabel}</span>
            <input
              type="number"
              min={0}
              step="any"
              required
              className="ui-inline-input ui-cell-num"
              placeholder="0"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
            />
          </label>

          {linkedKind === 'manual' ? (
            <label className="ui-prop-item" style={{ flex: '0 0 auto' }}>
              <span className="ui-prop-label">{copy.budgetQuantityLabel}</span>
              <input
                type="number"
                min={0}
                step="any"
                required
                className="ui-inline-input ui-cell-num"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </label>
          ) : (
            <div className="ui-prop-item" style={{ flex: '0 0 auto' }}>
              <span className="ui-prop-label">{copy.budgetQuantityLabel}</span>
              <span className="budget-auto-badge" data-testid="budget-add-auto-qty">
                {fill(copy.budgetAutoQtyBadge, {
                  qty: String(previewAutoQty ?? 0),
                  unit: previewAutoQty === 1 ? 'day' : 'days',
                })}
              </span>
            </div>
          )}

          <label className="ui-prop-item" style={{ flex: '0 1 auto' }}>
            <span className="ui-prop-label">{copy.budgetUnitLabel}</span>
            <select
              className="ui-select-pill"
              value={unit}
              onChange={(e) => setUnit(e.target.value as BudgetUnit)}
            >
              {budgetUnits.map((item) => (
                <option key={item} value={item}>
                  {budgetUnitLabels[item]}
                </option>
              ))}
            </select>
          </label>

          <label className="ui-prop-item" style={{ flex: '0 0 auto' }}>
            <span className="ui-prop-label">{copy.budgetActualLabel}</span>
            <input
              type="number"
              min={0}
              step="any"
              className="ui-inline-input ui-cell-num"
              placeholder="—"
              value={actual}
              onChange={(e) => setActual(e.target.value)}
            />
          </label>

          <label className="ui-prop-item" style={{ flex: '1 1 10rem' }}>
            <span className="ui-prop-label">{copy.budgetNotesLabel}</span>
            <input
              type="text"
              className="ui-inline-input"
              placeholder="Optional note…"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>
        </div>
      </form>

      {summary.categories.length === 0 ? (
        <p>{copy.budgetEmpty}</p>
      ) : (
        <div className="budget-categories">
          {summary.categories.map((group) => (
            <section key={group.category} className="budget-category-section" style={{ minWidth: 0 }}>
              <div className="budget-category-header">
                <h2>{group.label}</h2>
                <span className="budget-category-subtotal">
                  {money(group.estimated)} · {copy.budgetActualTotal}: {money(group.actual)}
                </span>
              </div>
              <div className="ui-sheet-wrap">
                <table className="ui-sheet-table" aria-label={group.label}>
                  <thead>
                    <tr>
                      <th scope="col">{copy.budgetDescriptionLabel}</th>
                      <th scope="col">{copy.budgetLinkModeLabel}</th>
                      <th scope="col" className="ui-sheet-num">{copy.budgetQuantityLabel}</th>
                      <th scope="col" className="ui-sheet-num">{copy.budgetRateLabel}</th>
                      <th scope="col">{copy.budgetUnitLabel}</th>
                      <th scope="col" className="ui-sheet-num">Est.</th>
                      <th scope="col" className="ui-sheet-num">{copy.budgetActualLabel}</th>
                      <th scope="col" className="ui-sheet-num">Var.</th>
                      <th scope="col">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.lines.map((item) => (
                      <BudgetLineRow
                        key={item.line.id}
                        item={item}
                        currency={summary.currency}
                        castOptions={castOptions}
                        locations={locations}
                        onCommand={onCommand}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
              <CategoryQuickAddRow
                category={group.category}
                label={group.label}
                onCommand={onCommand}
              />
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

function CategoryQuickAddRow({
  category,
  label,
  onCommand,
}: {
  category: BudgetCategory
  label: string
  onCommand: (command: Command) => void
}) {
  const [desc, setDesc] = useState('')
  const [rateText, setRateText] = useState('')

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const trimmed = desc.trim()
    const parsedRate = rateText.trim() === '' ? 0 : Number(rateText)
    if (!trimmed || !Number.isFinite(parsedRate) || parsedRate < 0) return
    onCommand({
      type: 'add-budget-line',
      line: {
        id: newId(),
        category,
        description: trimmed,
        rate: parsedRate,
        quantity: 1,
        unit: 'day',
        linkedKind: 'manual',
        notes: '',
      },
    })
    setDesc('')
    setRateText('')
  }

  return (
    <form className="ui-quick-add" onSubmit={handleSubmit} aria-label={`Quick add to ${label}`}>
      <input
        type="text"
        className="ui-inline-input"
        style={{ flex: '1 1 12rem' }}
        aria-label={`New ${label} line description`}
        placeholder={`+ Quick add to ${label}…`}
        value={desc}
        onChange={(e) => setDesc(e.target.value)}
      />
      <input
        type="number"
        min={0}
        step="any"
        className="ui-inline-input ui-cell-num"
        aria-label={`New ${label} line rate`}
        placeholder="Rate"
        value={rateText}
        onChange={(e) => setRateText(e.target.value)}
      />
      <button type="submit" className="ui-ghost-cue" disabled={desc.trim().length === 0}>
        Add
      </button>
    </form>
  )
}

function SheetNumberCell({
  value,
  ariaLabel,
  placeholder,
  allowEmpty = false,
  onCommit,
}: {
  value: number | undefined
  ariaLabel: string
  placeholder?: string
  allowEmpty?: boolean
  onCommit: (next: number | null) => void
}) {
  const formatted = value !== undefined ? String(value) : ''
  const [draft, setDraft] = useState(formatted)
  const [prev, setPrev] = useState(formatted)
  if (formatted !== prev) {
    setPrev(formatted)
    setDraft(formatted)
  }

  function commit(raw: string) {
    const trimmed = raw.trim()
    if (trimmed === '') {
      if (allowEmpty) {
        if (value !== undefined) onCommit(null)
      } else {
        setDraft(formatted)
      }
      return
    }
    const parsed = Number(trimmed)
    if (!Number.isFinite(parsed) || parsed < 0) {
      setDraft(formatted)
      return
    }
    if (parsed !== value) onCommit(parsed)
  }

  return (
    <input
      type="number"
      min={0}
      step="any"
      className="ui-inline-input ui-cell-num"
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => commit(draft)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          commit(draft)
          e.currentTarget.blur()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          setDraft(formatted)
          e.currentTarget.blur()
        }
      }}
    />
  )
}

function BudgetLineRow({
  item,
  currency,
  castOptions,
  locations,
  onCommand,
}: {
  item: ResolvedBudgetLine
  currency: string
  castOptions: readonly Element[]
  locations: readonly Location[]
  onCommand: (command: Command) => void
}) {
  const { line } = item
  const money = (amount: number) => formatMoney(amount, currency)

  return (
    <tr
      data-testid={`budget-line-${line.id}`}
      onContextMenu={(event) => {
        contributeContextMenu(event, {
          contextLabel: line.description,
          contextDetail: money(item.estimated),
          phase: 'plan',
          groups: [
            {
              id: `budget-line-ctx-${line.id}`,
              items: [
                {
                  id: `budget-dup-${line.id}`,
                  label: 'Duplicate line',
                  icon: 'duplicate',
                  onSelect: () =>
                    onCommand({
                      type: 'add-budget-line',
                      line: { ...line, id: newId(), description: `${line.description} (copy)` },
                    }),
                },
                {
                  id: `budget-copy-${line.id}`,
                  label: 'Copy line summary',
                  icon: 'copy',
                  onSelect: () =>
                    void copyTextToClipboard(`${line.description}: Est ${money(item.estimated)} (${item.linkSummary})`),
                },
                ...(line.actual !== undefined
                  ? [
                      {
                        id: `budget-clear-actual-${line.id}`,
                        label: 'Clear actual spend',
                        icon: 'restore' as const,
                        onSelect: () =>
                          onCommand({ type: 'update-budget-line', lineId: line.id, patch: { actual: null } }),
                      },
                    ]
                  : []),
                {
                  id: `budget-remove-${line.id}`,
                  label: copy.budgetRemoveLineAction,
                  icon: 'trash',
                  danger: true,
                  onSelect: () => onCommand({ type: 'remove-budget-line', lineId: line.id }),
                },
              ],
            },
          ],
        })
      }}
    >
      <td style={{ minWidth: '12rem' }}>
        <InlineInput
          value={line.description}
          ariaLabel={`${copy.budgetDescriptionLabel}, ${line.description}`}
          className="ui-inline-title"
          onCommit={(next) => {
            const trimmed = next.trim()
            if (trimmed && trimmed !== line.description) {
              onCommand({ type: 'update-budget-line', lineId: line.id, patch: { description: trimmed } })
            }
          }}
        />
        <InlineInput
          value={line.notes}
          ariaLabel={`${copy.budgetNotesLabel}, ${line.description}`}
          placeholder="Add note…"
          className="ui-inline-label-muted"
          onCommit={(next) => {
            if (next !== line.notes) {
              onCommand({ type: 'update-budget-line', lineId: line.id, patch: { notes: next } })
            }
          }}
        />
      </td>

      <td>
        <div className="ui-row-flex">
          <select
            className="ui-select-pill"
            aria-label={`${copy.budgetLinkModeLabel}, ${line.description}`}
            value={item.effectiveLinkKind}
            onChange={(e) => {
              const nextKind = e.target.value as BudgetLinkKind
              let nextTarget: string | null = null
              if (needsCastTarget(nextKind)) {
                nextTarget = castOptions.some((el) => el.id === line.linkedId)
                  ? (line.linkedId ?? null)
                  : (castOptions[0]?.id ?? null)
              } else if (nextKind === 'location-days') {
                nextTarget = locations.some((loc) => loc.id === line.linkedId)
                  ? (line.linkedId ?? null)
                  : (locations[0]?.id ?? null)
              }
              onCommand({
                type: 'update-budget-line',
                lineId: line.id,
                patch: {
                  linkedKind: nextKind,
                  linkedId: nextTarget,
                  ...(nextKind !== 'manual' ? { unit: 'day' } : {}),
                },
              })
            }}
          >
            {budgetLinkKinds.map((kind) => (
              <option key={kind} value={kind}>
                {budgetLinkLabels[kind]}
              </option>
            ))}
          </select>

          {needsCastTarget(item.effectiveLinkKind) ? (
            <select
              className="ui-select-pill"
              aria-label={`${copy.budgetLinkTargetCast}, ${line.description}`}
              value={line.linkedId ?? ''}
              onChange={(e) =>
                onCommand({
                  type: 'update-budget-line',
                  lineId: line.id,
                  patch: { linkedId: e.target.value || null },
                })
              }
            >
              <option value="">{copy.budgetPickTarget}</option>
              {castOptions.map((el) => (
                <option key={el.id} value={el.id}>
                  {el.castId !== undefined ? `${el.castId} ${el.name}` : el.name}
                </option>
              ))}
            </select>
          ) : null}

          {item.effectiveLinkKind === 'location-days' ? (
            <select
              className="ui-select-pill"
              aria-label={`${copy.budgetLinkTargetLocation}, ${line.description}`}
              value={line.linkedId ?? ''}
              onChange={(e) =>
                onCommand({
                  type: 'update-budget-line',
                  lineId: line.id,
                  patch: { linkedId: e.target.value || null },
                })
              }
            >
              <option value="">{copy.budgetPickTarget}</option>
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      </td>

      <td className="ui-sheet-num">
        {item.isLinked ? (
          <span className="budget-auto-badge" data-testid={`budget-line-qty-${line.id}`}>
            {fill(copy.budgetAutoQtyBadge, {
              qty: String(item.resolvedQuantity),
              unit: item.resolvedQuantity === 1 ? 'day' : 'days',
            })}
          </span>
        ) : (
          <SheetNumberCell
            value={line.quantity}
            ariaLabel={`${copy.budgetQuantityLabel}, ${line.description}`}
            onCommit={(next) => {
              if (next !== null) {
                onCommand({ type: 'update-budget-line', lineId: line.id, patch: { quantity: next } })
              }
            }}
          />
        )}
      </td>

      <td className="ui-sheet-num">
        <SheetNumberCell
          value={line.rate}
          ariaLabel={`${copy.budgetRateLabel}, ${line.description}`}
          onCommit={(next) => {
            if (next !== null) {
              onCommand({ type: 'update-budget-line', lineId: line.id, patch: { rate: next } })
            }
          }}
        />
      </td>

      <td>
        <select
          className="ui-select-pill"
          aria-label={`${copy.budgetUnitLabel}, ${line.description}`}
          value={line.unit}
          onChange={(e) =>
            onCommand({
              type: 'update-budget-line',
              lineId: line.id,
              patch: { unit: e.target.value as BudgetUnit },
            })
          }
        >
          {budgetUnits.map((itemUnit) => (
            <option key={itemUnit} value={itemUnit}>
              {budgetUnitLabels[itemUnit]}
            </option>
          ))}
        </select>
      </td>

      <td className="ui-sheet-num" data-testid={`budget-line-estimated-${line.id}`}>
        <strong>{money(item.estimated)}</strong>
      </td>

      <td className="ui-sheet-num">
        <SheetNumberCell
          value={line.actual}
          allowEmpty
          placeholder="—"
          ariaLabel={`${copy.budgetActualLabel}, ${line.description}`}
          onCommit={(next) =>
            onCommand({ type: 'update-budget-line', lineId: line.id, patch: { actual: next } })
          }
        />
      </td>

      <td className="ui-sheet-num">
        <strong
          style={{ color: item.variance < 0 ? 'var(--color-danger)' : undefined }}
          data-negative={item.variance < 0 ? 'true' : undefined}
        >
          {money(item.variance)}
        </strong>
      </td>

      <td>
        <button
          type="button"
          className="ui-ghost-cue"
          aria-label={`${copy.budgetRemoveLineAction}, ${line.description}`}
          title={copy.budgetRemoveLineAction}
          onClick={() => onCommand({ type: 'remove-budget-line', lineId: line.id })}
        >
          ×
        </button>
      </td>
    </tr>
  )
}

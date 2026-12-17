import { useMemo, useState } from 'react'
import { newId, type Project } from '../../model'
import { loadScriptFont } from '../../pdf/script'
import { saveStudioLegalPdf } from '../../pdf/studio-legal'
import {
  buildLegalTemplate,
  LEGAL_KIND_LABELS,
  LEGAL_STATUS_LABELS,
  studioLegalKinds,
  studioLegalStatuses,
  type StudioLegalDoc,
  type StudioLegalKind,
  type StudioLegalStatus,
} from '../../studio'
import { InlineInput, InlineTextarea, SegmentedControl } from '../controls'
import { ConfirmActionButton } from '../studio-primitives'
import type { StudioStoreHandle } from '../studio-store'

const STATUS_OPTIONS = studioLegalStatuses.map((s) => ({
  value: s,
  label: LEGAL_STATUS_LABELS[s],
}))

export function StudioLegal({
  studio,
  projects,
  initialDocId,
}: {
  studio: StudioStoreHandle
  projects: readonly Project[]
  initialDocId?: string | null
}) {
  const { workspace, dispatch } = studio
  const [selectedId, setSelectedId] = useState<string | null>(
    () => initialDocId ?? workspace.legalDocs[0]?.id ?? null,
  )

  const activeDoc = useMemo(() => {
    if (selectedId) {
      const hit = workspace.legalDocs.find((d) => d.id === selectedId)
      if (hit) return hit
    }
    return workspace.legalDocs[0] ?? null
  }, [selectedId, workspace.legalDocs])

  function createDoc(kind: StudioLegalKind) {
    const doc = buildLegalTemplate(kind, workspace.profile)
    dispatch({ type: 'add-legal-doc', doc }, `Created ${LEGAL_KIND_LABELS[kind]}`)
    setSelectedId(doc.id)
  }

  function patchDoc(patch: Partial<Omit<StudioLegalDoc, 'id'>>) {
    if (!activeDoc) return
    dispatch({ type: 'update-legal-doc', docId: activeDoc.id, patch })
  }

  function updateClause(clauseId: string, patch: { heading?: string; body?: string }) {
    if (!activeDoc) return
    const clauses = activeDoc.clauses.map((c) => (c.id === clauseId ? { ...c, ...patch } : c))
    patchDoc({ clauses })
  }

  function addClause() {
    if (!activeDoc) return
    const nextNum = activeDoc.clauses.length + 1
    patchDoc({
      clauses: [
        ...activeDoc.clauses,
        {
          id: newId(),
          heading: `${nextNum}. ADDITIONAL TERMS`,
          body: 'Describe any additional mutual understanding here.',
        },
      ],
    })
  }

  function removeClause(clauseId: string) {
    if (!activeDoc) return
    patchDoc({ clauses: activeDoc.clauses.filter((c) => c.id !== clauseId) })
  }

  async function handleExportPdf(): Promise<boolean> {
    if (!activeDoc) return false
    const fontBytes = await loadScriptFont()
    const result = await saveStudioLegalPdf(workspace.profile, activeDoc, fontBytes)
    return result === 'saved'
  }

  function applyContactPrefill(contactId: string) {
    const contact = studio.contacts.find((c) => c.id === contactId)
    if (!contact || !activeDoc) return
    const meta = workspace.crewMeta[contact.id]
    patchDoc({
      partyName: contact.name,
      partyRole: meta?.primaryRole || activeDoc.partyRole,
      partyEmail: contact.email ?? '',
      partyPhone: contact.phone ?? '',
      ...(meta?.dayRate
        ? {
            compensation: `$${meta.dayRate} / 10-hour day${meta.kitFee ? ` + $${meta.kitFee}/day kit fee` : ''}`,
          }
        : {}),
    })
  }

  function applyClientPrefill(clientId: string) {
    const client = workspace.clients.find((c) => c.id === clientId)
    if (!client || !activeDoc) return
    patchDoc({
      partyName: `${client.name} (${client.company})`,
      partyRole: 'Client',
      partyEmail: client.email,
      partyPhone: client.phone,
    })
  }

  return (
    <div className="studio-section-stack">
      <div className="studio-section-bar">
        <div>
          <h2 className="studio-section-heading">Legal &amp; Contractual Documents</h2>
          <p className="studio-section-sub">
            Click directly on the paper agreement to edit any clause, pre-fill from your roster, and export a clean print PDF.
          </p>
        </div>
        <div className="studio-bar-actions">
          {activeDoc ? (
            <>
              <SegmentedControl<StudioLegalStatus>
                value={activeDoc.status}
                options={STATUS_OPTIONS}
                ariaLabel="Document status"
                size="sm"
                onChange={(status) => patchDoc({ status })}
              />
              <ConfirmActionButton
                label="Export PDF"
                confirmedLabel="PDF Saved"
                busyLabel="Building PDF…"
                className="primary"
                onAction={handleExportPdf}
              />
            </>
          ) : null}
        </div>
      </div>

      {/* Template Picker Strip */}
      <div className="studio-template-strip" aria-label="New document templates">
        <span className="studio-quick-hint">New from template:</span>
        {studioLegalKinds.map((kind) => (
          <button
            key={kind}
            type="button"
            className="studio-chip-btn"
            onClick={() => createDoc(kind)}
          >
            + {LEGAL_KIND_LABELS[kind]}
          </button>
        ))}
      </div>

      {workspace.legalDocs.length === 0 ? (
        <div className="guided-empty-card studio-empty-card">
          <p>No agreements drafted yet.</p>
          <p className="help">
            Pick any template above — Deal Memo, Talent Release, Location Release, Client Agreement, NDA, or Gear Rental — to open a ready-to-edit document pre-filled with your Studio letterhead.
          </p>
        </div>
      ) : (
        <div className="studio-legal-layout">
          {/* Document Shelf */}
          <aside className="studio-legal-list" aria-label="Saved agreements">
            {workspace.legalDocs.map((doc) => {
              const selected = activeDoc?.id === doc.id
              return (
                <button
                  key={doc.id}
                  type="button"
                  className={['studio-legal-item', selected ? 'is-selected' : ''].filter(Boolean).join(' ')}
                  aria-current={selected ? 'true' : undefined}
                  onClick={() => setSelectedId(doc.id)}
                >
                  <span className="studio-legal-item-title">
                    {doc.title.trim() || LEGAL_KIND_LABELS[doc.kind]}
                  </span>
                  <span className="studio-legal-item-meta">
                    <span className={`studio-doc-badge studio-doc-${doc.status}`}>
                      {LEGAL_STATUS_LABELS[doc.status]}
                    </span>
                    <span>{doc.partyName.trim() || LEGAL_KIND_LABELS[doc.kind]}</span>
                  </span>
                </button>
              )
            })}
          </aside>

          {/* Live WYSIWYG Paper Agreement Canvas */}
          {activeDoc ? (
            <div className="studio-legal-canvas-col">
              {/* Quick Auto-Fill Strip */}
              <div className="studio-prefill-bar">
                <span className="studio-target-label">Auto-fill from studio:</span>
                {projects.length > 0 ? (
                  <select
                    className="studio-inline-select"
                    value=""
                    aria-label="Fill project title"
                    onChange={(e) => {
                      if (e.target.value) patchDoc({ projectTitle: e.target.value })
                    }}
                  >
                    <option value="">Pick Project…</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.title}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                ) : null}
                {studio.contacts.length > 0 ? (
                  <select
                    className="studio-inline-select"
                    value=""
                    aria-label="Fill crew member"
                    onChange={(e) => {
                      if (e.target.value) applyContactPrefill(e.target.value)
                    }}
                  >
                    <option value="">Pick Crew…</option>
                    {studio.contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                ) : null}
                {workspace.clients.length > 0 ? (
                  <select
                    className="studio-inline-select"
                    value=""
                    aria-label="Fill client"
                    onChange={(e) => {
                      if (e.target.value) applyClientPrefill(e.target.value)
                    }}
                  >
                    <option value="">Pick Client…</option>
                    {workspace.clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.company} ({c.name})
                      </option>
                    ))}
                  </select>
                ) : null}
                <button
                  type="button"
                  className="studio-mini-btn studio-mini-danger studio-prefill-delete"
                  onClick={() => {
                    const removed = activeDoc
                    dispatch({ type: 'remove-legal-doc', docId: removed.id }, `Deleted ${removed.title}`)
                    setSelectedId(null)
                  }}
                >
                  Delete Doc
                </button>
              </div>

              <article className="studio-paper-sheet" aria-label="Live agreement editor">
                <div className="studio-paper-letterhead-mini">
                  <strong>{workspace.profile.name.trim() || 'Your Production Studio'}</strong>
                  <span>
                    {[workspace.profile.phone, workspace.profile.email, workspace.profile.website]
                      .filter(Boolean)
                      .join(' · ') || 'Configure letterhead in Studio Identity'}
                  </span>
                </div>

                <InlineInput
                  value={activeDoc.title}
                  onCommit={(title) => patchDoc({ title })}
                  placeholder={LEGAL_KIND_LABELS[activeDoc.kind]}
                  ariaLabel="Document title"
                  className="studio-paper-title-input"
                />

                <div className="studio-paper-kv-grid">
                  <div className="studio-paper-kv">
                    <span className="studio-paper-kicker">Project / Production</span>
                    <InlineInput
                      value={activeDoc.projectTitle}
                      onCommit={(projectTitle) => patchDoc({ projectTitle })}
                      placeholder="Production title"
                      ariaLabel="Production title"
                      className="studio-paper-inline"
                    />
                  </div>
                  <div className="studio-paper-kv">
                    <span className="studio-paper-kicker">Effective Date</span>
                    <InlineInput
                      value={activeDoc.effectiveDate}
                      onCommit={(effectiveDate) => patchDoc({ effectiveDate })}
                      placeholder="YYYY-MM-DD"
                      ariaLabel="Effective date"
                      className="studio-paper-inline"
                    />
                  </div>
                  <div className="studio-paper-kv">
                    <span className="studio-paper-kicker">Counterparty Name</span>
                    <InlineInput
                      value={activeDoc.partyName}
                      onCommit={(partyName) => patchDoc({ partyName })}
                      placeholder="Crew, Talent, Owner, or Client name"
                      ariaLabel="Counterparty name"
                      className="studio-paper-inline"
                    />
                  </div>
                  <div className="studio-paper-kv">
                    <span className="studio-paper-kicker">Role / Capacity</span>
                    <InlineInput
                      value={activeDoc.partyRole}
                      onCommit={(partyRole) => patchDoc({ partyRole })}
                      placeholder="e.g. Gaffer, Lead Actor, Brand Client"
                      ariaLabel="Counterparty role"
                      className="studio-paper-inline"
                    />
                  </div>
                  <div className="studio-paper-kv">
                    <span className="studio-paper-kicker">Schedule / Dates</span>
                    <InlineInput
                      value={activeDoc.datesSummary}
                      onCommit={(datesSummary) => patchDoc({ datesSummary })}
                      placeholder="Shoot or rental dates"
                      ariaLabel="Schedule dates"
                      className="studio-paper-inline"
                    />
                  </div>
                  <div className="studio-paper-kv">
                    <span className="studio-paper-kicker">Compensation / Terms</span>
                    <InlineInput
                      value={activeDoc.compensation}
                      onCommit={(compensation) => patchDoc({ compensation })}
                      placeholder="Day rate, flat fee, or payment terms"
                      ariaLabel="Compensation terms"
                      className="studio-paper-inline"
                    />
                  </div>
                </div>

                <div className="studio-paper-divider" />

                <div className="studio-clause-list">
                  {activeDoc.clauses.map((clause) => (
                    <div key={clause.id} className="studio-clause-block">
                      <div className="studio-clause-head-row">
                        <InlineInput
                          value={clause.heading}
                          onCommit={(heading) => updateClause(clause.id, { heading })}
                          ariaLabel="Clause heading"
                          className="studio-clause-heading"
                        />
                        {activeDoc.clauses.length > 1 ? (
                          <button
                            type="button"
                            className="studio-clause-remove"
                            aria-label={`Remove ${clause.heading}`}
                            onClick={() => removeClause(clause.id)}
                          >
                            ×
                          </button>
                        ) : null}
                      </div>
                      <InlineTextarea
                        value={clause.body}
                        onCommit={(body) => updateClause(clause.id, { body })}
                        ariaLabel={`${clause.heading} text`}
                        rows={3}
                        className="studio-paper-inline studio-clause-body"
                      />
                    </div>
                  ))}
                  <button type="button" className="studio-chip-btn" onClick={addClause}>
                    + Add Clause
                  </button>
                </div>

                <div className="studio-paper-divider" />

                <div className="studio-paper-block">
                  <span className="studio-paper-kicker">Special Terms / Riders (Optional)</span>
                  <InlineTextarea
                    value={activeDoc.specialTerms}
                    onCommit={(specialTerms) => patchDoc({ specialTerms })}
                    placeholder="Add kit lists, overtime caps, parking notes, or custom riders…"
                    ariaLabel="Special terms"
                    rows={2}
                    className="studio-paper-inline"
                  />
                </div>

                <div className="studio-paper-kv-grid">
                  <div className="studio-paper-kv">
                    <span className="studio-paper-kicker">Governing Law</span>
                    <InlineInput
                      value={activeDoc.governingLaw}
                      onCommit={(governingLaw) => patchDoc({ governingLaw })}
                      placeholder="State / Jurisdiction"
                      ariaLabel="Governing law"
                      className="studio-paper-inline"
                    />
                  </div>
                </div>

                <p className="studio-paper-disclaimer">{workspace.profile.legalNotice}</p>
              </article>
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}

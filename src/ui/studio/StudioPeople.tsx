import { useMemo, useRef, useState, type ChangeEvent } from 'react'
import { parseContactsCsv } from '../../export/contacts-csv'
import { contactSchema, newId, type Command, type Contact, type Project } from '../../model'
import {
  defaultCrewMeta,
  parseClientQuickInput,
  parseCrewQuickInput,
  type StudioClient,
  type StudioCrewMeta,
  type StudioLocation,
} from '../../studio'
import { InlineInput, InlineTextarea, SegmentedControl } from '../controls'
import { ConfirmActionButton, QuickCaptureBar } from '../studio-primitives'
import type { StudioStoreHandle } from '../studio-store'

type PeopleTab = 'crew' | 'clients' | 'locations'

const PEOPLE_TABS = [
  { value: 'crew' as const, label: 'Crew & Contacts' },
  { value: 'clients' as const, label: 'Clients' },
  { value: 'locations' as const, label: 'Locations' },
]

export function StudioPeople({
  studio,
  projects,
  onProjectCommand,
  onDraftLegal,
}: {
  studio: StudioStoreHandle
  projects: readonly Project[]
  onProjectCommand: (projectId: string, command: Command) => Promise<unknown>
  onDraftLegal: (prefill: {
    kind: 'deal-memo' | 'client-agreement' | 'location-release'
    partyName: string
    partyRole: string
    partyEmail: string
    partyPhone: string
    compensation?: string
  }) => void
}) {
  const [tab, setTab] = useState<PeopleTab>('crew')
  const [search, setSearch] = useState('')
  const [targetProjectId, setTargetProjectId] = useState<string>(() => projects[0]?.id ?? '')
  const csvRef = useRef<HTMLInputElement>(null)

  const activeProjects = useMemo(() => projects.filter((p) => !p.archived), [projects])
  const effectiveProjectId =
    activeProjects.some((p) => p.id === targetProjectId) ? targetProjectId : (activeProjects[0]?.id ?? '')

  const workedProjectsByContact = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const proj of projects) {
      for (const ref of proj.contacts) {
        const list = map.get(ref.contactId) ?? []
        if (!list.includes(proj.title)) list.push(proj.title)
        map.set(ref.contactId, list)
      }
    }
    return map
  }, [projects])

  const query = search.trim().toLowerCase()

  const filteredContacts = useMemo(() => {
    if (!query) return studio.contacts
    return studio.contacts.filter((c) => {
      const meta = studio.workspace.crewMeta[c.id]
      return (
        c.name.toLowerCase().includes(query) ||
        (c.email ?? '').toLowerCase().includes(query) ||
        (meta?.primaryRole ?? '').toLowerCase().includes(query) ||
        (meta?.department ?? '').toLowerCase().includes(query) ||
        (meta?.gearOwned ?? '').toLowerCase().includes(query)
      )
    })
  }, [query, studio.contacts, studio.workspace.crewMeta])

  const filteredClients = useMemo(() => {
    if (!query) return studio.workspace.clients
    return studio.workspace.clients.filter(
      (c) =>
        c.name.toLowerCase().includes(query) ||
        c.company.toLowerCase().includes(query) ||
        c.email.toLowerCase().includes(query) ||
        c.brandNotes.toLowerCase().includes(query),
    )
  }, [query, studio.workspace.clients])

  const filteredLocations = useMemo(() => {
    if (!query) return studio.workspace.locations
    return studio.workspace.locations.filter(
      (l) =>
        l.name.toLowerCase().includes(query) ||
        l.address.toLowerCase().includes(query) ||
        l.scoutingNotes.toLowerCase().includes(query),
    )
  }, [query, studio.workspace.locations])

  async function addCrewFromQuickBar(raw: string): Promise<boolean> {
    const parsed = parseCrewQuickInput(raw)
    if (!parsed) return false
    const id = newId()
    const contact: Contact = contactSchema.parse({
      id,
      name: parsed.name,
      notes: '',
      shareOnCallSheet: 'name-role-phone',
      ...(parsed.email ? { email: parsed.email } : {}),
    })
    await studio.upsertContactRecord(contact)
    studio.dispatch(
      {
        type: 'upsert-crew-meta',
        contactId: id,
        patch: {
          primaryRole: parsed.role,
          dayRate: parsed.dayRate,
          gearOwned: parsed.gearOwned,
        },
      },
      `Added ${parsed.name}`,
    )
    return true
  }

  async function importContactsCsv(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const text = await file.text()
    const parsed = parseContactsCsv(text)
    if (parsed.rows.length === 0) return
    for (const row of parsed.rows) {
      await studio.upsertContactRecord(row.contact)
      if (row.role || row.department) {
        studio.dispatch({
          type: 'upsert-crew-meta',
          contactId: row.contact.id,
          patch: {
            ...(row.role ? { primaryRole: row.role } : {}),
            ...(row.department ? { department: row.department } : {}),
          },
        })
      }
    }
    studio.notifyQuiet(`Imported ${parsed.rows.length} contacts from CSV`, false)
  }

  function addClientFromQuickBar(raw: string): boolean {
    const parsed = parseClientQuickInput(raw)
    if (!parsed) return false
    const client: StudioClient = {
      id: newId(),
      name: parsed.name,
      company: parsed.company,
      email: parsed.email,
      phone: '',
      website: '',
      brandNotes: '',
      tags: [],
      notes: '',
    }
    studio.dispatch({ type: 'add-client', client }, `Added client ${client.company}`)
    return true
  }

  function addLocationFromQuickBar(raw: string): boolean {
    const trimmed = raw.trim()
    if (!trimmed) return false
    const location: StudioLocation = {
      id: newId(),
      name: trimmed,
      address: '',
      parking: '',
      contactName: '',
      contactPhone: '',
      contactEmail: '',
      dayFee: '',
      powerNotes: '',
      scoutingNotes: '',
      tags: [],
    }
    studio.dispatch({ type: 'add-studio-location', location }, `Saved location ${trimmed}`)
    return true
  }

  async function sendContactToProject(contact: Contact, meta: StudioCrewMeta): Promise<boolean> {
    const proj = activeProjects.find((p) => p.id === effectiveProjectId)
    if (!proj) return false
    const deptName = meta.department.trim() || 'Production'
    const existingDept = (proj.departments ?? []).find(
      (d) => d.name.toLowerCase() === deptName.toLowerCase(),
    )
    const deptId = existingDept?.id ?? newId()
    if (!existingDept) {
      await onProjectCommand(proj.id, {
        type: 'add-department',
        department: {
          id: deptId,
          name: deptName,
          roles: meta.primaryRole.trim() ? [meta.primaryRole.trim()] : ['Crew'],
        },
      })
    }
    await onProjectCommand(proj.id, {
      type: 'add-contact-ref',
      ref: {
        contactId: contact.id,
        departmentId: deptId,
        role: meta.primaryRole.trim() || 'Crew',
      },
    })
    studio.notifyQuiet(`Added ${contact.name} to ${proj.title}`, false)
    return true
  }

  async function sendLocationToProject(loc: StudioLocation): Promise<boolean> {
    const proj = activeProjects.find((p) => p.id === effectiveProjectId)
    if (!proj) return false
    await onProjectCommand(proj.id, {
      type: 'add-location',
      location: {
        id: newId(),
        name: loc.name,
        address: loc.address,
        parking: loc.parking,
        scoutingNotes: [loc.scoutingNotes, loc.powerNotes ? `Power: ${loc.powerNotes}` : '', loc.dayFee ? `Fee: ${loc.dayFee}` : '']
          .filter(Boolean)
          .join('\n'),
      },
    })
    studio.notifyQuiet(`Sent ${loc.name} to ${proj.title}`, false)
    return true
  }

  return (
    <div className="studio-section-stack">
      <div className="studio-section-bar">
        <div>
          <h2 className="studio-section-heading">Crew, Clients &amp; Locations</h2>
          <p className="studio-section-sub">
            Your permanent studio rolodex. Click any detail to edit inline or push people &amp; locations straight into a shoot.
          </p>
        </div>
        <div className="studio-bar-actions">
          <SegmentedControl<PeopleTab>
            value={tab}
            options={PEOPLE_TABS}
            ariaLabel="Directory view"
            onChange={setTab}
          />
        </div>
      </div>

      {/* Filter + Target Project Strip */}
      <div className="studio-toolbar-row">
        <input
          type="search"
          className="studio-search-input"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={
            tab === 'crew'
              ? 'Filter crew by name, role, department, or gear owned…'
              : tab === 'clients'
                ? 'Filter clients by company, contact, or notes…'
                : 'Filter saved locations by name or address…'
          }
          aria-label="Filter directory"
        />
        {activeProjects.length > 0 && tab !== 'clients' ? (
          <label className="studio-target-select-wrap">
            <span className="studio-target-label">Send to:</span>
            <select
              className="studio-target-select"
              value={effectiveProjectId}
              onChange={(e) => setTargetProjectId(e.target.value)}
            >
              {activeProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {tab === 'crew' ? (
          <>
            <input
              ref={csvRef}
              type="file"
              accept=".csv,text/csv"
              className="file-input"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => void importContactsCsv(e)}
            />
            <button
              type="button"
              className="studio-tactile-btn"
              onClick={() => csvRef.current?.click()}
            >
              Import CSV
            </button>
          </>
        ) : null}
      </div>

      {/* CREW TAB */}
      {tab === 'crew' ? (
        <>
          <QuickCaptureBar
            placeholder="Quick add crew: Maya Lin - Gaffer $750/d +3ton grip truck maya@studio.co"
            ariaLabel="Quick add crew member"
            submitLabel="Add Crew"
            hint="Type name, - Role, $rate/d, +gear owned, or email — or click a starter:"
            chips={[
              { label: '+ Gaffer', fillText: 'New Gaffer - Gaffer $750/d +Lighting Van' },
              { label: '+ Sound Mixer', fillText: 'New Mixer - Production Sound $700/d +Sound Package' },
              { label: '+ 1st AC', fillText: 'New 1st AC - 1st AC $650/d +Follow Focus' },
            ]}
            onSubmit={(val) => {
              void addCrewFromQuickBar(val)
              return true
            }}
          />

          {filteredContacts.length === 0 ? (
            <div className="guided-empty-card studio-empty-card">
              <p>No crew members saved yet.</p>
              <p className="help">
                Type a name above, drop in an existing contacts CSV, or load the Sample Studio to explore pre-filled dossiers.
              </p>
              <div className="studio-empty-actions">
                <ConfirmActionButton
                  label="Load Sample Studio"
                  confirmedLabel="Loaded"
                  className="primary"
                  onAction={async () => {
                    await studio.loadSampleStudio()
                  }}
                />
              </div>
            </div>
          ) : (
            <div className="studio-dossier-grid">
              {filteredContacts.map((contact) => {
                const meta = studio.workspace.crewMeta[contact.id] ?? defaultCrewMeta(contact.id)
                const workedOn = workedProjectsByContact.get(contact.id) ?? []
                return (
                  <article key={contact.id} className="studio-dossier-card">
                    <div className="studio-dossier-head">
                      <div className="studio-dossier-title-group">
                        <InlineInput
                          value={contact.name}
                          onCommit={(name) => {
                            if (!name.trim()) return
                            void studio.upsertContactRecord({ ...contact, name: name.trim() })
                          }}
                          ariaLabel="Crew name"
                          className="studio-dossier-name"
                        />
                        <div className="studio-dossier-role-row">
                          <InlineInput
                            value={meta.primaryRole}
                            onCommit={(primaryRole) =>
                              studio.dispatch({
                                type: 'upsert-crew-meta',
                                contactId: contact.id,
                                patch: { primaryRole },
                              })
                            }
                            placeholder="Primary role (e.g. Gaffer)"
                            ariaLabel="Primary role"
                            className="studio-dossier-role"
                          />
                          <InlineInput
                            value={meta.department}
                            onCommit={(department) =>
                              studio.dispatch({
                                type: 'upsert-crew-meta',
                                contactId: contact.id,
                                patch: { department },
                              })
                            }
                            placeholder="Dept"
                            ariaLabel="Department"
                            className="studio-dossier-dept"
                          />
                        </div>
                      </div>
                      <div className="studio-rate-badge">
                        <span className="studio-rate-prefix">$</span>
                        <InlineInput
                          value={meta.dayRate ? String(meta.dayRate) : ''}
                          onCommit={(raw) => {
                            const n = Math.max(0, Number.parseFloat(raw) || 0)
                            studio.dispatch({
                              type: 'upsert-crew-meta',
                              contactId: contact.id,
                              patch: { dayRate: n },
                            })
                          }}
                          placeholder="0"
                          type="number"
                          inputMode="decimal"
                          ariaLabel="Day rate"
                          className="studio-rate-input"
                        />
                        <span className="studio-rate-suffix">/day</span>
                      </div>
                    </div>

                    <div className="studio-dossier-meta-row">
                      <InlineInput
                        value={contact.phone ?? ''}
                        onCommit={(phone) =>
                          void studio.upsertContactRecord({
                            ...contact,
                            phone: phone.trim() || undefined,
                          })
                        }
                        placeholder="Phone"
                        type="tel"
                        ariaLabel="Phone"
                        className="studio-subtle-field"
                      />
                      <InlineInput
                        value={contact.email ?? ''}
                        onCommit={(email) =>
                          void studio.upsertContactRecord({
                            ...contact,
                            email: email.trim() || undefined,
                          })
                        }
                        placeholder="Email"
                        type="email"
                        ariaLabel="Email"
                        className="studio-subtle-field"
                      />
                    </div>

                    <InlineInput
                      value={meta.gearOwned}
                      onCommit={(gearOwned) =>
                        studio.dispatch({
                          type: 'upsert-crew-meta',
                          contactId: contact.id,
                          patch: { gearOwned },
                        })
                      }
                      placeholder="+ Gear owned / kit notes (e.g. 3-ton van, Sound Devices 833)"
                      ariaLabel="Gear owned"
                      className="studio-subtle-field"
                    />

                    {/* Tactile Compliance Chips */}
                    <div className="studio-pill-row">
                      <button
                        type="button"
                        className={['studio-flag-pill', meta.w9OnFile ? 'is-on' : ''].filter(Boolean).join(' ')}
                        aria-pressed={meta.w9OnFile}
                        onClick={() =>
                          studio.dispatch({
                            type: 'upsert-crew-meta',
                            contactId: contact.id,
                            patch: { w9OnFile: !meta.w9OnFile },
                          })
                        }
                      >
                        {meta.w9OnFile ? '✓ W-9' : 'W-9'}
                      </button>
                      <button
                        type="button"
                        className={['studio-flag-pill', meta.coiOnFile ? 'is-on' : ''].filter(Boolean).join(' ')}
                        aria-pressed={meta.coiOnFile}
                        onClick={() =>
                          studio.dispatch({
                            type: 'upsert-crew-meta',
                            contactId: contact.id,
                            patch: { coiOnFile: !meta.coiOnFile },
                          })
                        }
                      >
                        {meta.coiOnFile ? '✓ COI' : 'COI'}
                      </button>
                      <button
                        type="button"
                        className={['studio-flag-pill', meta.ndaOnFile ? 'is-on' : ''].filter(Boolean).join(' ')}
                        aria-pressed={meta.ndaOnFile}
                        onClick={() =>
                          studio.dispatch({
                            type: 'upsert-crew-meta',
                            contactId: contact.id,
                            patch: { ndaOnFile: !meta.ndaOnFile },
                          })
                        }
                      >
                        {meta.ndaOnFile ? '✓ NDA' : 'NDA'}
                      </button>
                      {workedOn.slice(0, 2).map((projTitle) => (
                        <span key={projTitle} className="meta-pill">
                          {projTitle}
                        </span>
                      ))}
                    </div>

                    <div className="studio-dossier-footer">
                      {activeProjects.length > 0 ? (
                        <ConfirmActionButton
                          label="+ Add to Project"
                          confirmedLabel="Added"
                          className="studio-mini-btn"
                          onAction={() => sendContactToProject(contact, meta)}
                        />
                      ) : null}
                      <button
                        type="button"
                        className="studio-mini-btn studio-tactile-btn"
                        onClick={() =>
                          onDraftLegal({
                            kind: 'deal-memo',
                            partyName: contact.name,
                            partyRole: meta.primaryRole || 'Crew',
                            partyEmail: contact.email ?? '',
                            partyPhone: contact.phone ?? '',
                            compensation: meta.dayRate
                              ? `$${meta.dayRate} / 10-hour day${meta.kitFee ? ` + $${meta.kitFee}/day kit fee` : ''}`
                              : undefined,
                          })
                        }
                      >
                        Draft Deal Memo
                      </button>
                      <button
                        type="button"
                        className="studio-mini-btn studio-mini-danger"
                        onClick={() => void studio.removeContactRecord(contact.id, `Removed ${contact.name}`)}
                      >
                        Remove
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </>
      ) : null}

      {/* CLIENTS TAB */}
      {tab === 'clients' ? (
        <>
          <QuickCaptureBar
            placeholder="Quick add client: Sarah Chen @Apex Running sarah@apex.co"
            ariaLabel="Quick add client"
            submitLabel="Add Client"
            hint="Type contact name, @Company, and optional email:"
            chips={[
              { label: '+ Commercial Brand', fillText: 'Alex Rivera @Brand Co alex@brand.example' },
              { label: '+ Agency Producer', fillText: 'Jordan Kim @Creative Agency jordan@agency.example' },
            ]}
            onSubmit={addClientFromQuickBar}
          />

          {filteredClients.length === 0 ? (
            <div className="guided-empty-card studio-empty-card">
              <p>No clients added yet.</p>
              <p className="help">
                Add your first client above to keep brand notes, contacts, and agreements together.
              </p>
            </div>
          ) : (
            <div className="studio-dossier-grid">
              {filteredClients.map((client) => (
                <article key={client.id} className="studio-dossier-card">
                  <div className="studio-dossier-head">
                    <div className="studio-dossier-title-group">
                      <InlineInput
                        value={client.company}
                        onCommit={(company) =>
                          studio.dispatch({ type: 'update-client', clientId: client.id, patch: { company } })
                        }
                        placeholder="Company / Brand"
                        ariaLabel="Client company"
                        className="studio-dossier-name"
                      />
                      <InlineInput
                        value={client.name}
                        onCommit={(name) =>
                          studio.dispatch({ type: 'update-client', clientId: client.id, patch: { name } })
                        }
                        placeholder="Primary contact"
                        ariaLabel="Client contact name"
                        className="studio-dossier-role"
                      />
                    </div>
                  </div>
                  <div className="studio-dossier-meta-row">
                    <InlineInput
                      value={client.email}
                      onCommit={(email) =>
                        studio.dispatch({ type: 'update-client', clientId: client.id, patch: { email } })
                      }
                      placeholder="Email"
                      type="email"
                      ariaLabel="Client email"
                      className="studio-subtle-field"
                    />
                    <InlineInput
                      value={client.phone}
                      onCommit={(phone) =>
                        studio.dispatch({ type: 'update-client', clientId: client.id, patch: { phone } })
                      }
                      placeholder="Phone"
                      type="tel"
                      ariaLabel="Client phone"
                      className="studio-subtle-field"
                    />
                  </div>
                  <InlineTextarea
                    value={client.brandNotes}
                    onCommit={(brandNotes) =>
                      studio.dispatch({ type: 'update-client', clientId: client.id, patch: { brandNotes } })
                    }
                    placeholder="Visual style, delivery specs, billing preferences…"
                    ariaLabel="Brand notes"
                    rows={2}
                    className="studio-subtle-field"
                  />
                  <div className="studio-dossier-footer">
                    <button
                      type="button"
                      className="studio-mini-btn studio-tactile-btn"
                      onClick={() =>
                        onDraftLegal({
                          kind: 'client-agreement',
                          partyName: `${client.name} (${client.company})`,
                          partyRole: 'Client',
                          partyEmail: client.email,
                          partyPhone: client.phone,
                        })
                      }
                    >
                      Draft Agreement
                    </button>
                    <button
                      type="button"
                      className="studio-mini-btn studio-mini-danger"
                      onClick={() =>
                        studio.dispatch({ type: 'remove-client', clientId: client.id }, `Removed ${client.company}`)
                      }
                    >
                      Remove
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      ) : null}

      {/* LOCATIONS TAB */}
      {tab === 'locations' ? (
        <>
          <QuickCaptureBar
            placeholder="Quick save reusable studio location (e.g. Old Foundry Brick Loft)"
            ariaLabel="Quick add studio location"
            submitLabel="Save Location"
            chips={[
              { label: '+ Cyc Stage', fillText: 'Local Cyc & Insert Stage' },
              { label: '+ Daylight Loft', fillText: 'Eastside Daylight Loft' },
            ]}
            onSubmit={addLocationFromQuickBar}
          />

          {filteredLocations.length === 0 ? (
            <div className="guided-empty-card studio-empty-card">
              <p>No reusable locations saved yet.</p>
              <p className="help">
                Save your favorite stages, studios, and go-to locations once so you can drop them into any future shoot.
              </p>
            </div>
          ) : (
            <div className="studio-dossier-grid">
              {filteredLocations.map((loc) => (
                <article key={loc.id} className="studio-dossier-card">
                  <div className="studio-dossier-head">
                    <div className="studio-dossier-title-group">
                      <InlineInput
                        value={loc.name}
                        onCommit={(name) =>
                          studio.dispatch({
                            type: 'update-studio-location',
                            locationId: loc.id,
                            patch: { name },
                          })
                        }
                        ariaLabel="Location name"
                        className="studio-dossier-name"
                      />
                      <InlineInput
                        value={loc.address}
                        onCommit={(address) =>
                          studio.dispatch({
                            type: 'update-studio-location',
                            locationId: loc.id,
                            patch: { address },
                          })
                        }
                        placeholder="Address"
                        ariaLabel="Location address"
                        className="studio-dossier-role"
                      />
                    </div>
                  </div>
                  <div className="studio-dossier-meta-row">
                    <InlineInput
                      value={loc.dayFee}
                      onCommit={(dayFee) =>
                        studio.dispatch({
                          type: 'update-studio-location',
                          locationId: loc.id,
                          patch: { dayFee },
                        })
                      }
                      placeholder="Day fee (e.g. $950/day)"
                      ariaLabel="Location day fee"
                      className="studio-subtle-field"
                    />
                    <InlineInput
                      value={loc.contactName}
                      onCommit={(contactName) =>
                        studio.dispatch({
                          type: 'update-studio-location',
                          locationId: loc.id,
                          patch: { contactName },
                        })
                      }
                      placeholder="Owner / Rep"
                      ariaLabel="Location contact"
                      className="studio-subtle-field"
                    />
                  </div>
                  <InlineInput
                    value={loc.powerNotes}
                    onCommit={(powerNotes) =>
                      studio.dispatch({
                        type: 'update-studio-location',
                        locationId: loc.id,
                        patch: { powerNotes },
                      })
                    }
                    placeholder="Power & truck parking notes"
                    ariaLabel="Power notes"
                    className="studio-subtle-field"
                  />
                  <InlineTextarea
                    value={loc.scoutingNotes}
                    onCommit={(scoutingNotes) =>
                      studio.dispatch({
                        type: 'update-studio-location',
                        locationId: loc.id,
                        patch: { scoutingNotes },
                      })
                    }
                    placeholder="Light direction, sound issues, load-in notes…"
                    ariaLabel="Scouting notes"
                    rows={2}
                    className="studio-subtle-field"
                  />
                  <div className="studio-dossier-footer">
                    {activeProjects.length > 0 ? (
                      <ConfirmActionButton
                        label="+ Send to Project"
                        confirmedLabel="Sent"
                        className="studio-mini-btn"
                        onAction={() => sendLocationToProject(loc)}
                      />
                    ) : null}
                    <button
                      type="button"
                      className="studio-mini-btn studio-tactile-btn"
                      onClick={() =>
                        onDraftLegal({
                          kind: 'location-release',
                          partyName: loc.contactName || loc.name,
                          partyRole: `Property Owner — ${loc.name}`,
                          partyEmail: loc.contactEmail,
                          partyPhone: loc.contactPhone,
                          compensation: loc.dayFee || undefined,
                        })
                      }
                    >
                      Draft Release
                    </button>
                    <button
                      type="button"
                      className="studio-mini-btn studio-mini-danger"
                      onClick={() =>
                        studio.dispatch(
                          { type: 'remove-studio-location', locationId: loc.id },
                          `Removed ${loc.name}`,
                        )
                      }
                    >
                      Remove
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      ) : null}
    </div>
  )
}

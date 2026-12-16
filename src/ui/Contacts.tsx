import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { emailProblem, phoneProblem } from '../contacts/check'
import { parseContactsCsv, saveContactsCsv } from '../export/contacts-csv'
import {
  contactSchema,
  newId,
  shareModes,
  type AtomicCommand,
  type Command,
  type Contact,
  type Department,
  type Project,
  type ShareOnCallSheet,
} from '../model'
import { crewListPdf, saveCrewListPdf } from '../pdf/crew-list'
import { loadScriptFont } from '../pdf/script'
import {
  deleteCompanyDepartment,
  deleteContact,
  getMedia,
  listCompanyDepartments,
  listContacts,
  saveCompanyDepartment,
  saveContact,
  saveMedia,
} from '../store/db'
import { SegmentedControl, SegmentedRadioGroup } from './controls'
import { copy, fill } from './copy'
import { setExporting as markExporting } from './update'

const shareLabel: Record<ShareOnCallSheet, string> = {
  'name-role': copy.shareNameRole,
  'name-role-phone': copy.shareNameRolePhone,
  'name-role-phone-email': copy.shareNameRolePhoneEmail,
}

const shareOptions = shareModes.map((mode) => ({
  value: mode,
  label: shareLabel[mode],
}))

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase()
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase()
}

export function Contacts({
  project,
  projects,
  onCommand,
}: {
  project: Project | undefined
  projects: Project[] | null
  onCommand: (projectId: string, command: Command) => Promise<unknown>
}) {
  const [contacts, setContacts] = useState<Contact[] | null>(null)
  const [company, setCompany] = useState<Department[] | null>(null)
  const [status, setStatus] = useState('')
  const [toolsStatus, setToolsStatus] = useState('')
  const [filterScope, setFilterScope] = useState<'all' | 'project'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [watermark, setWatermark] = useState('')
  const [exportingCrew, setExportingCrew] = useState(false)
  const csvInputRef = useRef<HTMLInputElement>(null)
  const [projectDepartmentName, setProjectDepartmentName] = useState('')
  const [companyDepartmentName, setCompanyDepartmentName] = useState('')
  const [roleDraft, setRoleDraft] = useState<Record<string, string>>({})
  const projDeptInputId = useId()
  const compDeptInputId = useId()

  useEffect(() => {
    let cancel = false
    listContacts()
      .then((rows) => {
        if (!cancel) setContacts(sortByName(rows))
      })
      .catch(() => {
        if (!cancel) setContacts([])
      })
    return () => {
      cancel = true
    }
  }, [])

  useEffect(() => {
    let cancel = false
    listCompanyDepartments()
      .then((rows) => {
        if (!cancel) setCompany(rows)
      })
      .catch(() => {
        if (!cancel) setCompany([])
      })
    return () => {
      cancel = true
    }
  }, [])

  const assignedSet = useMemo(
    () => new Set((project?.contacts ?? []).map((ref) => ref.contactId)),
    [project?.contacts],
  )

  const departmentById = useMemo(
    () => new Map((project?.departments ?? []).map((dept) => [dept.id, dept.name])),
    [project?.departments],
  )

  const visibleContacts = useMemo(() => {
    const list = contacts ?? []
    const scoped =
      project && filterScope === 'project'
        ? list.filter((contact) => assignedSet.has(contact.id))
        : list
    const needle = searchQuery.trim().toLowerCase()
    if (!needle) return scoped
    return scoped.filter((contact) => {
      const refs = (project?.contacts ?? [])
        .filter((ref) => ref.contactId === contact.id)
        .map((ref) => `${departmentById.get(ref.departmentId) ?? ''} ${ref.role}`)
        .join(' ')
      const hay = [contact.name, contact.phone ?? '', contact.email ?? '', contact.notes, refs]
        .join(' ')
        .toLowerCase()
      return hay.includes(needle)
    })
  }, [assignedSet, contacts, departmentById, filterScope, project, searchQuery])

  if (contacts === null || company === null) {
    return (
      <section
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--space-4)',
          width: '100%',
        }}
      />
    )
  }

  function replaceContact(next: Contact) {
    setContacts((rows) => sortByName((rows ?? []).map((row) => (row.id === next.id ? next : row))))
  }

  async function addProjectDepartment() {
    if (!project) return
    const name = projectDepartmentName.trim()
    if (!name || nameTaken(project.departments ?? [], name)) return
    await onCommand(project.id, {
      type: 'add-department',
      department: { id: newId(), name, roles: [] },
    })
    setProjectDepartmentName('')
  }

  async function addProjectRole(department: Department) {
    if (!project) return
    const role = (roleDraft[department.id] ?? '').trim()
    if (!role || roleTaken(department.roles, role)) return
    await onCommand(project.id, {
      type: 'update-department',
      departmentId: department.id,
      patch: { roles: [...department.roles, role] },
    })
    setRoleDraft((current) => ({ ...current, [department.id]: '' }))
  }

  async function removeProjectDepartment(departmentId: string) {
    if (!project) return
    await onCommand(project.id, { type: 'remove-department', departmentId })
  }

  async function addCompanyDepartment() {
    if (!company) return
    const name = companyDepartmentName.trim()
    if (!name || nameTaken(company, name)) return
    const department: Department = { id: newId(), name, roles: [] }
    await saveCompanyDepartment(department)
    setCompany((rows) => sortByName([...(rows ?? []), department]))
    setCompanyDepartmentName('')
  }

  async function addCompanyRole(department: Department) {
    const role = (roleDraft[department.id] ?? '').trim()
    if (!role || roleTaken(department.roles, role)) return
    const next: Department = { ...department, roles: [...department.roles, role] }
    await saveCompanyDepartment(next)
    setCompany((rows) => (rows ?? []).map((item) => (item.id === next.id ? next : item)))
    setRoleDraft((current) => ({ ...current, [department.id]: '' }))
  }

  async function removeCompanyDepartment(departmentId: string) {
    await deleteCompanyDepartment(departmentId)
    setCompany((rows) => (rows ?? []).filter((item) => item.id !== departmentId))
  }

  async function copyOntoProject(department: Department) {
    if (!project || placed(project.departments ?? [], department)) return
    await onCommand(project.id, { type: 'add-department', department })
  }

  async function onImportCsv(file: File | undefined) {
    if (!file || !contacts) return
    const text = await file.text()
    const parsed = parseContactsCsv(text)
    if (csvInputRef.current) csvInputRef.current.value = ''

    const nextList = [...contacts]
    let added = 0
    let updated = 0
    const projectCommands: AtomicCommand[] = []
    const projectDepts = [...(project?.departments ?? [])]
    const existingRefs = new Set(
      (project?.contacts ?? []).map((ref) => `${ref.contactId}\0${ref.departmentId}\0${ref.role.toLowerCase()}`),
    )

    for (const row of parsed.rows) {
      const match = findMatchingContact(nextList, row.contact)
      let savedContact: Contact
      if (match) {
        savedContact = contactSchema.parse({
          ...match,
          name: row.contact.name,
          phone: row.contact.phone ?? match.phone,
          email: row.contact.email ?? match.email,
          notes: row.contact.notes || match.notes,
          shareOnCallSheet: row.contact.shareOnCallSheet,
        })
        await saveContact(savedContact)
        const index = nextList.findIndex((item) => item.id === savedContact.id)
        if (index >= 0) nextList[index] = savedContact
        updated += 1
      } else {
        savedContact = row.contact
        await saveContact(savedContact)
        nextList.push(savedContact)
        added += 1
      }

      if (project && row.department && row.role) {
        const deptName = row.department.split(';')[0]?.trim() ?? ''
        const roleName = row.role.split(';')[0]?.trim() ?? ''
        if (deptName && roleName) {
          let dept = projectDepts.find((item) => item.name.trim().toLowerCase() === deptName.toLowerCase())
          if (!dept) {
            dept = { id: newId(), name: deptName, roles: [roleName] }
            projectDepts.push(dept)
            projectCommands.push({ type: 'add-department', department: dept })
          } else if (!dept.roles.some((item) => item.trim().toLowerCase() === roleName.toLowerCase())) {
            dept = { ...dept, roles: [...dept.roles, roleName] }
            const deptIndex = projectDepts.findIndex((item) => item.id === dept!.id)
            if (deptIndex >= 0) projectDepts[deptIndex] = dept
            projectCommands.push({
              type: 'update-department',
              departmentId: dept.id,
              patch: { roles: dept.roles },
            })
          }
          const refKey = `${savedContact.id}\0${dept.id}\0${roleName.toLowerCase()}`
          if (!existingRefs.has(refKey)) {
            existingRefs.add(refKey)
            projectCommands.push({
              type: 'add-contact-ref',
              ref: { contactId: savedContact.id, departmentId: dept.id, role: roleName },
            })
          }
        }
      }
    }

    if (project && projectCommands.length > 0) {
      await onCommand(
        project.id,
        projectCommands.length === 1 ? projectCommands[0]! : { type: 'batch', commands: projectCommands },
      )
    }

    setContacts(sortByName(nextList))
    setToolsStatus(
      fill(copy.contactsCsvImported, {
        added: String(added),
        updated: String(updated),
        skipped: String(parsed.skipped),
      }),
    )
  }

  async function onExportCsv() {
    if (!contacts) return
    const result = await saveContactsCsv(visibleContacts, project)
    if (result === 'saved') setToolsStatus(copy.contactsCsvExported)
  }

  async function onExportCrewPdf() {
    if (!contacts || exportingCrew) return
    setExportingCrew(true)
    markExporting(true)
    try {
      const fontBytes = await loadScriptFont()
      const bytes = await crewListPdf(project, visibleContacts, fontBytes, { watermark })
      const result = await saveCrewListPdf(bytes, project?.title)
      if (result === 'saved') setToolsStatus(copy.crewListSaved)
    } catch {
      setToolsStatus(copy.pdfFailed)
    } finally {
      setExportingCrew(false)
      markExporting(false)
    }
  }

  return (
    <section
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-4)',
        width: '100%',
        minWidth: 0,
      }}
    >
      <div className="ui-row-between">
        <p className="help" style={{ margin: 0 }}>
          {copy.deviceContactsNote}
        </p>
        <div className="ui-row-flex">
          {project ? (
            <SegmentedControl
              value={filterScope}
              ariaLabel="Contacts filter"
              size="sm"
              options={[
                { value: 'all', label: copy.contactsFilterAll },
                { value: 'project', label: copy.contactsFilterProject },
              ]}
              onChange={setFilterScope}
            />
          ) : null}
          <label className="ui-search-pill">
            <span className="sr-only">Search contacts</span>
            <input
              type="search"
              placeholder="Search contacts…"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
          </label>
        </div>
      </div>

      <AddContactForm
        status={status}
        onStatus={setStatus}
        onAdded={(contact) => setContacts((rows) => sortByName([...(rows ?? []), contact]))}
      />

      {contacts.length === 0 ? (
        <p>{copy.contactsEmpty}</p>
      ) : visibleContacts.length === 0 ? (
        <p className="help">No contacts match your filter.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          {visibleContacts.map((contact) => (
            <ContactCard
              key={contact.id}
              contact={contact}
              project={project}
              projects={projects}
              onCommand={onCommand}
              onSaved={replaceContact}
              onRemoved={(id) => setContacts((rows) => (rows ?? []).filter((row) => row.id !== id))}
            />
          ))}
        </div>
      )}

      <section className="ui-card" aria-label={copy.contactsTools}>
        <div className="ui-row-flex">
          <label className="ui-drop-tile">
            <span>{copy.importContactsCsv}</span>
            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={(event) => {
                void onImportCsv(event.target.files?.item(0) ?? undefined)
              }}
            />
          </label>
          <button type="button" disabled={visibleContacts.length === 0} onClick={() => void onExportCsv()}>
            {copy.exportContactsCsv}
          </button>
          <label className="ui-prop-item" style={{ flex: '1 1 12rem' }}>
            <span className="ui-prop-label">{copy.crewListWatermark}</span>
            <input
              type="text"
              className="ui-inline-input"
              value={watermark}
              onChange={(event) => setWatermark(event.target.value)}
              placeholder="Confidential — Crew use only"
            />
          </label>
          <button
            type="button"
            className="primary"
            disabled={visibleContacts.length === 0 || exportingCrew}
            onClick={() => void onExportCrewPdf()}
          >
            {copy.exportCrewListPdf}
          </button>
        </div>
        {toolsStatus ? (
          <p role="status" className="ui-inline-label-muted" style={{ margin: 0 }}>
            {toolsStatus}
          </p>
        ) : null}
      </section>

      {project ? (
        <section className="ui-card" aria-label={copy.projectDepartments}>
          <div className="ui-card-head">
            <h2>{copy.projectDepartments}</h2>
          </div>
          <form
            className="ui-quick-add"
            onSubmit={(event) => {
              event.preventDefault()
              void addProjectDepartment()
            }}
          >
            <label htmlFor={projDeptInputId} className="sr-only">
              {copy.departmentName}
            </label>
            <input
              id={projDeptInputId}
              className="ui-inline-input"
              style={{ flex: '1 1 12rem' }}
              placeholder={copy.departmentName}
              value={projectDepartmentName}
              onChange={(event) => setProjectDepartmentName(event.target.value)}
            />
            <button type="submit" disabled={projectDepartmentName.trim().length === 0}>
              {copy.addDepartment}
            </button>
          </form>
          {(project.departments ?? []).map((department) => (
            <DepartmentBlock
              key={department.id}
              department={department}
              role={roleDraft[department.id] ?? ''}
              onRole={(value) => setRoleDraft((current) => ({ ...current, [department.id]: value }))}
              onAddRole={() => void addProjectRole(department)}
              onRemove={() => void removeProjectDepartment(department.id)}
            />
          ))}
        </section>
      ) : null}

      <section className="ui-card" aria-label={copy.companyDepartments}>
        <div className="ui-card-head">
          <h2>{copy.companyDepartments}</h2>
        </div>
        <form
          className="ui-quick-add"
          onSubmit={(event) => {
            event.preventDefault()
            void addCompanyDepartment()
          }}
        >
          <label htmlFor={compDeptInputId} className="sr-only">
            {copy.departmentName}
          </label>
          <input
            id={compDeptInputId}
            className="ui-inline-input"
            style={{ flex: '1 1 12rem' }}
            placeholder={copy.departmentName}
            value={companyDepartmentName}
            onChange={(event) => setCompanyDepartmentName(event.target.value)}
          />
          <button type="submit" disabled={companyDepartmentName.trim().length === 0}>
            {copy.addCompanyDepartment}
          </button>
        </form>
        {company.map((department) => (
          <DepartmentBlock
            key={department.id}
            department={department}
            role={roleDraft[department.id] ?? ''}
            onRole={(value) => setRoleDraft((current) => ({ ...current, [department.id]: value }))}
            onAddRole={() => void addCompanyRole(department)}
            onRemove={() => void removeCompanyDepartment(department.id)}
            extra={
              project && !placed(project.departments ?? [], department) ? (
                <button type="button" onClick={() => void copyOntoProject(department)}>
                  {copy.useOnProject}
                </button>
              ) : null
            }
          />
        ))}
      </section>
    </section>
  )
}

function AddContactForm({
  status,
  onStatus,
  onAdded,
}: {
  status: string
  onStatus: (value: string) => void
  onAdded: (contact: Contact) => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [notes, setNotes] = useState('')
  const [share, setShare] = useState<ShareOnCallSheet>('name-role')
  const [photo, setPhoto] = useState<string | undefined>(undefined)
  const [phoneError, setPhoneError] = useState<string | null>(null)
  const [emailError, setEmailError] = useState<string | null>(null)

  async function onSubmit(event: { preventDefault: () => void }) {
    event.preventDefault()
    const nextName = name.trim()
    if (!nextName) return
    const nextPhone = phoneProblem(phone)
    const nextEmail = emailProblem(email)
    setPhoneError(nextPhone)
    setEmailError(nextEmail)
    if (nextPhone || nextEmail) {
      onStatus('')
      return
    }
    const contact = toContact({ id: newId(), name, phone, email, notes, share, photo })
    await saveContact(contact)
    onAdded(contact)
    setName('')
    setPhone('')
    setEmail('')
    setNotes('')
    setShare('name-role')
    setPhoto(undefined)
    setPhoneError(null)
    setEmailError(null)
    if (fileRef.current) fileRef.current.value = ''
    onStatus(copy.contactAdded)
  }

  return (
    <form
      className="ui-card"
      aria-label={copy.addContact}
      noValidate
      onSubmit={(event) => void onSubmit(event)}
      style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}
    >
      <div className="ui-prop-grid">
        <label className="ui-prop-item">
          <span className="ui-prop-label">{copy.contactName}</span>
          <input
            type="text"
            className="ui-inline-input"
            placeholder="Full name…"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>

        <div className="ui-prop-item">
          <label className="ui-prop-item">
            <span className="ui-prop-label">{copy.phone}</span>
            <input
              type="tel"
              className="ui-inline-input"
              placeholder="+1 555 0100"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              aria-invalid={phoneError ? true : undefined}
              aria-describedby={phoneError ? 'add-phone-error' : undefined}
            />
          </label>
          {phoneError ? (
            <p className="ui-inline-error" id="add-phone-error">
              {phoneError}
            </p>
          ) : null}
        </div>

        <div className="ui-prop-item">
          <label className="ui-prop-item">
            <span className="ui-prop-label">{copy.email}</span>
            <input
              type="email"
              className="ui-inline-input"
              placeholder="name@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              aria-invalid={emailError ? true : undefined}
              aria-describedby={emailError ? 'add-email-error' : undefined}
            />
          </label>
          {emailError ? (
            <p className="ui-inline-error" id="add-email-error">
              {emailError}
            </p>
          ) : null}
        </div>
      </div>

      <div className="ui-row-between">
        <SegmentedRadioGroup
          name="share-new"
          legend={copy.showOnCallSheets}
          value={share}
          options={shareOptions}
          onChange={setShare}
        />
        <div className="ui-row-flex">
          <p role="status" className="ui-inline-label-muted" style={{ margin: 0 }}>
            {status}
          </p>
          <button type="submit" className="primary" disabled={name.trim().length === 0}>
            {copy.addContact}
          </button>
        </div>
      </div>

      <details className="ui-submenu-disclosure">
        <summary>Notes &amp; photo (optional)</summary>
        <div className="ui-submenu-body">
          <div className="ui-prop-grid">
            <label className="ui-prop-item">
              <span className="ui-prop-label">{copy.contactNotes}</span>
              <textarea
                rows={2}
                className="ui-inline-textarea"
                placeholder="Agent, kit, dietary, or emergency notes…"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </label>
            <div className="ui-prop-item">
              <span className="ui-prop-label">{copy.photo}</span>
              <div className="ui-row-flex">
                <label className="ui-drop-tile">
                  <span>{photo ? 'Replace photo' : copy.photo}</span>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    onChange={(event) => {
                      const file = event.target.files?.item(0)
                      if (!file) return
                      void storePhoto(file).then(setPhoto)
                    }}
                  />
                </label>
                {photo ? <ContactPhoto hash={photo} compact /> : null}
              </div>
            </div>
          </div>
        </div>
      </details>
    </form>
  )
}

function ContactCard({
  contact,
  project,
  projects,
  onCommand,
  onSaved,
  onRemoved,
}: {
  contact: Contact
  project: Project | undefined
  projects: Project[] | null
  onCommand: (projectId: string, command: Command) => Promise<unknown>
  onSaved: (contact: Contact) => void
  onRemoved: (id: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [name, setName] = useState(contact.name)
  const [phone, setPhone] = useState(contact.phone ?? '')
  const [email, setEmail] = useState(contact.email ?? '')
  const [notes, setNotes] = useState(contact.notes)
  const [share, setShare] = useState(contact.shareOnCallSheet)
  const [phoneError, setPhoneError] = useState<string | null>(null)
  const [emailError, setEmailError] = useState<string | null>(null)
  const [departmentId, setDepartmentId] = useState('')
  const [role, setRole] = useState('')
  const departments = project?.departments ?? []
  const selectedDepartment = departments.find((item) => item.id === departmentId)
  const assigned = (project?.contacts ?? []).filter((ref) => ref.contactId === contact.id)

  async function saveFields() {
    const nextName = name.trim()
    if (!nextName) {
      setName(contact.name)
      return
    }
    const nextPhone = phoneProblem(phone)
    const nextEmail = emailProblem(email)
    setPhoneError(nextPhone)
    setEmailError(nextEmail)
    if (nextPhone || nextEmail) return
    const next = toContact({
      id: contact.id,
      name,
      phone,
      email,
      notes,
      share,
      photo: contact.photo,
    })
    if (sameContact(next, contact)) return
    await saveContact(next)
    onSaved(next)
  }

  async function onShare(mode: ShareOnCallSheet) {
    setShare(mode)
    const next = toContact({
      id: contact.id,
      name: contact.name,
      phone: contact.phone ?? '',
      email: contact.email ?? '',
      notes: contact.notes,
      share: mode,
      photo: contact.photo,
    })
    if (sameContact(next, contact)) return
    await saveContact(next)
    onSaved(next)
  }

  async function onPhoto(file: File | undefined) {
    if (!file) return
    const hash = await storePhoto(file)
    const next = toContact({
      id: contact.id,
      name: contact.name,
      phone: contact.phone ?? '',
      email: contact.email ?? '',
      notes: contact.notes,
      share: contact.shareOnCallSheet,
      photo: hash,
    })
    await saveContact(next)
    onSaved(next)
  }

  async function assign() {
    if (!project || !selectedDepartment) return
    const nextRole = role.trim()
    if (!nextRole) return
    const existing = selectedDepartment.roles.find((item) => item.trim().toLowerCase() === nextRole.toLowerCase())
    if (!existing) {
      await onCommand(project.id, {
        type: 'update-department',
        departmentId: selectedDepartment.id,
        patch: { roles: [...selectedDepartment.roles, nextRole] },
      })
    }
    await onCommand(project.id, {
      type: 'add-contact-ref',
      ref: {
        contactId: contact.id,
        departmentId: selectedDepartment.id,
        role: existing ?? nextRole,
      },
    })
    setRole('')
  }

  async function removeFromProject() {
    if (!project) return
    for (const ref of project.contacts.filter((item) => item.contactId === contact.id)) {
      await onCommand(project.id, {
        type: 'remove-contact-ref',
        contactId: ref.contactId,
        departmentId: ref.departmentId,
        role: ref.role,
      })
    }
  }

  async function removeFromDevice() {
    const known = projects ?? (project ? [project] : [])
    for (const row of known) {
      for (const ref of row.contacts.filter((item) => item.contactId === contact.id)) {
        await onCommand(row.id, {
          type: 'remove-contact-ref',
          contactId: ref.contactId,
          departmentId: ref.departmentId,
          role: ref.role,
        })
      }
      for (const location of row.locations) {
        if (location.contactId !== contact.id) continue
        await onCommand(row.id, {
          type: 'update-location',
          locationId: location.id,
          patch: { contactId: null },
        })
      }
      for (const callSheet of row.callSheets) {
        if (!callSheet.calls.some((call) => call.contactId === contact.id)) continue
        await onCommand(row.id, {
          type: 'update-call-sheet',
          callSheetId: callSheet.id,
          patch: { calls: callSheet.calls.filter((call) => call.contactId !== contact.id) },
        })
      }
    }
    await deleteContact(contact.id)
    onRemoved(contact.id)
  }

  return (
    <article className="ui-compact-row" aria-label={contact.name}>
      <div className="ui-compact-row-head">
        <div className="ui-row-flex" style={{ minWidth: 0 }}>
          <label
            className="ui-avatar-drop"
            style={{ width: '2.5rem', height: '2.5rem', flexShrink: 0 }}
            title={`${copy.photo} — ${contact.name}`}
          >
            {contact.photo ? (
              <ContactPhoto hash={contact.photo} compact />
            ) : (
              <span className="ui-inline-label-muted" aria-hidden="true">
                {initialsOf(contact.name)}
              </span>
            )}
            <span className="sr-only">{copy.photo}</span>
            <input
              type="file"
              accept="image/*"
              onChange={(event) => {
                void onPhoto(event.target.files?.item(0) ?? undefined)
              }}
            />
          </label>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)', minWidth: 0 }}>
            <div className="ui-row-flex">
              <strong>{contact.name}</strong>
              {assigned.length > 0 ? (
                <ul
                  className="ui-chip-bar"
                  style={{ listStyle: 'none', margin: 0, padding: 0 }}
                >
                  {assigned.map((ref) => {
                    const department = departments.find((item) => item.id === ref.departmentId)
                    return (
                      <li
                        key={`${ref.departmentId}\0${ref.role}`}
                        className="ui-pill-btn"
                        data-tone="accent"
                        style={{ minHeight: 'auto', padding: '0 var(--space-2)', cursor: 'default' }}
                      >
                        {department ? `${department.name} ${ref.role}` : ref.role}
                      </li>
                    )
                  })}
                </ul>
              ) : null}
            </div>

            {contact.phone || contact.email ? (
              <div className="ui-row-flex" style={{ fontSize: 'var(--density-font-small)' }}>
                {contact.phone ? (
                  <a href={`tel:${contact.phone.replace(/\s+/g, '')}`}>{contact.phone}</a>
                ) : null}
                {contact.email ? <a href={`mailto:${contact.email}`}>{contact.email}</a> : null}
              </div>
            ) : null}
          </div>
        </div>

        <div className="ui-row-flex">
          <button
            type="button"
            className="ui-ghost-cue"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
          >
            {expanded ? 'Done' : 'Edit'}
          </button>
          <button type="button" className="ui-ghost-cue" onClick={() => void removeFromDevice()}>
            {copy.removeFromDevice}
          </button>
        </div>
      </div>

      {project ? (
        <form
          className="ui-row-flex"
          style={{
            padding: '0 var(--space-3) var(--space-2)',
            borderTop: 'var(--border-width) solid var(--color-hairline)',
            paddingTop: 'var(--space-2)',
          }}
          onSubmit={(event) => {
            event.preventDefault()
            void assign()
          }}
        >
          <select
            className="ui-select-pill"
            aria-label={copy.department}
            value={selectedDepartment ? departmentId : ''}
            onChange={(event) => setDepartmentId(event.target.value)}
          >
            <option value="">{copy.department}</option>
            {departments.map((department) => (
              <option key={department.id} value={department.id}>
                {department.name}
              </option>
            ))}
          </select>
          <input
            className="ui-inline-input"
            style={{ width: '11rem', flex: '0 1 11rem' }}
            aria-label={copy.role}
            placeholder={copy.role}
            list={`roles-${contact.id}`}
            value={role}
            onChange={(event) => setRole(event.target.value)}
          />
          <datalist id={`roles-${contact.id}`}>
            {(selectedDepartment?.roles ?? []).map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
          <button type="submit" disabled={!selectedDepartment || role.trim().length === 0}>
            {copy.addToProject}
          </button>
          {assigned.length > 0 ? (
            <button type="button" className="ui-ghost-cue" onClick={() => void removeFromProject()}>
              {copy.removeFromProject}
            </button>
          ) : null}
        </form>
      ) : null}

      {expanded ? (
        <div className="ui-compact-row-body">
          <div className="ui-prop-grid">
            <label className="ui-prop-item">
              <span className="ui-prop-label">{copy.contactName}</span>
              <input
                type="text"
                className="ui-inline-input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                onBlur={() => void saveFields()}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    void saveFields()
                    event.currentTarget.blur()
                  }
                }}
              />
            </label>

            <div className="ui-prop-item">
              <label className="ui-prop-item">
                <span className="ui-prop-label">{copy.phone}</span>
                <input
                  type="tel"
                  className="ui-inline-input"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  onBlur={() => void saveFields()}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      void saveFields()
                      event.currentTarget.blur()
                    }
                  }}
                  aria-invalid={phoneError ? true : undefined}
                  aria-describedby={phoneError ? `${contact.id}-phone-error` : undefined}
                />
              </label>
              {phoneError ? (
                <p className="ui-inline-error" id={`${contact.id}-phone-error`}>
                  {phoneError}
                </p>
              ) : null}
            </div>

            <div className="ui-prop-item">
              <label className="ui-prop-item">
                <span className="ui-prop-label">{copy.email}</span>
                <input
                  type="email"
                  className="ui-inline-input"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  onBlur={() => void saveFields()}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      void saveFields()
                      event.currentTarget.blur()
                    }
                  }}
                  aria-invalid={emailError ? true : undefined}
                  aria-describedby={emailError ? `${contact.id}-email-error` : undefined}
                />
              </label>
              {emailError ? (
                <p className="ui-inline-error" id={`${contact.id}-email-error`}>
                  {emailError}
                </p>
              ) : null}
            </div>
          </div>

          <label className="ui-prop-item">
            <span className="ui-prop-label">{copy.contactNotes}</span>
            <textarea
              rows={2}
              className="ui-inline-textarea"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              onBlur={() => void saveFields()}
            />
          </label>

          <div className="ui-row-between">
            <SegmentedRadioGroup
              name={`share-${contact.id}`}
              legend={copy.showOnCallSheets}
              value={share}
              options={shareOptions}
              onChange={(mode) => void onShare(mode)}
            />
            <label className="ui-drop-tile">
              <span>{contact.photo ? 'Replace photo' : copy.photo}</span>
              <input
                type="file"
                accept="image/*"
                onChange={(event) => {
                  void onPhoto(event.target.files?.item(0) ?? undefined)
                }}
              />
            </label>
          </div>
        </div>
      ) : null}
    </article>
  )
}

function DepartmentBlock({
  department,
  role,
  onRole,
  onAddRole,
  onRemove,
  extra,
}: {
  department: Department
  role: string
  onRole: (value: string) => void
  onAddRole: () => void
  onRemove: () => void
  extra?: ReactNode
}) {
  const roleInputId = useId()
  return (
    <div
      className="ui-compact-row"
      style={{ padding: 'var(--space-2) var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}
    >
      <div className="ui-row-between">
        <strong>{department.name}</strong>
        <div className="ui-row-flex">
          {extra}
          <button type="button" className="ui-ghost-cue" onClick={onRemove}>
            {copy.removeDepartment}
          </button>
        </div>
      </div>

      {department.roles.length > 0 ? (
        <ul className="ui-chip-bar" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {department.roles.map((item) => (
            <li
              key={item}
              className="ui-pill-btn"
              data-tone="muted"
              style={{ minHeight: 'auto', padding: '0 var(--space-2)', cursor: 'default' }}
            >
              {item}
            </li>
          ))}
        </ul>
      ) : null}

      <form
        className="ui-quick-add"
        onSubmit={(event) => {
          event.preventDefault()
          onAddRole()
        }}
      >
        <label htmlFor={roleInputId} className="sr-only">
          {copy.role}
        </label>
        <input
          id={roleInputId}
          className="ui-inline-input"
          style={{ flex: '1 1 10rem' }}
          placeholder={`+ ${copy.role}`}
          value={role}
          onChange={(event) => onRole(event.target.value)}
        />
        <button type="submit" disabled={role.trim().length === 0}>
          {copy.addRole}
        </button>
      </form>
    </div>
  )
}

function ContactPhoto({ hash, compact = false }: { hash: string | undefined; compact?: boolean }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!hash) return
    let cancel = false
    let current: string | null = null
    getMedia(hash)
      .then((media) => {
        if (!media) return
        const next = URL.createObjectURL(new Blob([media.data], { type: media.mime }))
        if (cancel) {
          URL.revokeObjectURL(next)
          return
        }
        current = next
        setUrl(next)
      })
      .catch(() => undefined)
    return () => {
      cancel = true
      if (current) URL.revokeObjectURL(current)
    }
  }, [hash])
  if (!url) return null
  return (
    <img
      src={url}
      alt=""
      style={
        compact
          ? { width: '100%', height: '100%', objectFit: 'cover', display: 'block' }
          : { maxWidth: '100%', display: 'block' }
      }
    />
  )
}

function toContact(fields: {
  id: string
  name: string
  phone: string
  email: string
  notes: string
  share: ShareOnCallSheet
  photo?: string
}): Contact {
  const contact: Contact = {
    id: fields.id,
    name: fields.name.trim(),
    notes: fields.notes,
    shareOnCallSheet: fields.share,
  }
  const phone = fields.phone.trim()
  const email = fields.email.trim()
  if (phone) contact.phone = phone
  if (email) contact.email = email
  if (fields.photo) contact.photo = fields.photo
  return contactSchema.parse(contact)
}

function sameContact(a: Contact, b: Contact): boolean {
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.phone === b.phone &&
    a.email === b.email &&
    a.photo === b.photo &&
    a.notes === b.notes &&
    a.shareOnCallSheet === b.shareOnCallSheet
  )
}

function nameTaken(departments: Department[], name: string): boolean {
  const key = name.trim().toLowerCase()
  return departments.some((department) => department.name.trim().toLowerCase() === key)
}

function placed(departments: Department[], department: Department): boolean {
  const key = department.name.trim().toLowerCase()
  return departments.some((item) => item.id === department.id || item.name.trim().toLowerCase() === key)
}

function roleTaken(roles: string[], role: string): boolean {
  const key = role.trim().toLowerCase()
  return roles.some((item) => item.trim().toLowerCase() === key)
}

function sortByName<T extends { name: string; id: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

function findMatchingContact(existing: readonly Contact[], incoming: Contact): Contact | undefined {
  const email = incoming.email?.trim().toLowerCase()
  if (email) {
    const byEmail = existing.find((item) => item.email?.trim().toLowerCase() === email)
    if (byEmail) return byEmail
  }
  const name = incoming.name.trim().toLowerCase()
  return existing.find((item) => item.name.trim().toLowerCase() === name)
}

async function storePhoto(file: File): Promise<string> {
  const data = await file.arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(data).slice())
  const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  await saveMedia(hash, {
    mime: file.type || 'application/octet-stream',
    name: file.name,
    data,
  })
  return hash
}

import { useId, useRef, useState } from 'react'
import {
  buildStudioBinderImport,
  parseStudioBinderCsv,
  studioBinderFields,
  studioBinderKinds,
  suggestMapping,
  type StudioBinderKind,
  type StudioBinderParsedCsv,
} from '../import/studiobinder'
import { contactSchema, newId, type AtomicCommand, type Command, type Contact, type Project } from '../model'
import { listContacts, saveContact } from '../store/db'
import { copy, fill } from './copy'

const kindLabels: Record<StudioBinderKind, string> = {
  elements: copy.studioBinderKindElements,
  stripboard: copy.studioBinderKindStripboard,
  'shot-list': copy.studioBinderKindShotList,
  storyboard: copy.studioBinderKindStoryboard,
  contacts: copy.studioBinderKindContacts,
}

export function StudioBinderImport({
  project,
  onCommand,
}: {
  project: Project | undefined
  onCommand: (command: Command) => Promise<unknown> | void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const kindId = useId()
  const [dragOver, setDragOver] = useState(false)
  const [fileName, setFileName] = useState('')
  const [parsed, setParsed] = useState<StudioBinderParsedCsv | null>(null)
  const [kind, setKind] = useState<StudioBinderKind>('elements')
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [status, setStatus] = useState('')

  async function onPickFile(file: File | undefined) {
    if (!file) return
    const text = await file.text()
    const next = parseStudioBinderCsv(text)
    setFileName(file.name)
    setParsed(next)
    setKind(next.detectedKind)
    setMapping(next.mapping)
    setStatus(next.rows.length === 0 ? copy.studioBinderNoRows : '')
  }

  function onChangeKind(nextKind: StudioBinderKind) {
    setKind(nextKind)
    if (parsed) setMapping(suggestMapping(nextKind, parsed.headers))
  }

  function onClear() {
    setParsed(null)
    setFileName('')
    setMapping({})
    setStatus('')
    if (fileRef.current) fileRef.current.value = ''
  }

  async function onImport() {
    if (!parsed || parsed.rows.length === 0) return
    if (kind !== 'contacts' && !project) {
      setStatus(copy.studioBinderNeedsProject)
      return
    }

    const result = buildStudioBinderImport({
      kind,
      headers: parsed.headers,
      rows: parsed.rows,
      mapping,
      project,
      fileName,
    })

    if (kind === 'contacts') {
      const existing = await listContacts()
      const projectCommands: AtomicCommand[] = []
      const projectDepts = [...(project?.departments ?? [])]
      const existingRefs = new Set(
        (project?.contacts ?? []).map((ref) => `${ref.contactId}\0${ref.departmentId}\0${ref.role.toLowerCase()}`),
      )

      for (const entry of result.contacts) {
        const matched = findExistingContact(existing, entry.contact)
        let saved: Contact
        if (matched) {
          saved = contactSchema.parse({
            ...matched,
            name: entry.contact.name,
            phone: entry.contact.phone ?? matched.phone,
            email: entry.contact.email ?? matched.email,
            notes: entry.contact.notes || matched.notes,
          })
          await saveContact(saved)
        } else {
          saved = entry.contact
          await saveContact(saved)
          existing.push(saved)
        }

        if (project && entry.department && entry.role) {
          let dept = projectDepts.find(
            (item) => item.name.trim().toLowerCase() === entry.department!.toLowerCase(),
          )
          if (!dept) {
            dept = { id: newId(), name: entry.department, roles: [entry.role] }
            projectDepts.push(dept)
            projectCommands.push({ type: 'add-department', department: dept })
          } else if (!dept.roles.some((item) => item.trim().toLowerCase() === entry.role!.toLowerCase())) {
            dept = { ...dept, roles: [...dept.roles, entry.role] }
            const idx = projectDepts.findIndex((item) => item.id === dept!.id)
            if (idx >= 0) projectDepts[idx] = dept
            projectCommands.push({
              type: 'update-department',
              departmentId: dept.id,
              patch: { roles: dept.roles },
            })
          }
          const refKey = `${saved.id}\0${dept.id}\0${entry.role.toLowerCase()}`
          if (!existingRefs.has(refKey)) {
            existingRefs.add(refKey)
            projectCommands.push({
              type: 'add-contact-ref',
              ref: { contactId: saved.id, departmentId: dept.id, role: entry.role },
            })
          }
        }
      }

      if (project && projectCommands.length > 0) {
        await onCommand(
          projectCommands.length === 1 ? projectCommands[0]! : { type: 'batch', commands: projectCommands },
        )
      }
    } else if (result.commands.length > 0) {
      await onCommand(
        result.commands.length === 1 ? result.commands[0]! : { type: 'batch', commands: result.commands },
      )
    }

    setStatus(
      fill(copy.studioBinderImported, {
        count: String(result.importedCount),
        kind: kindLabels[kind].toLowerCase(),
      }),
    )
  }

  const fields = studioBinderFields[kind]
  const previewRows = parsed ? parsed.rows.slice(0, 5) : []
  const indexByHeader = new Map((parsed?.headers ?? []).map((header, index) => [header, index]))
  const canImport = Boolean(parsed && parsed.rows.length > 0 && (kind === 'contacts' || project))

  return (
    <section className="studiobinder-import">
      <h2>{copy.studioBinderHeading}</h2>
      <p className="help">{copy.studioBinderHelp}</p>
      {!project ? <p className="help">{copy.studioBinderNeedsProject}</p> : null}
      <div className="ui-row-flex">
        <label
          className="ui-drop-tile"
          data-drag={dragOver ? 'over' : undefined}
          onDragOver={(event) => {
            event.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(event) => {
            event.preventDefault()
            setDragOver(false)
            const dropped = event.dataTransfer.files.item(0) ?? undefined
            void onPickFile(dropped)
          }}
        >
          <span>{copy.studioBinderChooseFile}</span>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            onChange={(event) => {
              void onPickFile(event.target.files?.item(0) ?? undefined)
            }}
          />
        </label>
        {fileName ? <span className="meta-pill">{fileName}</span> : null}
      </div>

      {parsed && parsed.headers.length > 0 ? (
        <div className="studiobinder-mapper">
          <div className="ui-prop-item">
            <label className="ui-prop-label" htmlFor={kindId}>
              {copy.studioBinderKindLabel}
            </label>
            <select
              id={kindId}
              className="ui-select-pill"
              value={kind}
              onChange={(event) => onChangeKind(event.target.value as StudioBinderKind)}
            >
              {studioBinderKinds.map((option) => (
                <option key={option} value={option}>
                  {kindLabels[option]}
                </option>
              ))}
            </select>
          </div>

          <h3>{copy.studioBinderMappingHeading}</h3>
          <div className="studiobinder-fields ui-prop-grid">
            {fields.map((field) => (
              <label key={field.key} className="ui-prop-item">
                <span className="ui-prop-label">{field.label}</span>
                <select
                  className="ui-select-pill"
                  value={mapping[field.key] ?? ''}
                  onChange={(event) =>
                    setMapping((current) => ({ ...current, [field.key]: event.target.value }))
                  }
                >
                  <option value="">{copy.studioBinderIgnoreColumn}</option>
                  {parsed.headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>

          {previewRows.length > 0 ? (
            <div className="studiobinder-preview">
              <h3>{copy.studioBinderPreviewHeading}</h3>
              <div className="studiobinder-table-wrap ui-sheet-wrap">
                <table className="ui-sheet-table">
                  <thead>
                    <tr>
                      {fields.map((field) => (
                        <th key={field.key} scope="col">
                          {field.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.map((row, rowIndex) => (
                      <tr key={rowIndex}>
                        {fields.map((field) => {
                          const header = mapping[field.key] ?? ''
                          const colIndex = header ? indexByHeader.get(header) : undefined
                          return <td key={field.key}>{colIndex !== undefined ? (row[colIndex] ?? '') : ''}</td>
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          <div className="studiobinder-actions">
            <button type="button" className="primary" disabled={!canImport} onClick={() => void onImport()}>
              {copy.studioBinderImportAction}
            </button>
            <button type="button" onClick={onClear}>
              {copy.studioBinderClearAction}
            </button>
          </div>
        </div>
      ) : null}

      {status ? <p role="status">{status}</p> : null}
    </section>
  )
}

function findExistingContact(existing: readonly Contact[], incoming: Contact): Contact | undefined {
  const email = incoming.email?.trim().toLowerCase()
  if (email) {
    const byEmail = existing.find((item) => item.email?.trim().toLowerCase() === email)
    if (byEmail) return byEmail
  }
  const name = incoming.name.trim().toLowerCase()
  return existing.find((item) => item.name.trim().toLowerCase() === name)
}

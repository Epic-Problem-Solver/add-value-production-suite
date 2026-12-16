import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { newId, type Command, type Contact, type Location, type LocationPatch, type Project } from '../model'
import { nominatim } from '../net/nominatim'
import { listContacts } from '../store/db'
import { copy, fill } from './copy'
import { MediaThumb } from './media'

const OFFLINE_ID = 'location-lookup-offline'

function handleEnterCommit(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key === 'Enter') {
    event.preventDefault()
    event.currentTarget.blur()
  }
}

export function Locations({
  project,
  onCommand,
}: {
  project: Project | undefined
  onCommand: (command: Command) => void
}) {
  const online = useOnline()
  const [contacts, setContacts] = useState<Contact[] | null>(null)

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

  if (!project) {
    return (
      <section style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', width: '100%' }}>
        <p>{copy.locationsEmpty}</p>
      </section>
    )
  }

  const groups = groupsOf(project)
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', width: '100%', minWidth: 0 }}>
      <AddLocationForm key={project.id} onCommand={onCommand} />
      {project.locations.length === 0 ? <p>{copy.locationsEmpty}</p> : null}
      <datalist id="location-groups">
        {groups.map((group) => (
          <option key={group} value={group} />
        ))}
      </datalist>
      {project.locations.map((location) => (
        <LocationCard
          key={location.id}
          location={location}
          contacts={contacts ?? []}
          online={online}
          onCommand={onCommand}
        />
      ))}
      <p className="help" style={{ margin: 0 }}>
        {copy.mapAttribution}
      </p>
      {online ? null : (
        <p id={OFFLINE_ID} className="ui-inline-label-muted" style={{ margin: 0 }}>
          {copy.lookupOffline}
        </p>
      )}
    </section>
  )
}

function AddLocationForm({ onCommand }: { onCommand: (command: Command) => void }) {
  const [name, setName] = useState('')
  const inputId = useId()

  return (
    <form
      className="ui-quick-add"
      aria-label={copy.addLocation}
      onSubmit={(event) => {
        event.preventDefault()
        const trimmed = name.trim()
        if (trimmed.length === 0) return
        onCommand({
          type: 'add-location',
          location: { id: newId(), name: trimmed, address: '', parking: '', scoutingNotes: '' },
        })
        setName('')
      }}
    >
      <label htmlFor={inputId} className="sr-only">
        {copy.locationName}
      </label>
      <input
        id={inputId}
        type="text"
        className="ui-inline-input"
        style={{ flex: '1 1 14rem' }}
        placeholder={`+ ${copy.locationName}…`}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <button type="submit" className="primary" disabled={name.trim().length === 0}>
        {copy.addLocation}
      </button>
    </form>
  )
}

function LocationCard({
  location,
  contacts,
  online,
  onCommand,
}: {
  location: Location
  contacts: Contact[]
  online: boolean
  onCommand: (command: Command) => void
}) {
  const addressInputId = useId()
  const addressRef = useRef<HTMLInputElement>(null)
  const latRef = useRef<HTMLInputElement>(null)
  const lonRef = useRef<HTMLInputElement>(null)
  const hospitalNameRef = useRef<HTMLInputElement>(null)
  const hospitalAddressRef = useRef<HTMLInputElement>(null)
  const hospitalPhoneRef = useRef<HTMLInputElement>(null)
  const mounted = useRef(true)
  const busyRef = useRef(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [blackoutDraft, setBlackoutDraft] = useState('')
  const [addressBlank, setAddressBlank] = useState(() => location.address.trim().length === 0)
  const [coordsReady, setCoordsReady] = useState(
    () => location.lat !== undefined && location.lon !== undefined,
  )
  const contactObj = contacts.find((contact) => contact.id === location.contactId)
  const knownContact = Boolean(contactObj)
  const hospitalKey = [
    location.hospital?.name ?? '',
    location.hospital?.address ?? '',
    location.hospital?.phone ?? '',
    location.hospital?.source ?? '',
  ].join('|')
  const lookUpDisabled = !online || busy || addressBlank
  const hospitalDisabled = !online || busy || (addressBlank && !coordsReady)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  function send(patch: LocationPatch) {
    if (Object.keys(patch).length === 0) return
    onCommand({ type: 'update-location', locationId: location.id, patch })
  }

  function markBusy(next: boolean) {
    busyRef.current = next
    if (mounted.current) setBusy(next)
  }

  function syncCoords() {
    const latOk = finiteInput(latRef.current) !== null
    const lonOk = finiteInput(lonRef.current) !== null
    setCoordsReady(latOk && lonOk)
  }

  function commitName(input: HTMLInputElement) {
    const next = input.value.trim()
    if (next.length === 0 || next === location.name) {
      input.value = location.name
      return
    }
    send({ name: next })
  }

  function commitText(
    field: 'address' | 'parking' | 'scoutingNotes',
    current: string,
    input: { value: string },
  ) {
    if (input.value === current) return
    send({ [field]: input.value })
  }

  function commitGroup(input: HTMLInputElement) {
    const next = input.value.trim()
    const current = location.group ?? ''
    if (next === current) return
    send({ group: next.length === 0 ? null : next })
  }

  function commitCoord(field: 'lat' | 'lon', current: number | undefined, input: HTMLInputElement) {
    const raw = input.value.trim()
    if (raw.length === 0) {
      if (current !== undefined) send({ [field]: null })
      return
    }
    const value = Number(raw)
    if (!Number.isFinite(value)) {
      input.value = current === undefined ? '' : String(current)
      return
    }
    if (value === current) return
    send({ [field]: value })
  }

  function commitHospital() {
    const name = hospitalNameRef.current?.value.trim() ?? ''
    const address = hospitalAddressRef.current?.value ?? ''
    const phone = hospitalPhoneRef.current?.value ?? ''
    if (name.length === 0 && address.trim().length === 0 && phone.trim().length === 0) {
      if (location.hospital) send({ hospital: null })
      return
    }
    if (name.length === 0) {
      if (hospitalNameRef.current) hospitalNameRef.current.value = location.hospital?.name ?? ''
      return
    }
    const current = location.hospital
    if (current && current.name === name && current.address === address && current.phone === phone) return
    send({ hospital: { name, address, phone, source: 'manual' } })
  }

  function addBlackoutValue(raw: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return
    const existing = location.blackoutDates ?? []
    if (existing.includes(raw)) return
    const next = [...existing, raw].sort()
    send({ blackoutDates: next })
  }

  function draftPatch(): LocationPatch {
    const patch: LocationPatch = {}
    const address = addressRef.current?.value ?? ''
    if (address !== location.address) patch.address = address
    const latRaw = latRef.current?.value.trim() ?? ''
    const lonRaw = lonRef.current?.value.trim() ?? ''
    if (latRaw.length === 0) {
      if (location.lat !== undefined) patch.lat = null
    } else if (Number.isFinite(Number(latRaw)) && Number(latRaw) !== location.lat) {
      patch.lat = Number(latRaw)
    }
    if (lonRaw.length === 0) {
      if (location.lon !== undefined) patch.lon = null
    } else if (Number.isFinite(Number(lonRaw)) && Number(lonRaw) !== location.lon) {
      patch.lon = Number(lonRaw)
    }
    return patch
  }

  async function lookUpAddress() {
    if (!online || busyRef.current) return
    const query = addressRef.current?.value.trim() ?? ''
    if (query.length === 0) return
    markBusy(true)
    setStatus(copy.lookingUpAddress)
    try {
      const patch = draftPatch()
      const hit = await nominatim.lookupAddress(query)
      if (!mounted.current) return
      if (!hit) {
        send(patch)
        setStatus(copy.noAddressMatch)
        return
      }
      patch.lat = hit.lat
      patch.lon = hit.lon
      send(patch)
      setCoordsReady(true)
      setStatus('')
    } finally {
      markBusy(false)
    }
  }

  async function findHospital() {
    if (!online || busyRef.current) return
    const query = addressRef.current?.value.trim() ?? ''
    let lat = finiteInput(latRef.current)
    let lon = finiteInput(lonRef.current)
    if (query.length === 0 && (lat === null || lon === null)) return
    markBusy(true)
    setStatus(copy.lookingUpAddress)
    try {
      const patch = draftPatch()
      if (lat === null || lon === null) {
        const hit = await nominatim.lookupAddress(query)
        if (!mounted.current) return
        if (!hit) {
          send(patch)
          setStatus(copy.noAddressMatch)
          return
        }
        lat = hit.lat
        lon = hit.lon
        patch.lat = hit.lat
        patch.lon = hit.lon
        setCoordsReady(true)
      }
      if (lat === null || lon === null) {
        send(patch)
        setStatus(copy.noHospital)
        return
      }
      const hospital = await nominatim.lookupHospital(lat, lon)
      if (!mounted.current) return
      if (!hospital || hospital.name.trim().length === 0) {
        send(patch)
        setStatus(copy.noHospital)
        return
      }
      patch.hospital = {
        name: hospital.name,
        address: hospital.address,
        phone: hospital.phone,
        source: 'osm',
      }
      send(patch)
      setCoordsReady(true)
      setStatus('')
    } finally {
      markBusy(false)
    }
  }

  return (
    <article
      className="ui-card"
      aria-label={location.name}
      style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}
    >
      <div className="ui-row-between">
        <div className="ui-row-flex" style={{ flex: '1 1 16rem', minWidth: 0 }}>
          <input
            type="text"
            aria-label={copy.locationName}
            className="ui-inline-input ui-inline-title"
            style={{ flex: '1 1 10rem' }}
            key={`${location.id}:name:${location.name}`}
            defaultValue={location.name}
            onKeyDown={handleEnterCommit}
            onBlur={(event) => commitName(event.target)}
          />
          <input
            type="text"
            aria-label={copy.locationGroup}
            className="ui-inline-input"
            style={{ width: '9rem', flex: '0 1 9rem' }}
            placeholder={copy.locationGroup}
            key={`${location.id}:group:${location.group ?? ''}`}
            defaultValue={location.group ?? ''}
            list="location-groups"
            onKeyDown={handleEnterCommit}
            onBlur={(event) => commitGroup(event.target)}
          />
        </div>

        <div className="ui-row-flex">
          {location.lat !== undefined && location.lon !== undefined ? (
            <a
              className="ui-pill-btn"
              data-tone="accent"
              href={mapHref(location.lat, location.lon)}
              target="_blank"
              rel="noreferrer"
            >
              {`${location.lat}, ${location.lon}`}
            </a>
          ) : (
            <span className="ui-inline-label-muted">{copy.noMapLink}</span>
          )}
          {contactObj ? (
            <span className="ui-pill-btn" data-tone="muted" style={{ cursor: 'default' }}>
              {contactObj.name}
            </span>
          ) : null}
          <button
            type="button"
            className="ui-ghost-cue"
            onClick={() => onCommand({ type: 'remove-location', locationId: location.id })}
          >
            {copy.removeLocation}
          </button>
        </div>
      </div>

      <div className="ui-prop-grid">
        <div className="ui-prop-item">
          <label htmlFor={addressInputId} className="ui-prop-label">
            {copy.address}
          </label>
          <div className="ui-row-flex" style={{ flexWrap: 'nowrap' }}>
            <input
              id={addressInputId}
              ref={addressRef}
              type="text"
              className="ui-inline-input"
              placeholder="Street address…"
              key={`${location.id}:address:${location.address}`}
              defaultValue={location.address}
              onKeyDown={handleEnterCommit}
              onChange={(event) => setAddressBlank(event.target.value.trim().length === 0)}
              onBlur={(event) => commitText('address', location.address, event.target)}
            />
            <button
              type="button"
              disabled={lookUpDisabled}
              aria-describedby={online ? undefined : OFFLINE_ID}
              onClick={() => {
                void lookUpAddress()
              }}
            >
              {copy.lookUpAddress}
            </button>
          </div>
        </div>

        <label className="ui-prop-item">
          <span className="ui-prop-label">{copy.parking}</span>
          <input
            type="text"
            className="ui-inline-input"
            placeholder="Basecamp / crew parking…"
            key={`${location.id}:parking:${location.parking}`}
            defaultValue={location.parking}
            onKeyDown={handleEnterCommit}
            onBlur={(event) => commitText('parking', location.parking, event.target)}
          />
        </label>

        <label className="ui-prop-item">
          <span className="ui-prop-label">{copy.locationContact}</span>
          <select
            className="ui-select-pill"
            value={knownContact ? (location.contactId ?? '') : ''}
            onChange={(event) => {
              const contactId = event.target.value
              send({ contactId: contactId.length === 0 ? null : contactId })
            }}
          >
            <option value="">None</option>
            {contacts.map((contact) => (
              <option key={contact.id} value={contact.id}>
                {contact.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="ui-prop-item">
        <span className="ui-prop-label">{copy.scoutingNotes}</span>
        <textarea
          rows={2}
          className="ui-inline-textarea"
          placeholder="Power, sound, sun direction, load-in notes…"
          key={`${location.id}:notes:${location.scoutingNotes}`}
          defaultValue={location.scoutingNotes}
          onBlur={(event) => commitText('scoutingNotes', location.scoutingNotes, event.target)}
        />
      </label>

      <details className="ui-submenu-disclosure" open>
        <summary>
          GPS coordinates &amp; nearest hospital
          {location.hospital?.name ? ` — ${location.hospital.name}` : ''}
        </summary>
        <div className="ui-submenu-body">
          <div className="ui-prop-grid">
            <label className="ui-prop-item">
              <span className="ui-prop-label">{copy.latitude}</span>
              <input
                ref={latRef}
                type="text"
                className="ui-inline-input"
                placeholder="39.7000"
                key={`${location.id}:lat:${location.lat ?? ''}`}
                defaultValue={location.lat ?? ''}
                inputMode="decimal"
                onKeyDown={handleEnterCommit}
                onChange={syncCoords}
                onBlur={(event) => commitCoord('lat', location.lat, event.target)}
              />
            </label>
            <label className="ui-prop-item">
              <span className="ui-prop-label">{copy.longitude}</span>
              <input
                ref={lonRef}
                type="text"
                className="ui-inline-input"
                placeholder="-86.1000"
                key={`${location.id}:lon:${location.lon ?? ''}`}
                defaultValue={location.lon ?? ''}
                inputMode="decimal"
                onKeyDown={handleEnterCommit}
                onChange={syncCoords}
                onBlur={(event) => commitCoord('lon', location.lon, event.target)}
              />
            </label>
          </div>

          <div className="ui-prop-grid">
            <label className="ui-prop-item">
              <span className="ui-prop-label">{copy.hospitalName}</span>
              <input
                ref={hospitalNameRef}
                type="text"
                className="ui-inline-input"
                placeholder="Nearest ER…"
                key={`${location.id}:hname:${hospitalKey}`}
                defaultValue={location.hospital?.name ?? ''}
                onKeyDown={handleEnterCommit}
                onBlur={commitHospital}
              />
            </label>
            <label className="ui-prop-item">
              <span className="ui-prop-label">{copy.hospitalAddress}</span>
              <input
                ref={hospitalAddressRef}
                type="text"
                className="ui-inline-input"
                placeholder="Hospital address…"
                key={`${location.id}:haddress:${hospitalKey}`}
                defaultValue={location.hospital?.address ?? ''}
                onKeyDown={handleEnterCommit}
                onBlur={commitHospital}
              />
            </label>
            <label className="ui-prop-item">
              <span className="ui-prop-label">{copy.hospitalPhone}</span>
              <input
                ref={hospitalPhoneRef}
                type="tel"
                className="ui-inline-input"
                placeholder="Emergency desk…"
                key={`${location.id}:hphone:${hospitalKey}`}
                defaultValue={location.hospital?.phone ?? ''}
                onKeyDown={handleEnterCommit}
                onBlur={commitHospital}
              />
            </label>
          </div>

          <div className="ui-row-flex">
            <button
              type="button"
              disabled={hospitalDisabled}
              aria-describedby={online ? undefined : OFFLINE_ID}
              onClick={() => {
                void findHospital()
              }}
            >
              {copy.findHospital}
            </button>
          </div>
        </div>
      </details>

      <div className="ui-row-between">
        <div className="ui-row-flex">
          <span className="ui-prop-label">{copy.blackoutDates}</span>
          <label className="ui-row-flex">
            <span className="sr-only">{copy.blackoutDateInput}</span>
            <input
              type="date"
              className="ui-inline-input"
              style={{ width: 'auto' }}
              value={blackoutDraft}
              onChange={(event) => {
                const val = event.target.value
                setBlackoutDraft(val)
                if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
                  addBlackoutValue(val)
                }
              }}
            />
          </label>
          <button
            type="button"
            className="ui-ghost-cue"
            onClick={() => {
              addBlackoutValue(blackoutDraft)
              setBlackoutDraft('')
            }}
          >
            {copy.addBlackoutDate}
          </button>
        </div>

        {(location.blackoutDates?.length ?? 0) === 0 ? (
          <span className="help">{copy.noBlackoutDates}</span>
        ) : (
          <ul className="date-pill-list" style={{ margin: 0 }}>
            {(location.blackoutDates ?? []).map((date) => (
              <li key={date} className="date-pill">
                <span>{date}</span>
                <button
                  type="button"
                  aria-label={fill(copy.removeBlackoutDate, { date })}
                  onClick={() => {
                    const remaining = (location.blackoutDates ?? []).filter((item) => item !== date)
                    send({ blackoutDates: remaining.length > 0 ? remaining : null })
                  }}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {(location.photos?.length ?? 0) > 0 ? (
        <div className="location-scout-photos" aria-label="Scout photos">
          {(location.photos ?? []).map((hash, idx) => (
            <MediaThumb key={hash} hash={hash} alt={`${location.name} scout ${idx + 1}`} className="capture-thumb" />
          ))}
        </div>
      ) : null}

      <p role="status" className="ui-inline-label-muted" style={{ margin: 0 }}>
        {status}
      </p>
    </article>
  )
}

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const markOnline = () => setOnline(true)
    const markOffline = () => setOnline(false)
    window.addEventListener('online', markOnline)
    window.addEventListener('offline', markOffline)
    return () => {
      window.removeEventListener('online', markOnline)
      window.removeEventListener('offline', markOffline)
    }
  }, [])
  return online
}

function finiteInput(input: HTMLInputElement | null): number | null {
  if (!input) return null
  const raw = input.value.trim()
  if (raw.length === 0) return null
  const value = Number(raw)
  return Number.isFinite(value) ? value : null
}

function mapHref(lat: number, lon: number): string {
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=16/${lat}/${lon}`
}

function groupsOf(project: Project): string[] {
  const seen = new Set<string>()
  const groups: string[] = []
  for (const location of project.locations) {
    const group = location.group?.trim() ?? ''
    if (group.length === 0 || seen.has(group)) continue
    seen.add(group)
    groups.push(group)
  }
  return groups
}

function sortByName(rows: Contact[]): Contact[] {
  return [...rows].sort((a, b) => a.name.localeCompare(b.name))
}

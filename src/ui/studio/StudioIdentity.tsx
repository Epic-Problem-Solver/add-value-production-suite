import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import {
  STUDIO_PRESET_INFO,
  studioPresetIds,
  type StudioPresetId,
  type StudioSectionId,
} from '../../studio'
import { getMedia } from '../../store/db'
import { InlineInput, InlineTextarea, SegmentedControl, ToggleSwitch } from '../controls'
import { storeImageFile } from '../media-store'
import { ConfirmActionButton } from '../studio-primitives'
import type { StudioStoreHandle } from '../studio-store'

const PRESET_OPTIONS = studioPresetIds.map((id) => ({
  value: id,
  label: STUDIO_PRESET_INFO[id].label,
}))

const SECTION_TOGGLES: readonly { id: StudioSectionId; label: string; desc: string }[] = [
  { id: 'inventory', label: 'Inventory', desc: 'Gear, props, costumes, and stop motion inventories' },
  { id: 'people', label: 'Crew & Clients', desc: 'Master crew dossiers, clients, and reusable locations' },
  { id: 'legal', label: 'Legal & Contracts', desc: 'Live paper deal memos, releases, NDAs, and agreements' },
  { id: 'identity', label: 'Studio Identity', desc: 'Letterhead branding, presets, and default terms' },
]

const INVENTORY_KIND_TOGGLES: readonly { id: StudioSectionId; label: string; desc: string }[] = [
  { id: 'gear', label: 'Gear', desc: 'Nested camera/lighting kits & insurance schedule PDF' },
  { id: 'props', label: 'Props', desc: 'Hero props, set dressing, and photo inventory' },
  { id: 'costumes', label: 'Costumes', desc: 'Wardrobe looks, sizes, and photo inventory' },
  { id: 'stop-motion', label: 'Stop Motion', desc: 'Characters, mouth presets, set pieces, and replacement parts' },
]

export function StudioIdentity({ studio }: { studio: StudioStoreHandle }) {
  const { workspace, dispatch } = studio
  const { profile } = workspace
  const logoInputRef = useRef<HTMLInputElement>(null)
  const [loadedLogo, setLoadedLogo] = useState<{ hash: string; url: string } | null>(null)
  const logoUrl = profile.logoMediaId && loadedLogo?.hash === profile.logoMediaId ? loadedLogo.url : null

  useEffect(() => {
    let url: string | null = null
    let cancelled = false
    const hash = profile.logoMediaId
    if (!hash) return
    void getMedia(hash).then((stored) => {
      if (cancelled || !stored) return
      url = URL.createObjectURL(new Blob([stored.data], { type: stored.mime }))
      setLoadedLogo({ hash, url })
    })
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [profile.logoMediaId])

  async function onPickLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const saved = await storeImageFile(file)
    dispatch({ type: 'update-profile', patch: { logoMediaId: saved.hash } }, 'Studio logo updated')
  }

  function patchProfile(patch: Partial<typeof profile>) {
    dispatch({ type: 'update-profile', patch })
  }

  return (
    <div className="studio-section-stack">
      <div className="studio-section-bar">
        <div>
          <h2 className="studio-section-heading">Studio Identity</h2>
          <p className="studio-section-sub">
            Click directly on your letterhead below to edit — changes auto-save and flow into contracts and schedules.
          </p>
        </div>
        <div className="studio-bar-actions">
          <ConfirmActionButton
            label={workspace.sampleLoaded ? 'Reload Sample Studio' : 'Load Sample Studio'}
            confirmedLabel="Sample Loaded"
            onAction={async () => {
              await studio.loadSampleStudio()
            }}
          />
          {workspace.gearItems.length > 0 ||
          workspace.propItems.length > 0 ||
          workspace.costumeItems.length > 0 ||
          workspace.stopMotionItems.length > 0 ||
          workspace.clients.length > 0 ||
          workspace.legalDocs.length > 0 ? (
            <ConfirmActionButton
              label="Clear Studio Data"
              confirmedLabel="Cleared"
              className="btn-ghost"
              onAction={async () => {
                await studio.resetStudio()
              }}
            />
          ) : null}
        </div>
      </div>

      {/* Live Paper Letterhead Canvas — zero boxed forms */}
      <section className="studio-paper-sheet" aria-label="Studio letterhead editor">
        <div className="studio-paper-head">
          <div className="studio-paper-brand">
            <InlineInput
              value={profile.name}
              onCommit={(name) => patchProfile({ name })}
              placeholder="Your Studio or Production Company Name"
              ariaLabel="Studio name"
              className="studio-paper-title-input"
            />
            <InlineInput
              value={profile.tagline}
              onCommit={(tagline) => patchProfile({ tagline })}
              placeholder="Tagline (e.g. Narrative & Commercial Film Production)"
              ariaLabel="Studio tagline"
              className="studio-paper-sub-input"
            />
          </div>
          <div className="studio-paper-logo-slot">
            <input
              ref={logoInputRef}
              type="file"
              accept="image/*"
              className="file-input"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => void onPickLogo(e)}
            />
            {logoUrl ? (
              <button
                type="button"
                className="studio-logo-btn"
                title="Click to change studio logo"
                onClick={() => logoInputRef.current?.click()}
              >
                <img src={logoUrl} alt="Studio logo" className="studio-logo-img" />
              </button>
            ) : (
              <button
                type="button"
                className="studio-logo-placeholder"
                onClick={() => logoInputRef.current?.click()}
              >
                + Add Logo
              </button>
            )}
          </div>
        </div>

        <div className="studio-paper-meta-grid">
          <div className="studio-paper-meta-col">
            <span className="studio-paper-kicker">Address</span>
            <InlineTextarea
              value={profile.address}
              onCommit={(address) => patchProfile({ address })}
              placeholder="Street, Suite, City, State ZIP"
              ariaLabel="Studio address"
              rows={2}
              className="studio-paper-inline"
            />
          </div>
          <div className="studio-paper-meta-col">
            <span className="studio-paper-kicker">Contact</span>
            <InlineInput
              value={profile.phone}
              onCommit={(phone) => patchProfile({ phone })}
              placeholder="Phone number"
              ariaLabel="Studio phone"
              type="tel"
              className="studio-paper-inline"
            />
            <InlineInput
              value={profile.email}
              onCommit={(email) => patchProfile({ email })}
              placeholder="hello@yourstudio.com"
              ariaLabel="Studio email"
              type="email"
              className="studio-paper-inline"
            />
            <InlineInput
              value={profile.website}
              onCommit={(website) => patchProfile({ website })}
              placeholder="yourstudio.com"
              ariaLabel="Studio website"
              className="studio-paper-inline"
            />
          </div>
          <div className="studio-paper-meta-col">
            <span className="studio-paper-kicker">Business ID / Currency</span>
            <InlineInput
              value={profile.taxId}
              onCommit={(taxId) => patchProfile({ taxId })}
              placeholder="EIN / Tax ID (optional)"
              ariaLabel="Studio tax ID"
              className="studio-paper-inline"
            />
            <InlineInput
              value={profile.currency}
              onCommit={(currency) => patchProfile({ currency: currency.toUpperCase() || 'USD' })}
              placeholder="USD"
              ariaLabel="Studio currency"
              className="studio-paper-inline"
            />
          </div>
        </div>

        <div className="studio-paper-divider" />

        <div className="studio-paper-block">
          <span className="studio-paper-kicker">Default Payment Terms (Quotes &amp; Client Agreements)</span>
          <InlineTextarea
            value={profile.defaultPaymentTerms}
            onCommit={(defaultPaymentTerms) => patchProfile({ defaultPaymentTerms })}
            placeholder="50% deposit upon booking; remaining 50% Net 15 upon delivery."
            ariaLabel="Default payment terms"
            rows={2}
            className="studio-paper-inline"
          />
        </div>

        <div className="studio-paper-block">
          <span className="studio-paper-kicker">Document Footer Notice</span>
          <InlineInput
            value={profile.legalNotice}
            onCommit={(legalNotice) => patchProfile({ legalNotice })}
            placeholder="Standard legal footer notice"
            ariaLabel="Document footer notice"
            className="studio-paper-inline"
          />
        </div>
      </section>

      {/* Studio Preset & Sidebar Visibility */}
      <div className="studio-two-col">
        <section className="studio-card" aria-labelledby="studio-preset-heading">
          <h3 id="studio-preset-heading" className="studio-card-title">
            Studio Style
          </h3>
          <p className="studio-card-sub">
            {STUDIO_PRESET_INFO[profile.preset].summary}
          </p>
          <SegmentedControl<StudioPresetId>
            value={profile.preset}
            options={PRESET_OPTIONS}
            ariaLabel="Studio preset"
            onChange={(preset) => dispatch({ type: 'set-preset', preset }, `Studio style: ${STUDIO_PRESET_INFO[preset].label}`)}
          />
        </section>

        <section className="studio-card" aria-labelledby="studio-tools-vis-heading">
          <h3 id="studio-tools-vis-heading" className="studio-card-title">
            Visible Studio Tools
          </h3>
          <p className="studio-card-sub">
            Hide anything you don&apos;t need right now — your data stays safely stored.
          </p>
          <div className="studio-toggle-list">
            {SECTION_TOGGLES.map((sec) => {
              const visible = !profile.hiddenSections.includes(sec.id)
              return (
                <div key={sec.id} className="studio-toggle-block">
                  <div className="studio-toggle-row">
                    <div>
                      <div className="studio-toggle-name">{sec.label}</div>
                      <div className="studio-toggle-desc">{sec.desc}</div>
                    </div>
                    <ToggleSwitch
                      checked={visible}
                      label={`Show ${sec.label}`}
                      onChange={(next) => {
                        dispatch({ type: 'toggle-section', section: sec.id, visible: next })
                      }}
                    />
                  </div>
                  {sec.id === 'inventory' && visible
                    ? INVENTORY_KIND_TOGGLES.map((kind) => {
                        const kindVisible = !profile.hiddenSections.includes(kind.id)
                        return (
                          <div key={kind.id} className="studio-toggle-row studio-toggle-subrow">
                            <div>
                              <div className="studio-toggle-name">{kind.label}</div>
                              <div className="studio-toggle-desc">{kind.desc}</div>
                            </div>
                            <ToggleSwitch
                              checked={kindVisible}
                              label={`Show ${kind.label}`}
                              onChange={(next) => {
                                dispatch({ type: 'toggle-section', section: kind.id, visible: next })
                              }}
                            />
                          </div>
                        )
                      })
                    : null}
                </div>
              )
            })}
          </div>
        </section>
      </div>
    </div>
  )
}

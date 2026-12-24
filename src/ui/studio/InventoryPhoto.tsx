import { MediaThumb } from '../media'
import { storeImageFile } from '../media-store'

export function InventoryPhoto({
  hash,
  alt,
  onChange,
}: {
  hash?: string
  alt: string
  onChange: (photoMediaId: string | undefined) => void
}) {
  const label = alt.trim() || 'item'
  return (
    <div className="studio-item-photo">
      <label className="ui-avatar-drop studio-item-photo-drop" title={hash ? `Replace photo of ${label}` : `Add photo of ${label}`}>
        {hash ? (
          <MediaThumb hash={hash} alt={label} className="studio-item-photo-img" />
        ) : (
          <span className="studio-item-photo-placeholder" aria-hidden="true">
            +
          </span>
        )}
        <span className="sr-only">{hash ? `Replace photo of ${label}` : `Add photo of ${label}`}</span>
        <input
          type="file"
          accept="image/*"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (!file) return
            void storeImageFile(file).then((saved) => onChange(saved.hash))
          }}
        />
      </label>
      {hash ? (
        <button
          type="button"
          className="studio-item-photo-clear"
          aria-label={`Remove photo of ${label}`}
          onClick={() => onChange(undefined)}
        >
          ×
        </button>
      ) : null}
    </div>
  )
}

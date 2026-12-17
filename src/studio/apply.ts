import { defaultCrewMeta, STUDIO_PRESET_INFO } from './defaults'
import type { StudioCommand, StudioSectionId, StudioWorkspace } from './types'

export function applyStudio(
  state: StudioWorkspace,
  command: StudioCommand,
  now: string = new Date().toISOString(),
): StudioWorkspace {
  switch (command.type) {
    case 'update-profile':
      return {
        ...state,
        updatedAt: now,
        profile: {
          ...state.profile,
          ...command.patch,
        },
      }
    case 'set-preset': {
      const info = STUDIO_PRESET_INFO[command.preset]
      return {
        ...state,
        updatedAt: now,
        profile: {
          ...state.profile,
          preset: command.preset,
          hiddenSections: [...info.hiddenSections],
        },
      }
    }
    case 'toggle-section': {
      const hidden = new Set<StudioSectionId>(state.profile.hiddenSections)
      if (command.section === 'projects') hidden.delete('projects')
      else if (command.visible) hidden.delete(command.section)
      else hidden.add(command.section)
      return {
        ...state,
        updatedAt: now,
        profile: {
          ...state.profile,
          hiddenSections: [...hidden],
        },
      }
    }
    case 'add-gear-kit':
      return {
        ...state,
        updatedAt: now,
        gearKits: [...state.gearKits, command.kit],
      }
    case 'update-gear-kit':
      return {
        ...state,
        updatedAt: now,
        gearKits: state.gearKits.map((kit) =>
          kit.id === command.kitId ? { ...kit, ...command.patch } : kit,
        ),
      }
    case 'remove-gear-kit':
      return {
        ...state,
        updatedAt: now,
        gearKits: state.gearKits.filter((kit) => kit.id !== command.kitId),
        gearItems: state.gearItems.map((item) =>
          item.kitId === command.kitId ? { ...item, kitId: undefined } : item,
        ),
      }
    case 'add-gear-item':
      return {
        ...state,
        updatedAt: now,
        gearItems: [command.item, ...state.gearItems],
      }
    case 'add-gear-items':
      return {
        ...state,
        updatedAt: now,
        gearKits: command.kits ? [...state.gearKits, ...command.kits] : state.gearKits,
        gearItems: [...command.items, ...state.gearItems],
      }
    case 'update-gear-item':
      return {
        ...state,
        updatedAt: now,
        gearItems: state.gearItems.map((item) =>
          item.id === command.itemId ? { ...item, ...command.patch } : item,
        ),
      }
    case 'remove-gear-item':
      return {
        ...state,
        updatedAt: now,
        gearItems: state.gearItems.filter((item) => item.id !== command.itemId),
      }
    case 'upsert-crew-meta': {
      const current = state.crewMeta[command.contactId] ?? defaultCrewMeta(command.contactId)
      return {
        ...state,
        updatedAt: now,
        crewMeta: {
          ...state.crewMeta,
          [command.contactId]: {
            ...current,
            ...command.patch,
            contactId: command.contactId,
          },
        },
      }
    }
    case 'remove-crew-meta': {
      const next = { ...state.crewMeta }
      delete next[command.contactId]
      return {
        ...state,
        updatedAt: now,
        crewMeta: next,
      }
    }
    case 'add-client':
      return {
        ...state,
        updatedAt: now,
        clients: [command.client, ...state.clients],
      }
    case 'update-client':
      return {
        ...state,
        updatedAt: now,
        clients: state.clients.map((client) =>
          client.id === command.clientId ? { ...client, ...command.patch } : client,
        ),
      }
    case 'remove-client':
      return {
        ...state,
        updatedAt: now,
        clients: state.clients.filter((client) => client.id !== command.clientId),
      }
    case 'add-studio-location':
      return {
        ...state,
        updatedAt: now,
        locations: [command.location, ...state.locations],
      }
    case 'update-studio-location':
      return {
        ...state,
        updatedAt: now,
        locations: state.locations.map((loc) =>
          loc.id === command.locationId ? { ...loc, ...command.patch } : loc,
        ),
      }
    case 'remove-studio-location':
      return {
        ...state,
        updatedAt: now,
        locations: state.locations.filter((loc) => loc.id !== command.locationId),
      }
    case 'add-legal-doc':
      return {
        ...state,
        updatedAt: now,
        legalDocs: [command.doc, ...state.legalDocs],
      }
    case 'update-legal-doc':
      return {
        ...state,
        updatedAt: now,
        legalDocs: state.legalDocs.map((doc) =>
          doc.id === command.docId ? { ...doc, ...command.patch, updatedAt: now } : doc,
        ),
      }
    case 'remove-legal-doc':
      return {
        ...state,
        updatedAt: now,
        legalDocs: state.legalDocs.filter((doc) => doc.id !== command.docId),
      }
    case 'replace-workspace':
      return {
        ...command.workspace,
        updatedAt: now,
      }
  }
}

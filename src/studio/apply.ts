import { defaultCrewMeta, normalizeStudioWorkspace, STUDIO_PRESET_INFO } from './defaults'
import { isStudioInventoryKind, type StudioCommand, type StudioSectionId, type StudioWorkspace } from './types'

export function applyStudio(
  state: StudioWorkspace,
  command: StudioCommand,
  now: string = new Date().toISOString(),
): StudioWorkspace {
  const current = normalizeStudioWorkspace(state)
  switch (command.type) {
    case 'update-profile':
      return {
        ...current,
        updatedAt: now,
        profile: {
          ...current.profile,
          ...command.patch,
        },
      }
    case 'set-preset': {
      const info = STUDIO_PRESET_INFO[command.preset]
      return {
        ...current,
        updatedAt: now,
        profile: {
          ...current.profile,
          preset: command.preset,
          hiddenSections: [...info.hiddenSections],
        },
      }
    }
    case 'toggle-section': {
      const hidden = new Set<StudioSectionId>(current.profile.hiddenSections)
      if (command.section === 'projects') hidden.delete('projects')
      else if (command.visible) {
        hidden.delete(command.section)
        if (isStudioInventoryKind(command.section)) hidden.delete('inventory')
      } else hidden.add(command.section)
      return {
        ...current,
        updatedAt: now,
        profile: {
          ...current.profile,
          hiddenSections: [...hidden],
        },
      }
    }
    case 'add-gear-kit':
      return {
        ...current,
        updatedAt: now,
        gearKits: [...current.gearKits, command.kit],
      }
    case 'update-gear-kit':
      return {
        ...current,
        updatedAt: now,
        gearKits: current.gearKits.map((kit) =>
          kit.id === command.kitId ? { ...kit, ...command.patch } : kit,
        ),
      }
    case 'remove-gear-kit':
      return {
        ...current,
        updatedAt: now,
        gearKits: current.gearKits.filter((kit) => kit.id !== command.kitId),
        gearItems: current.gearItems.map((item) =>
          item.kitId === command.kitId ? { ...item, kitId: undefined } : item,
        ),
      }
    case 'add-gear-item':
      return {
        ...current,
        updatedAt: now,
        gearItems: [command.item, ...current.gearItems],
      }
    case 'add-gear-items':
      return {
        ...current,
        updatedAt: now,
        gearKits: command.kits ? [...current.gearKits, ...command.kits] : current.gearKits,
        gearItems: [...command.items, ...current.gearItems],
      }
    case 'update-gear-item':
      return {
        ...current,
        updatedAt: now,
        gearItems: current.gearItems.map((item) =>
          item.id === command.itemId ? { ...item, ...command.patch } : item,
        ),
      }
    case 'remove-gear-item':
      return {
        ...current,
        updatedAt: now,
        gearItems: current.gearItems.filter((item) => item.id !== command.itemId),
      }
    case 'add-prop-group':
      return {
        ...current,
        updatedAt: now,
        propGroups: [...current.propGroups, command.group],
      }
    case 'update-prop-group':
      return {
        ...current,
        updatedAt: now,
        propGroups: current.propGroups.map((group) =>
          group.id === command.groupId ? { ...group, ...command.patch } : group,
        ),
      }
    case 'remove-prop-group':
      return {
        ...current,
        updatedAt: now,
        propGroups: current.propGroups.filter((group) => group.id !== command.groupId),
        propItems: current.propItems.map((item) =>
          item.groupId === command.groupId ? { ...item, groupId: undefined } : item,
        ),
      }
    case 'add-prop-item':
      return {
        ...current,
        updatedAt: now,
        propItems: [command.item, ...current.propItems],
      }
    case 'add-prop-items':
      return {
        ...current,
        updatedAt: now,
        propGroups: command.groups ? [...current.propGroups, ...command.groups] : current.propGroups,
        propItems: [...command.items, ...current.propItems],
      }
    case 'update-prop-item':
      return {
        ...current,
        updatedAt: now,
        propItems: current.propItems.map((item) =>
          item.id === command.itemId ? { ...item, ...command.patch } : item,
        ),
      }
    case 'remove-prop-item':
      return {
        ...current,
        updatedAt: now,
        propItems: current.propItems.filter((item) => item.id !== command.itemId),
      }
    case 'add-costume-group':
      return {
        ...current,
        updatedAt: now,
        costumeGroups: [...current.costumeGroups, command.group],
      }
    case 'update-costume-group':
      return {
        ...current,
        updatedAt: now,
        costumeGroups: current.costumeGroups.map((group) =>
          group.id === command.groupId ? { ...group, ...command.patch } : group,
        ),
      }
    case 'remove-costume-group':
      return {
        ...current,
        updatedAt: now,
        costumeGroups: current.costumeGroups.filter((group) => group.id !== command.groupId),
        costumeItems: current.costumeItems.map((item) =>
          item.groupId === command.groupId ? { ...item, groupId: undefined } : item,
        ),
      }
    case 'add-costume-item':
      return {
        ...current,
        updatedAt: now,
        costumeItems: [command.item, ...current.costumeItems],
      }
    case 'add-costume-items':
      return {
        ...current,
        updatedAt: now,
        costumeGroups: command.groups
          ? [...current.costumeGroups, ...command.groups]
          : current.costumeGroups,
        costumeItems: [...command.items, ...current.costumeItems],
      }
    case 'update-costume-item':
      return {
        ...current,
        updatedAt: now,
        costumeItems: current.costumeItems.map((item) =>
          item.id === command.itemId ? { ...item, ...command.patch } : item,
        ),
      }
    case 'remove-costume-item':
      return {
        ...current,
        updatedAt: now,
        costumeItems: current.costumeItems.filter((item) => item.id !== command.itemId),
      }
    case 'add-stop-motion-group':
      return {
        ...current,
        updatedAt: now,
        stopMotionGroups: [...current.stopMotionGroups, command.group],
      }
    case 'update-stop-motion-group':
      return {
        ...current,
        updatedAt: now,
        stopMotionGroups: current.stopMotionGroups.map((group) =>
          group.id === command.groupId ? { ...group, ...command.patch } : group,
        ),
      }
    case 'remove-stop-motion-group':
      return {
        ...current,
        updatedAt: now,
        stopMotionGroups: current.stopMotionGroups.filter((group) => group.id !== command.groupId),
        stopMotionItems: current.stopMotionItems.map((item) =>
          item.groupId === command.groupId ? { ...item, groupId: undefined } : item,
        ),
      }
    case 'add-stop-motion-item':
      return {
        ...current,
        updatedAt: now,
        stopMotionItems: [command.item, ...current.stopMotionItems],
      }
    case 'add-stop-motion-items':
      return {
        ...current,
        updatedAt: now,
        stopMotionGroups: command.groups
          ? [...current.stopMotionGroups, ...command.groups]
          : current.stopMotionGroups,
        stopMotionItems: [...command.items, ...current.stopMotionItems],
      }
    case 'update-stop-motion-item':
      return {
        ...current,
        updatedAt: now,
        stopMotionItems: current.stopMotionItems.map((item) =>
          item.id === command.itemId ? { ...item, ...command.patch } : item,
        ),
      }
    case 'remove-stop-motion-item':
      return {
        ...current,
        updatedAt: now,
        stopMotionItems: current.stopMotionItems.filter((item) => item.id !== command.itemId),
      }
    case 'upsert-crew-meta': {
      const meta = current.crewMeta[command.contactId] ?? defaultCrewMeta(command.contactId)
      return {
        ...current,
        updatedAt: now,
        crewMeta: {
          ...current.crewMeta,
          [command.contactId]: {
            ...meta,
            ...command.patch,
            contactId: command.contactId,
          },
        },
      }
    }
    case 'remove-crew-meta': {
      const next = { ...current.crewMeta }
      delete next[command.contactId]
      return {
        ...current,
        updatedAt: now,
        crewMeta: next,
      }
    }
    case 'add-client':
      return {
        ...current,
        updatedAt: now,
        clients: [command.client, ...current.clients],
      }
    case 'update-client':
      return {
        ...current,
        updatedAt: now,
        clients: current.clients.map((client) =>
          client.id === command.clientId ? { ...client, ...command.patch } : client,
        ),
      }
    case 'remove-client':
      return {
        ...current,
        updatedAt: now,
        clients: current.clients.filter((client) => client.id !== command.clientId),
      }
    case 'add-studio-location':
      return {
        ...current,
        updatedAt: now,
        locations: [command.location, ...current.locations],
      }
    case 'update-studio-location':
      return {
        ...current,
        updatedAt: now,
        locations: current.locations.map((loc) =>
          loc.id === command.locationId ? { ...loc, ...command.patch } : loc,
        ),
      }
    case 'remove-studio-location':
      return {
        ...current,
        updatedAt: now,
        locations: current.locations.filter((loc) => loc.id !== command.locationId),
      }
    case 'add-legal-doc':
      return {
        ...current,
        updatedAt: now,
        legalDocs: [command.doc, ...current.legalDocs],
      }
    case 'update-legal-doc':
      return {
        ...current,
        updatedAt: now,
        legalDocs: current.legalDocs.map((doc) =>
          doc.id === command.docId ? { ...doc, ...command.patch, updatedAt: now } : doc,
        ),
      }
    case 'remove-legal-doc':
      return {
        ...current,
        updatedAt: now,
        legalDocs: current.legalDocs.filter((doc) => doc.id !== command.docId),
      }
    case 'replace-workspace':
      return {
        ...normalizeStudioWorkspace(command.workspace),
        updatedAt: now,
      }
  }
}

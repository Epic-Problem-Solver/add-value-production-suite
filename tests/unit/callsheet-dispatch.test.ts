import { describe, expect, it } from 'vitest'
import { harvestMoon } from '../../src/sample/harvest-moon'
import { shootDays } from '../../src/schedule/days'
import {
  buildCallSheetDispatchPayload,
  buildSmsComposeHref,
  fetchCallSheetStatus,
  publishCallSheet,
  relayWsEndpoint,
  sendCallSheetNotifications,
  summarizeCallSheetReceipts,
  syncAuthHeaders,
} from '../../src/sync'
import type { Contact } from '../../src/model'
// @ts-expect-error Node relay is plain ESM .mjs
import { createSyncRelayServer } from '../../sync-relay/node/server.mjs'

describe('automated call sheet delivery & read receipts', () => {
  it('publishes personalized crew pages, tracks Sent -> Opened -> Confirmed, and preserves links across v2 updates', async () => {
    const relay = createSyncRelayServer({ host: '127.0.0.1', port: 0 })
    const { wsUrl } = await relay.listen()

    try {
      const project = harvestMoon()
      const schedule = project.schedules[0]!
      schedule.strips.unshift({ kind: 'day', id: 'day-1', label: 'Day 1', date: '2026-06-01' })
      const firstDay = shootDays(project)[0]
      expect(firstDay).toBeTruthy()
      const dayId = firstDay!.dayId

      const contacts: Contact[] = [
        {
          id: 'c-dp',
          name: 'Maya Lin',
          email: 'maya@example.com',
          phone: '+15550101234',
          notes: '',
          shareOnCallSheet: 'name-role-phone-email',
        },
        {
          id: 'c-gaffer',
          name: 'Sam Patel',
          email: 'sam@example.com',
          phone: '+15550105678',
          notes: '',
          shareOnCallSheet: 'name-role-phone-email',
        },
      ]

      const sheet = {
        id: 'cs-day-1',
        dayId,
        scheduleId: project.activeScheduleId,
        generalCall: '07:00',
        locationIds: project.locations.slice(0, 1).map((l) => l.id),
        calls: [
          { contactId: 'c-dp', time: '06:30', privateNote: 'Bring 35mm anamorphic' },
          { contactId: 'c-gaffer', time: '07:00' },
        ],
        notes: [],
        links: [],
        forCast: false,
        hideCrewPhones: false,
      }

      const payload = buildCallSheetDispatchPayload(project, sheet, contacts)
      expect(payload).not.toBeNull()
      expect(payload!.recipients).toHaveLength(2)
      expect(payload!.recipients[0]?.html).toContain('Bring 35mm anamorphic')

      // 1. Publish v1 & send notifications (local preview mode)
      const published = await publishCallSheet(wsUrl, payload!)
      expect(published.version).toBe(1)
      expect(published.deliveryMode).toBe('local-preview')

      const sent = await sendCallSheetNotifications(wsUrl, published.dispatchId)
      expect(summarizeCallSheetReceipts(sent.recipients)).toEqual({
        total: 2,
        sent: 2,
        opened: 0,
        confirmed: 0,
        unconfirmed: 2,
      })

      const maya = sent.recipients.find((r) => r.contactId === 'c-dp')!
      expect(maya.url).toContain(`/callsheets/${published.dispatchId}/r/${maya.token}`)

      // 2. Maya opens her link -> receipt upgrades to Opened
      const pageRes = await fetch(maya.url)
      expect(pageRes.ok).toBe(true)
      const html = await pageRes.text()
      expect(html).toContain('Confirm call time')
      expect(html).toContain('Maya Lin')
      expect(html).toContain('06:30')

      const afterOpen = await fetchCallSheetStatus(wsUrl, published.dispatchId)
      expect(afterOpen.recipients.find((r) => r.contactId === 'c-dp')?.status).toBe('opened')
      expect(afterOpen.recipients.find((r) => r.contactId === 'c-gaffer')?.status).toBe('sent')

      // 3. Maya clicks Confirm -> receipt upgrades to Confirmed
      const confirmRes = await fetch(`${maya.url}/confirm`, { method: 'POST' })
      expect(confirmRes.ok).toBe(true)
      const afterConfirm = await fetchCallSheetStatus(wsUrl, published.dispatchId)
      expect(summarizeCallSheetReceipts(afterConfirm.recipients)).toEqual({
        total: 2,
        sent: 2,
        opened: 1,
        confirmed: 1,
        unconfirmed: 1,
      })

      // 4. Publish v2 update -> keeps Maya's exact token URL & resets confirmation for the new version
      const v2Payload = buildCallSheetDispatchPayload(
        project,
        { ...sheet, generalCall: '06:00' },
        contacts,
        published.dispatchId,
      )!
      const v2 = await publishCallSheet(wsUrl, v2Payload)
      expect(v2.version).toBe(2)
      const mayaV2 = v2.recipients.find((r) => r.contactId === 'c-dp')!
      expect(mayaV2.token).toBe(maya.token)
      expect(mayaV2.status).toBe('pending')
    } finally {
      await relay.close()
    }
  })

  it('builds one-tap sms: compose links and attaches optional sync auth credentials cleanly', () => {
    const href = buildSmsComposeHref(
      '+1 (555) 010-1234',
      'Harvest Moon',
      'Day 1',
      '06:30',
      'https://sync.example.com/callsheets/d1/r/t1',
    )
    expect(href).toMatch(/^sms:\+15550101234\?&body=/)
    expect(decodeURIComponent(href)).toContain('Harvest Moon (Day 1): Your call time is 06:30.')
    expect(decodeURIComponent(href)).toContain('https://sync.example.com/callsheets/d1/r/t1')

    expect(syncAuthHeaders('')).toEqual({})
    expect(syncAuthHeaders('  AVPS-INDIE-123  ')).toEqual({
      authorization: 'Bearer AVPS-INDIE-123',
    })
    expect(relayWsEndpoint('wss://sync.example.com', 'room-1')).toBe(
      'wss://sync.example.com/rooms/room-1/ws',
    )
    expect(relayWsEndpoint('wss://sync.example.com', 'room-1', 'AVPS-INDIE-123')).toBe(
      'wss://sync.example.com/rooms/room-1/ws?key=AVPS-INDIE-123',
    )
  })
})

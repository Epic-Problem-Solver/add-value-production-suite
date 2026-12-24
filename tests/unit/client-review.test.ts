import { describe, expect, it } from 'vitest'
import { createProject, type MoodBoard, type ShotList, type Storyboard } from '../../src/model'
import {
  buildMoodBoardReviewPayload,
  buildShotListReviewPayload,
  buildStoryboardReviewPayload,
  fetchClientReviewStatus,
  postClientReviewComment,
  publishClientReview,
  resolveClientReviewComment,
} from '../../src/sync'
// @ts-expect-error Node relay is plain ESM .mjs
import { createSyncRelayServer } from '../../sync-relay/node/server.mjs'

describe('shareable client review links, comments & approvals', () => {
  it('publishes reviews, accepts client comments + approval, resolves comments, and preserves link on v2', async () => {
    const relay = createSyncRelayServer({ host: '127.0.0.1', port: 0 })
    const { wsUrl } = await relay.listen()

    try {
      const project = createProject({ title: 'Neon Harbor' })
      const board: MoodBoard = {
        id: 'mb-1',
        name: 'Act 1 Lookbook',
        scope: 'overall',
        notes: 'Warm sodium vapor against wet asphalt.',
        items: [
          {
            id: 'item-1',
            image: '',
            caption: 'Rain-slick dock',
            notes: 'Anamorphic streak reference',
            palette: [{ r: 217, g: 119, b: 6 }],
          },
        ],
      }
      const storyboard: Storyboard = {
        id: 'sb-1',
        name: 'Opening Sequence',
        aspectRatio: '2.39:1',
        frames: [
          {
            id: 'f-1',
            number: '1A',
            title: 'Wide establishing harbor',
            notes: 'Slow push-in',
            shotSize: 'WS',
            durationSec: 4,
          },
        ],
      }
      const shotList: ShotList = {
        id: 'sl-1',
        name: 'Day 1 Camera A',
        shots: [
          {
            id: 'sh-1',
            number: '1',
            description: 'Hero walks onto pier',
            size: 'MS',
            angle: 'Eye Level',
            movement: 'Dolly In',
            lens: '50mm',
            equipment: 'Steadicam',
            notes: '',
          },
        ],
      }

      // Check all 3 payload builders
      const mbPayload = await buildMoodBoardReviewPayload(project, board)
      expect(mbPayload.items[0]?.palette).toEqual(['#d97706'])

      const slPayload = await buildShotListReviewPayload(project, shotList)
      expect(slPayload.items[0]?.meta).toContain('50mm')

      const sbPayload = await buildStoryboardReviewPayload(project, storyboard)
      expect(sbPayload.items[0]?.meta).toContain('4s')

      // 1. Publish v1 storyboard review
      const published = await publishClientReview(wsUrl, sbPayload)
      expect(published.version).toBe(1)
      expect(published.approval.status).toBe('pending')
      expect(published.url).toContain(`/reviews/${published.reviewId}/v/${published.token}`)

      // 2. Client opens the zero-login web page
      const pageRes = await fetch(published.url)
      expect(pageRes.ok).toBe(true)
      const html = await pageRes.text()
      expect(html).toContain('Opening Sequence')
      expect(html).toContain('Wide establishing harbor')
      expect(html).toContain('Approve')

      // 3. Client posts a pinned comment and approves
      const afterComment = await postClientReviewComment(wsUrl, published.reviewId, published.token, {
        author: 'Alex (Client)',
        body: 'Love the push-in pacing on frame 1A!',
        itemId: 'f-1',
      })
      expect(afterComment.comments).toHaveLength(1)
      expect(afterComment.comments[0]?.itemId).toBe('f-1')

      const decisionRes = await fetch(`${published.url}/decision`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          status: 'approved',
          by: 'Alex (Client)',
          note: 'Good to lock boards.',
        }),
      })
      expect(decisionRes.ok).toBe(true)

      const fetched = await fetchClientReviewStatus(wsUrl, published.reviewId)
      expect(fetched.approval.status).toBe('approved')
      expect(fetched.approval.by).toBe('Alex (Client)')
      expect(fetched.approval.note).toBe('Good to lock boards.')

      // 4. Producer resolves the client comment
      const commentId = fetched.comments[0]!.id
      const resolved = await resolveClientReviewComment(wsUrl, published.reviewId, commentId, true)
      expect(resolved.comments[0]?.resolved).toBe(true)

      // 5. Publish v2 -> keeps same URL & comments, resets approval for fresh sign-off
      const v2Payload = await buildStoryboardReviewPayload(project, storyboard, published.reviewId)
      const v2 = await publishClientReview(wsUrl, v2Payload)
      expect(v2.version).toBe(2)
      expect(v2.url).toBe(published.url)
      expect(v2.comments).toHaveLength(1)
      expect(v2.approval.status).toBe('pending')
    } finally {
      await relay.close()
    }
  })
})

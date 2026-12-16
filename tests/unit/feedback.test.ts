import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  FEEDBACK_EMAIL,
  GITHUB_ISSUES_NEW_URL,
  buildFeedbackMailtoUrl,
  buildGithubIssueUrl,
  feedbackAreaForView,
  formatFeedbackMarkdown,
  formatFeedbackSubject,
  formatFeedbackTitle,
  submitFeedbackToWorker,
} from '../../src/ui/feedback'
import {
  formatIssueContent,
  handleFeedbackRequest,
  resetRateLimiterForTests,
  validatePayload,
} from '../../workers/feedback-relay/src/index.mjs'

describe('feedback formatting helpers', () => {
  const sampleDraft = {
    type: 'bug' as const,
    area: 'Stripboard (#/stripboard)',
    summary: 'Dragging a scene near the bottom does not auto-scroll',
    details: 'When moving scene 42 down on a long board, the viewport stays fixed.',
    steps: '1. Open Stripboard\n2. Drag scene 42 downward',
    contact: 'Alex <alex@example.com>',
    environment: {
      appVersion: '0.1.0',
      buildId: 'abc1234',
      screen: 'Stripboard (#/stripboard)',
      viewport: '1440x900 (desktop, compact, dark theme)',
      browser: 'TestBrowser/1.0',
    },
  }

  it('formats a T3-Code and GitHub-Issues friendly Markdown payload', () => {
    const md = formatFeedbackMarkdown(sampleDraft)
    expect(md).toContain('### [Bug] Dragging a scene near the bottom does not auto-scroll')
    expect(md).toContain('- **Type:** Bug report')
    expect(md).toContain('- **Area:** Stripboard (#/stripboard)')
    expect(md).toContain('- **Labels:** `bug`, `feedback`')
    expect(md).toContain('- **Reply contact:** Alex <alex@example.com>')
    expect(md).toContain('#### Details\nWhen moving scene 42 down')
    expect(md).toContain('#### Steps to reproduce\n1. Open Stripboard')
    expect(md).toContain('#### Environment')
    expect(md).toContain('Add Value Production Suite v0.1.0 (`abc1234`)')
  })

  it('omits optional sections when blank or environment excluded', () => {
    const md = formatFeedbackMarkdown({
      type: 'feature',
      area: 'Home (#/home)',
      summary: 'Batch export sides',
      details: 'Export one PDF per actor in a single click.',
      environment: null,
    })
    expect(md).toContain('### [Feature] Batch export sides')
    expect(md).not.toContain('Reply contact')
    expect(md).not.toContain('Steps to reproduce')
    expect(md).not.toContain('#### Environment')
  })

  it('builds mailto URL targeting feedback@addvaluestudios.com and caps long bodies safely', () => {
    const url = buildFeedbackMailtoUrl(sampleDraft)
    expect(url.startsWith(`mailto:${FEEDBACK_EMAIL}?subject=`)).toBe(true)
    expect(decodeURIComponent(url)).toContain(formatFeedbackSubject(sampleDraft))

    const longUrl = buildFeedbackMailtoUrl({
      ...sampleDraft,
      details: 'A'.repeat(6000),
    })
    expect(longUrl.length).toBeLessThanOrEqual(1900)
    expect(decodeURIComponent(longUrl)).toContain('Truncated for email link')
  })

  it('builds a pre-filled GitHub issue URL with title, body, and labels', () => {
    const url = new URL(buildGithubIssueUrl(sampleDraft))
    expect(`${url.origin}${url.pathname}`).toBe(GITHUB_ISSUES_NEW_URL)
    expect(url.searchParams.get('title')).toBe(formatFeedbackTitle(sampleDraft))
    expect(url.searchParams.get('labels')).toBe('bug,feedback')
    expect(url.searchParams.get('body')).toContain('#### Steps to reproduce')
  })

  it('maps active views to human-readable areas', () => {
    expect(feedbackAreaForView('home')).toBe('Home (#/home)')
    expect(feedbackAreaForView('stripboard')).toBe('Stripboard (#/stripboard)')
    expect(feedbackAreaForView('settings')).toBe('Settings (#/settings)')
  })

  it('submits JSON to the configured worker and returns issue info', async () => {
    const mockFetch = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, issueNumber: 42, issueUrl: 'https://github.com/org/repo/issues/42' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    const result = await submitFeedbackToWorker('https://feedback.example.workers.dev', sampleDraft, mockFetch)
    expect(result).toEqual({
      ok: true,
      issueNumber: 42,
      issueUrl: 'https://github.com/org/repo/issues/42',
    })
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })
})

describe('Cloudflare feedback relay worker', () => {
  beforeEach(() => {
    resetRateLimiterForTests()
  })

  it('validates payloads and catches honeypot spam silently', () => {
    expect(validatePayload({ summary: 'ab', details: 'short' }).ok).toBe(false)
    expect(validatePayload({ summary: 'Valid summary', details: 'ok' }).ok).toBe(false)
    const spam = validatePayload({ summary: 'Buy stuff', details: 'Spam message', website: 'http://spam.test' })
    expect(spam).toEqual({ ok: true, spam: true })

    const valid = validatePayload({
      type: 'ux',
      area: 'Script (#/script)',
      summary: 'Toolbar contrast',
      details: 'Increase button border contrast in light mode.',
    })
    expect(valid.ok).toBe(true)
    if (valid.ok && !valid.spam) {
      const formatted = formatIssueContent(valid.data)
      expect(formatted.title).toBe('[UX] Toolbar contrast')
      expect(formatted.labels).toEqual(['ux', 'feedback'])
      expect(formatted.body).toContain('Increase button border contrast in light mode.')
    }
  })

  it('creates a GitHub issue on valid POST from an allowed origin', async () => {
    const githubFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { title: string; labels: string[]; body: string }
      expect(body.title).toBe('[Feature] Keyboard shortcut for scene lock')
      expect(body.labels).toEqual(['enhancement', 'feedback'])
      expect(body.body).toContain('Pressing Ctrl+L could toggle script lock.')
      return new Response(
        JSON.stringify({
          number: 17,
          html_url: 'https://github.com/Epic-Problem-Solver/add-value-production-suite/issues/17',
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      )
    })

    const req = new Request('https://avps-feedback-relay.workers.dev/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://epic-problem-solver.github.io',
        'CF-Connecting-IP': '203.0.113.10',
      },
      body: JSON.stringify({
        type: 'feature',
        area: 'Script (#/script)',
        summary: 'Keyboard shortcut for scene lock',
        details: 'Pressing Ctrl+L could toggle script lock.',
      }),
    })

    const res = await handleFeedbackRequest(req, { GITHUB_TOKEN: 'ghp_test_token_1234567890' }, null, githubFetch)
    expect(res.status).toBe(201)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://epic-problem-solver.github.io')
    const json = (await res.json()) as { ok: boolean; issueNumber: number; issueUrl: string }
    expect(json).toEqual({
      ok: true,
      issueNumber: 17,
      issueUrl: 'https://github.com/Epic-Problem-Solver/add-value-production-suite/issues/17',
    })
    expect(githubFetch).toHaveBeenCalledTimes(1)
  })

  it('rejects disallowed origins and enforces per-IP rate limits', async () => {
    const blockedReq = new Request('https://avps-feedback-relay.workers.dev/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example',
      },
      body: JSON.stringify({ type: 'bug', summary: 'Hi there', details: 'Should be rejected' }),
    })
    const blocked = await handleFeedbackRequest(blockedReq, { GITHUB_TOKEN: 'ghp_test_token_1234567890' })
    expect(blocked.status).toBe(403)

    const okFetch = vi.fn(async () =>
      new Response(JSON.stringify({ number: 1, html_url: 'https://github.com/o/r/issues/1' }), { status: 201 }),
    )
    for (let i = 0; i < 5; i += 1) {
      const req = new Request('https://avps-feedback-relay.workers.dev/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:5173',
          'CF-Connecting-IP': '198.51.100.7',
        },
        body: JSON.stringify({ type: 'general', summary: `Note ${i}`, details: 'Some valid feedback body.' }),
      })
      const res = await handleFeedbackRequest(req, { GITHUB_TOKEN: 'ghp_test_token_1234567890' }, null, okFetch)
      expect(res.status).toBe(201)
    }

    const limitedReq = new Request('https://avps-feedback-relay.workers.dev/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:5173',
        'CF-Connecting-IP': '198.51.100.7',
      },
      body: JSON.stringify({ type: 'general', summary: 'Note 6', details: 'Rate limited body.' }),
    })
    const limited = await handleFeedbackRequest(limitedReq, { GITHUB_TOKEN: 'ghp_test_token_1234567890' }, null, okFetch)
    expect(limited.status).toBe(429)
  })
})

/* global Response, URL, console, fetch */
/**
 * Cloudflare Worker: Add Value Production Suite feedback relay.
 *
 * Receives structured JSON feedback from the static web app / local launcher
 * and creates a GitHub Issue on Epic-Problem-Solver/add-value-production-suite
 * without requiring the end user to have a GitHub account.
 *
 * Optional: bind Cloudflare Email Routing (SEND_EMAIL) to also forward each
 * submission to feedback@addvaluestudios.com in T3-Code / GitHub-ready Markdown.
 */

const DEFAULT_REPO = 'Epic-Problem-Solver/add-value-production-suite'
const DEFAULT_FEEDBACK_EMAIL = 'feedback@addvaluestudios.com'
const DEFAULT_ALLOWED_ORIGINS = [
  'https://addvalueproductionsuite.com',
  'https://www.addvalueproductionsuite.com',
  'https://epic-problem-solver.github.io',
  'https://productionsuite.addvaluestudios.com',
  'http://localhost:8742',
  'http://127.0.0.1:8742',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
]

const FEEDBACK_TYPES = {
  bug: { label: 'Bug report', prefix: '[Bug]', githubLabels: ['bug', 'feedback'] },
  feature: { label: 'Feature request', prefix: '[Feature]', githubLabels: ['enhancement', 'feedback'] },
  ux: { label: 'UX / Polish', prefix: '[UX]', githubLabels: ['ux', 'feedback'] },
  general: { label: 'General feedback', prefix: '[Feedback]', githubLabels: ['feedback'] },
}

const MAX_SUMMARY = 200
const MAX_DETAILS = 8000
const MAX_STEPS = 4000
const MAX_AREA = 80
const MAX_CONTACT = 200
const MAX_ENV_FIELD = 300
const RATE_WINDOW_MS = 15 * 60 * 1000
const RATE_LIMIT_MAX = 5

/** In-isolate sliding-window rate limiter (zero extra bindings needed). */
const ipBuckets = new Map()

export function resetRateLimiterForTests() {
  ipBuckets.clear()
}

function cleanText(value, maxLen) {
  if (typeof value !== 'string') return ''
  let out = ''
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    const isAllowedControl = code === 9 || code === 10 || code === 13
    const isControl = (code >= 0 && code <= 31 && !isAllowedControl) || code === 127
    if (!isControl) out += value[i]
  }
  return out.replace(/\r\n/g, '\n').trim().slice(0, maxLen)
}

function cleanSingleLine(value, maxLen) {
  return cleanText(value, maxLen).replace(/\s+/g, ' ').trim()
}

function parseAllowedOrigins(env) {
  if (typeof env?.ALLOWED_ORIGINS === 'string' && env.ALLOWED_ORIGINS.trim()) {
    return env.ALLOWED_ORIGINS.split(',')
      .map((item) => item.trim())
      .filter(Boolean)
  }
  return DEFAULT_ALLOWED_ORIGINS
}

function resolveCorsOrigin(request, env) {
  const origin = request.headers.get('Origin')
  if (!origin) return null
  const allowed = parseAllowedOrigins(env)
  if (allowed.includes('*')) return '*'
  return allowed.includes(origin) ? origin : null
}

function corsHeaders(allowedOrigin) {
  const headers = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS, GET',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
  if (allowedOrigin) headers['Access-Control-Allow-Origin'] = allowedOrigin
  return headers
}

function jsonResponse(body, status, allowedOrigin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(allowedOrigin),
    },
  })
}

function checkRateLimit(ip, now = Date.now()) {
  const key = ip || 'unknown'
  const existing = ipBuckets.get(key) ?? []
  const recent = existing.filter((ts) => now - ts < RATE_WINDOW_MS)
  if (recent.length >= RATE_LIMIT_MAX) {
    ipBuckets.set(key, recent)
    return false
  }
  recent.push(now)
  ipBuckets.set(key, recent)
  if (ipBuckets.size > 2000) {
    for (const [bucketKey, timestamps] of ipBuckets.entries()) {
      const kept = timestamps.filter((ts) => now - ts < RATE_WINDOW_MS)
      if (kept.length === 0) ipBuckets.delete(bucketKey)
      else ipBuckets.set(bucketKey, kept)
    }
  }
  return true
}

export function validatePayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid JSON payload.' }
  }

  // Honeypot field: bots often fill hidden inputs; pretend success without filing an issue.
  const honeypot = typeof raw.website === 'string' ? raw.website.trim() : ''
  if (honeypot.length > 0) {
    return { ok: true, spam: true }
  }

  const typeKey = typeof raw.type === 'string' && raw.type in FEEDBACK_TYPES ? raw.type : 'general'
  const summary = cleanSingleLine(raw.summary, MAX_SUMMARY)
  const details = cleanText(raw.details, MAX_DETAILS)
  const steps = cleanText(raw.steps, MAX_STEPS)
  const area = cleanSingleLine(raw.area, MAX_AREA) || 'General'
  const contact = cleanSingleLine(raw.contact, MAX_CONTACT)

  if (summary.length < 3) {
    return { ok: false, error: 'Please include a short summary (at least 3 characters).' }
  }
  if (details.length < 5) {
    return { ok: false, error: 'Please include feedback details (at least 5 characters).' }
  }

  let envInfo = null
  if (raw.environment && typeof raw.environment === 'object' && !Array.isArray(raw.environment)) {
    const appVersion = cleanSingleLine(raw.environment.appVersion, MAX_ENV_FIELD)
    const buildId = cleanSingleLine(raw.environment.buildId, MAX_ENV_FIELD)
    const screen = cleanSingleLine(raw.environment.screen, MAX_ENV_FIELD)
    const viewport = cleanSingleLine(raw.environment.viewport, MAX_ENV_FIELD)
    const browser = cleanSingleLine(raw.environment.browser, MAX_ENV_FIELD)
    if (appVersion || buildId || screen || viewport || browser) {
      envInfo = { appVersion, buildId, screen, viewport, browser }
    }
  }

  return {
    ok: true,
    spam: false,
    data: {
      type: typeKey,
      summary,
      details,
      steps,
      area,
      contact,
      environment: envInfo,
    },
  }
}

export function formatIssueContent(data) {
  const meta = FEEDBACK_TYPES[data.type] ?? FEEDBACK_TYPES.general
  const title = `${meta.prefix} ${data.summary}`
  const lines = [
    `### ${title}`,
    '',
    `- **Type:** ${meta.label}`,
    `- **Area:** ${data.area}`,
    `- **Labels:** ${meta.githubLabels.map((l) => `\`${l}\``).join(', ')}`,
  ]
  if (data.contact) {
    lines.push(`- **Reply contact:** ${data.contact}`)
  }
  lines.push('', '#### Details', data.details)
  if (data.steps) {
    lines.push('', '#### Steps to reproduce', data.steps)
  }
  if (data.environment) {
    lines.push('', '#### Environment')
    if (data.environment.appVersion) {
      const build = data.environment.buildId ? ` (\`${data.environment.buildId}\`)` : ''
      lines.push(`- **App:** Add Value Production Suite v${data.environment.appVersion}${build}`)
    }
    if (data.environment.screen) lines.push(`- **Screen:** ${data.environment.screen}`)
    if (data.environment.viewport) lines.push(`- **Viewport:** ${data.environment.viewport}`)
    if (data.environment.browser) lines.push(`- **Browser:** ${data.environment.browser}`)
  }
  lines.push('', '---', '_Submitted via the Add Value Production Suite in-app feedback form._')

  return {
    title,
    body: lines.join('\n'),
    labels: meta.githubLabels,
  }
}

function buildRawEmail({ from, to, subject, body }) {
  const safeSubject = subject.replace(/[\r\n]+/g, ' ').slice(0, 200)
  const messageId = `<avps-${Date.now()}-${Math.random().toString(36).slice(2, 10)}@addvaluestudios.com>`
  return [
    `From: Add Value Production Suite Feedback <${from}>`,
    `To: <${to}>`,
    `Subject: ${safeSubject}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: ${messageId}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    '',
    body,
  ].join('\r\n')
}

async function maybeSendEmailCopy(env, { title, body, issueUrl, issueNumber }) {
  if (!env?.SEND_EMAIL || typeof env.SEND_EMAIL.send !== 'function') return
  try {
    const { EmailMessage } = await import('cloudflare:email')
    const to = (typeof env.FEEDBACK_EMAIL_TO === 'string' && env.FEEDBACK_EMAIL_TO.trim()) || DEFAULT_FEEDBACK_EMAIL
    const from =
      (typeof env.FEEDBACK_EMAIL_FROM === 'string' && env.FEEDBACK_EMAIL_FROM.trim()) ||
      'noreply@addvaluestudios.com'
    const emailBody = issueUrl ? `${body}\n\nGitHub Issue #${issueNumber}: ${issueUrl}\n` : body
    const raw = buildRawEmail({
      from,
      to,
      subject: `[Production Suite Feedback] ${title}`,
      body: emailBody,
    })
    const message = new EmailMessage(from, to, raw)
    await env.SEND_EMAIL.send(message)
  } catch (err) {
    // Email mirror is best-effort; do not fail feedback submission if GitHub issue succeeded.
    console.error('Optional email copy failed:', err)
  }
}

async function postGitHubIssue(endpoint, token, payload, fetchImpl) {
  return fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'add-value-production-suite-feedback-worker/1.0',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: JSON.stringify(payload),
  })
}

async function createGitHubIssue(env, issue, fetchImpl = fetch) {
  const repo = (typeof env?.GITHUB_REPO === 'string' && env.GITHUB_REPO.trim()) || DEFAULT_REPO
  const token = typeof env?.GITHUB_TOKEN === 'string' ? env.GITHUB_TOKEN.trim() : ''
  if (!token) {
    const err = new Error('Server is missing GITHUB_TOKEN secret.')
    err.code = 'missing_token'
    throw err
  }
  if (!/^[A-Za-z0-9_-]{20,}$/.test(token)) {
    const err = new Error('Server GITHUB_TOKEN secret has invalid format.')
    err.code = 'invalid_token_format'
    throw err
  }

  const endpoint = `https://api.github.com/repos/${repo}/issues`
  let response = await postGitHubIssue(
    endpoint,
    token,
    { title: issue.title, body: issue.body, labels: issue.labels },
    fetchImpl,
  )

  // If GitHub rejects labels (e.g. 422), retry once without labels so feedback still lands.
  if (response.status === 422 && Array.isArray(issue.labels) && issue.labels.length > 0) {
    response = await postGitHubIssue(
      endpoint,
      token,
      { title: issue.title, body: issue.body },
      fetchImpl,
    )
  }

  if (!response.ok) {
    const text = await response.text().catch(() => '')
    let ghMessage = ''
    try {
      const parsedErr = JSON.parse(text)
      if (typeof parsedErr?.message === 'string') ghMessage = parsedErr.message.slice(0, 140)
    } catch {
      // Non-JSON error body
    }
    const err = new Error(`GitHub API error (${response.status}): ${text.slice(0, 300)}`)
    err.status = response.status
    err.code = `github_${response.status}`
    err.ghMessage = ghMessage
    throw err
  }

  const created = await response.json()
  return {
    issueNumber: created.number,
    issueUrl: created.html_url,
  }
}

export async function handleFeedbackRequest(request, env = {}, ctx = null, fetchImpl = fetch) {
  const allowedOrigin = resolveCorsOrigin(request, env)
  const originHeader = request.headers.get('Origin')

  if (request.method === 'OPTIONS') {
    if (originHeader && !allowedOrigin) {
      return jsonResponse({ ok: false, error: 'Origin not allowed.' }, 403, null)
    }
    return new Response(null, { status: 204, headers: corsHeaders(allowedOrigin) })
  }

  const url = new URL(request.url)
  if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
    const rawToken = typeof env?.GITHUB_TOKEN === 'string' ? env.GITHUB_TOKEN.trim() : ''
    return jsonResponse(
      {
        ok: true,
        service: 'avps-feedback-relay',
        repo: env?.GITHUB_REPO || DEFAULT_REPO,
        tokenValidFormat: /^[A-Za-z0-9_-]{20,}$/.test(rawToken),
      },
      200,
      allowedOrigin,
    )
  }

  if (request.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed.' }, 405, allowedOrigin)
  }

  if (originHeader && !allowedOrigin) {
    return jsonResponse({ ok: false, error: 'Origin not allowed.' }, 403, null)
  }

  const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'unknown'
  if (!checkRateLimit(ip)) {
    return jsonResponse(
      { ok: false, error: 'Too many feedback submissions in a short time. Please try again in a few minutes.' },
      429,
      allowedOrigin,
    )
  }

  let parsed
  try {
    parsed = await request.json()
  } catch {
    return jsonResponse({ ok: false, error: 'Request body must be valid JSON.' }, 400, allowedOrigin)
  }

  const validated = validatePayload(parsed)
  if (!validated.ok) {
    return jsonResponse({ ok: false, error: validated.error }, 400, allowedOrigin)
  }

  if (validated.spam) {
    return jsonResponse({ ok: true, issueNumber: null, issueUrl: null }, 200, allowedOrigin)
  }

  const issue = formatIssueContent(validated.data)

  try {
    const created = await createGitHubIssue(env, issue, fetchImpl)
    const emailTask = maybeSendEmailCopy(env, {
      title: issue.title,
      body: issue.body,
      issueNumber: created.issueNumber,
      issueUrl: created.issueUrl,
    })
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(emailTask)
    } else {
      await emailTask
    }
    return jsonResponse(
      {
        ok: true,
        issueNumber: created.issueNumber,
        issueUrl: created.issueUrl,
      },
      201,
      allowedOrigin,
    )
  } catch (error) {
    console.error('Feedback relay failed:', error)
    const code = typeof error?.code === 'string' ? error.code : 'relay_error'
    const detail = typeof error?.ghMessage === 'string' && error.ghMessage ? `: ${error.ghMessage}` : ''
    return jsonResponse(
      {
        ok: false,
        code,
        error: `Could not reach GitHub (${code}${detail}).`,
      },
      502,
      allowedOrigin,
    )
  }
}

export default {
  async fetch(request, env, ctx) {
    return handleFeedbackRequest(request, env, ctx)
  },
}

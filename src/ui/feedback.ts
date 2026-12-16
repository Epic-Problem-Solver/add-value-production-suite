import { APP_VERSION } from '../version'
import type { DensityMode, DevicePosture } from './density'
import { navItems, type NavItemId } from './modules'

export const FEEDBACK_EMAIL = 'feedback@addvaluestudios.com'
export const DEFAULT_FEEDBACK_URL = 'https://feedback.addvaluestudios.com'
export const GITHUB_REPO = 'Epic-Problem-Solver/add-value-production-suite'
export const GITHUB_ISSUES_NEW_URL = `https://github.com/${GITHUB_REPO}/issues/new`

export type FeedbackType = 'bug' | 'feature' | 'ux' | 'general'

export interface FeedbackTypeMeta {
  id: FeedbackType
  label: string
  prefix: string
  githubLabels: readonly string[]
}

export const FEEDBACK_TYPES: readonly FeedbackTypeMeta[] = [
  { id: 'bug', label: 'Bug report', prefix: '[Bug]', githubLabels: ['bug', 'feedback'] },
  { id: 'feature', label: 'Feature request', prefix: '[Feature]', githubLabels: ['enhancement', 'feedback'] },
  { id: 'ux', label: 'UX / Polish', prefix: '[UX]', githubLabels: ['ux', 'feedback'] },
  { id: 'general', label: 'General feedback', prefix: '[Feedback]', githubLabels: ['feedback'] },
]

export interface FeedbackEnvironment {
  appVersion: string
  buildId: string
  screen: string
  viewport: string
  browser: string
}

export interface FeedbackDraft {
  type: FeedbackType
  area: string
  summary: string
  details: string
  steps?: string
  contact?: string
  website?: string
  environment?: FeedbackEnvironment | null
}

export interface FeedbackAreaOption {
  value: string
  label: string
}

export function feedbackAreaOptions(): FeedbackAreaOption[] {
  return [
    { value: 'General', label: 'General' },
    { value: 'Home (#/home)', label: 'Home' },
    ...navItems.map(([id, label]) => ({
      value: `${label} (#/${id})`,
      label,
    })),
  ]
}

export function feedbackAreaForView(view: 'home' | NavItemId): string {
  if (view === 'home') return 'Home (#/home)'
  const match = navItems.find(([id]) => id === view)
  return match ? `${match[1]} (#/${match[0]})` : 'General'
}

export function feedbackTypeMeta(type: FeedbackType): FeedbackTypeMeta {
  return FEEDBACK_TYPES.find((item) => item.id === type) ?? FEEDBACK_TYPES[3]!
}

export function resolveFeedbackEndpoint(): string {
  if (typeof document !== 'undefined') {
    const override = document.documentElement.dataset.feedbackUrl?.trim() ?? ''
    if (override) return override === 'none' ? '' : override
  }
  const fromEnv = typeof import.meta.env?.VITE_FEEDBACK_URL === 'string' ? import.meta.env.VITE_FEEDBACK_URL.trim() : ''
  if (fromEnv) return fromEnv === 'none' ? '' : fromEnv
  return DEFAULT_FEEDBACK_URL
}

export function collectFeedbackEnvironment({
  view,
  posture,
  density,
  theme,
}: {
  view: 'home' | NavItemId
  posture: DevicePosture
  density: DensityMode
  theme: string
}): FeedbackEnvironment {
  const width = typeof window !== 'undefined' ? window.innerWidth : 0
  const height = typeof window !== 'undefined' ? window.innerHeight : 0
  const buildId = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev'
  const browser = typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent : 'Unknown'
  const viewportSize = width > 0 && height > 0 ? `${width}x${height} ` : ''
  return {
    appVersion: APP_VERSION,
    buildId,
    screen: feedbackAreaForView(view),
    viewport: `${viewportSize}(${posture}, ${density}, ${theme} theme)`.trim(),
    browser,
  }
}

export function formatFeedbackTitle(draft: Pick<FeedbackDraft, 'type' | 'summary'>): string {
  const meta = feedbackTypeMeta(draft.type)
  const cleanSummary = draft.summary.replace(/\s+/g, ' ').trim()
  return cleanSummary ? `${meta.prefix} ${cleanSummary}` : `${meta.prefix} Production Suite feedback`
}

export function formatFeedbackSubject(draft: Pick<FeedbackDraft, 'type' | 'summary'>): string {
  return `[Production Suite Feedback] ${formatFeedbackTitle(draft)}`
}

/**
 * Formats feedback as clean GitHub-Flavored Markdown that can be pasted directly
 * into a GitHub Issue or into T3 Code with zero manual cleanup.
 */
export function formatFeedbackMarkdown(draft: FeedbackDraft): string {
  const meta = feedbackTypeMeta(draft.type)
  const title = formatFeedbackTitle(draft)
  const area = draft.area.trim() || 'General'
  const details = draft.details.trim()
  const steps = draft.steps?.trim() ?? ''
  const contact = draft.contact?.trim() ?? ''

  const lines: string[] = [
    `### ${title}`,
    '',
    `- **Type:** ${meta.label}`,
    `- **Area:** ${area}`,
    `- **Labels:** ${meta.githubLabels.map((label) => `\`${label}\``).join(', ')}`,
  ]
  if (contact) {
    lines.push(`- **Reply contact:** ${contact}`)
  }
  lines.push('', '#### Details', details || '(no details entered yet)')
  if (steps) {
    lines.push('', '#### Steps to reproduce', steps)
  }
  if (draft.environment) {
    const env = draft.environment
    lines.push('', '#### Environment')
    const build = env.buildId ? ` (\`${env.buildId}\`)` : ''
    lines.push(`- **App:** Add Value Production Suite v${env.appVersion}${build}`)
    if (env.screen) lines.push(`- **Screen:** ${env.screen}`)
    if (env.viewport) lines.push(`- **Viewport:** ${env.viewport}`)
    if (env.browser) lines.push(`- **Browser:** ${env.browser}`)
  }
  return lines.join('\n')
}

const MAX_MAILTO_URL_LEN = 1900

export function buildFeedbackMailtoUrl(draft: FeedbackDraft): string {
  const subject = encodeURIComponent(formatFeedbackSubject(draft))
  const markdown = formatFeedbackMarkdown(draft)
  const prefix = `mailto:${FEEDBACK_EMAIL}?subject=${subject}&body=`
  const encodedBody = encodeURIComponent(markdown)
  if (prefix.length + encodedBody.length <= MAX_MAILTO_URL_LEN) {
    return `${prefix}${encodedBody}`
  }

  const notice = '\n\n[Truncated for email link — click "Copy formatted" in Production Suite for the full text.]'
  let sliceLen = Math.max(80, Math.floor((MAX_MAILTO_URL_LEN - prefix.length) / 2))
  let body = `${markdown.slice(0, sliceLen)}${notice}`
  while (sliceLen > 40 && prefix.length + encodeURIComponent(body).length > MAX_MAILTO_URL_LEN) {
    sliceLen = Math.floor(sliceLen * 0.8)
    body = `${markdown.slice(0, sliceLen)}${notice}`
  }
  return `${prefix}${encodeURIComponent(body)}`
}

export function buildGithubIssueUrl(draft: FeedbackDraft): string {
  const meta = feedbackTypeMeta(draft.type)
  const params = new URLSearchParams({
    title: formatFeedbackTitle(draft),
    body: formatFeedbackMarkdown(draft),
    labels: meta.githubLabels.join(','),
  })
  return `${GITHUB_ISSUES_NEW_URL}?${params.toString()}`
}

export type FeedbackSubmitResult =
  | { ok: true; issueNumber: number | null; issueUrl: string | null }
  | { ok: false; error: string; offline?: boolean }

export async function submitFeedbackToWorker(
  endpoint: string,
  draft: FeedbackDraft,
  fetchImpl: typeof fetch = fetch,
): Promise<FeedbackSubmitResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, error: 'Offline', offline: true }
  }

  const payload = {
    type: draft.type,
    area: draft.area.trim() || 'General',
    summary: draft.summary.trim(),
    details: draft.details.trim(),
    steps: draft.steps?.trim() ?? '',
    contact: draft.contact?.trim() ?? '',
    website: draft.website ?? '',
    environment: draft.environment ?? null,
  }

  try {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const body = (await response.json().catch(() => null)) as {
      ok?: boolean
      issueNumber?: number | null
      issueUrl?: string | null
      error?: string
    } | null

    if (!response.ok || !body?.ok) {
      return {
        ok: false,
        error: body?.error || `Request failed (${response.status}).`,
      }
    }
    return {
      ok: true,
      issueNumber: typeof body.issueNumber === 'number' ? body.issueNumber : null,
      issueUrl: typeof body.issueUrl === 'string' ? body.issueUrl : null,
    }
  } catch {
    return {
      ok: false,
      error: 'Network error while reaching feedback service.',
    }
  }
}

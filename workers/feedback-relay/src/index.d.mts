export interface WorkerFeedbackEnvironment {
  appVersion?: string
  buildId?: string
  screen?: string
  viewport?: string
  browser?: string
}

export interface WorkerFeedbackData {
  type: 'bug' | 'feature' | 'ux' | 'general'
  summary: string
  details: string
  steps: string
  area: string
  contact: string
  environment: WorkerFeedbackEnvironment | null
}

export type ValidatePayloadResult =
  | { ok: false; error: string }
  | { ok: true; spam: true }
  | { ok: true; spam: false; data: WorkerFeedbackData }

export interface WorkerEnv {
  GITHUB_TOKEN?: string
  GITHUB_REPO?: string
  ALLOWED_ORIGINS?: string
  FEEDBACK_EMAIL_TO?: string
  FEEDBACK_EMAIL_FROM?: string
  SEND_EMAIL?: { send(message: unknown): Promise<void> }
}

export function resetRateLimiterForTests(): void
export function validatePayload(raw: unknown): ValidatePayloadResult
export function formatIssueContent(data: WorkerFeedbackData): {
  title: string
  body: string
  labels: string[]
}
export function handleFeedbackRequest(
  request: Request,
  env?: WorkerEnv,
  ctx?: { waitUntil?(promise: Promise<unknown>): void } | null,
  fetchImpl?: typeof fetch,
): Promise<Response>

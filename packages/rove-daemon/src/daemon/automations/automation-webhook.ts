import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"

export interface WebhookEvent {
  readonly name: string
  readonly action?: string
  readonly branch?: string
  readonly summary: string
  readonly external?: { readonly from: string; readonly text: string }
}

export const WEBHOOK_BODY_PROMPT_MAX_CHARS = 16_000

export function newWebhookSecret(): string {
  return randomBytes(24).toString("hex")
}

export function webhookSignatureValid(
  secret: string,
  body: string | Uint8Array,
  header: string | null | undefined,
): boolean {
  if (!header || !/^sha256=[0-9a-fA-F]{64}$/.test(header)) return false
  const expected = createHmac("sha256", secret).update(body).digest()
  const presented = Buffer.from(header.slice("sha256=".length), "hex")
  return presented.length === expected.length && timingSafeEqual(presented, expected)
}

function field(value: unknown, key: string): unknown {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined
}

export function readWebhookEvent(name: string | null | undefined, body: string): WebhookEvent {
  const event = text(name) ?? "unknown"
  let payload: unknown
  try {
    payload = JSON.parse(body)
  } catch {
    payload = undefined
  }
  const action =
    text(field(payload, "action")) ??
    (event === "create" || event === "delete" ? text(field(payload, "ref_type")) : undefined)
  const repo = text(field(field(payload, "repository"), "full_name"))
  const item = field(payload, "issue") ?? field(payload, "pull_request")
  const number = field(item, "number")
  const url = text(field(item, "html_url"))
  const rawRef = text(field(payload, "ref"))
  const branch =
    text(field(field(field(payload, "pull_request"), "head"), "ref")) ??
    text(field(field(payload, "check_suite"), "head_branch")) ??
    text(field(field(field(payload, "check_run"), "check_suite"), "head_branch")) ??
    text(field(field(payload, "workflow_run"), "head_branch")) ??
    (rawRef?.startsWith("refs/heads/") ? rawRef.slice("refs/heads/".length) : undefined)
  const parts = [
    action ? `${event}.${action}` : event,
    repo && typeof number === "number" ? `${repo}#${number}` : repo,
    url,
  ].filter(Boolean)
  const external =
    text(name) === undefined && body.trim() !== ""
      ? { from: "a webhook POST", text: body.slice(0, WEBHOOK_BODY_PROMPT_MAX_CHARS) }
      : undefined
  return {
    name: event,
    ...(action ? { action } : {}),
    ...(branch ? { branch } : {}),
    summary: parts.join(" "),
    ...(external ? { external } : {}),
  }
}

export function webhookPrecheckEnv(event: WebhookEvent): Record<string, string> {
  return {
    ROVE_WEBHOOK_EVENT: event.name,
    ROVE_WEBHOOK_ACTION: event.action ?? "",
  }
}

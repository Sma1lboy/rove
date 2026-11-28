/**
 * Webhook trigger for a routine: GitHub (or anything that signs the same way)
 * POSTs to the web server's `/hooks/routines/<id>`, the daemon checks the
 * `X-Hub-Signature-256` HMAC against the routine's own secret and fires one
 * run. The secret never leaves the daemon except in the routine record.
 */

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"

/** What fired a webhook run, as the precheck and the prompt see it. */
export interface WebhookEvent {
  /** `X-GitHub-Event`, e.g. `issues`; `unknown` when the sender names none. */
  readonly name: string
  /** The payload's `action` (`opened`, `reopened`…), when it has one. */
  readonly action?: string
  /** Associated branch (PR head, check/workflow branch, or push ref), when present. */
  readonly branch?: string
  /** One line for the prompt: event, repo, number and link when the payload has them. */
  readonly summary: string
  /** Text from outside that goes into the prompt as untrusted data, and who sent it. */
  readonly external?: { readonly from: string; readonly text: string }
}

/** A non-GitHub body reaches the prompt up to this size; GitHub payloads never do. */
export const WEBHOOK_BODY_PROMPT_MAX_CHARS = 16_000

export function newWebhookSecret(): string {
  return randomBytes(24).toString("hex")
}

/** True when `header` is `sha256=<hex>` of `body` under `secret`. Constant-time. */
export function webhookSignatureValid(secret: string, body: string, header: string | null | undefined): boolean {
  if (!header?.startsWith("sha256=")) return false
  const expected = createHmac("sha256", secret).update(body, "utf8").digest()
  const presented = Buffer.from(header.slice("sha256=".length), "hex")
  return presented.length === expected.length && timingSafeEqual(presented, expected)
}

function field(value: unknown, key: string): unknown {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined
}

/**
 * Reads the event out of a JSON body; a body that isn't JSON still fires, with just the event name.
 * A sender that names no event (not GitHub) also gets its body into the prompt, capped.
 */
export function readWebhookEvent(name: string | null | undefined, body: string): WebhookEvent {
  const event = text(name) ?? "unknown"
  let payload: unknown
  try {
    payload = JSON.parse(body)
  } catch {
    payload = undefined
  }
  const action = text(field(payload, "action"))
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

/** Env the precheck runs with, so it can filter: `[ "$ROVE_WEBHOOK_ACTION" = opened ]`. */
export function webhookPrecheckEnv(event: WebhookEvent): Record<string, string> {
  return {
    ROVE_WEBHOOK_EVENT: event.name,
    ROVE_WEBHOOK_ACTION: event.action ?? "",
  }
}

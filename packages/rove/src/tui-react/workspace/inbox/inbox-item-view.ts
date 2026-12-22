import type { RGBA } from "@opentui/core"
import { intlLocale } from "@sma1lboy/rove-core/i18n/index.ts"
import { DEFAULT_GLYPHS, type GlyphSet } from "@sma1lboy/rove-core/lib/pure/display/glyphs.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { AttentionInboxItem } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"

type ThemeColors = { warning: RGBA; success: RGBA; error: RGBA }

export function itemColor(state: AttentionInboxItem["state"], theme: ThemeColors): RGBA {
  if (state === "permission_needed") return theme.warning
  if (state === "turn_complete") return theme.success
  if (state === "rate_limited" || state === "report_missing") return theme.warning
  if (state === "decision_needed") return theme.warning
  return theme.error
}

export function itemGlyph(state: AttentionInboxItem["state"], glyphs: GlyphSet = DEFAULT_GLYPHS): string {
  if (state === "permission_needed") return glyphs.needsInput
  if (state === "turn_complete") return glyphs.done
  if (state === "rate_limited") return glyphs.rateLimited
  if (state === "dead") return glyphs.dead
  if (state === "routine_failed") return glyphs.routineFailed
  if (state === "decision_needed") return glyphs.needsInput
  return glyphs.attention
}

export const GATE_ANSWERED_STATE_KEY = "workspace.inbox.state.gateAnswered"

export function itemStateKey(
  state: AttentionInboxItem["state"],
  detail?: Pick<NonNullable<AttentionInboxItem["detail"]>, "interrupted">,
): string {
  if (detail?.interrupted) return "workspace.inbox.state.interrupted"
  if (state === "permission_needed") return "workspace.inbox.state.needsInput"
  if (state === "turn_complete") return "workspace.inbox.state.done"
  if (state === "rate_limited") return "workspace.inbox.state.rateLimited"
  if (state === "dead") return "workspace.inbox.state.dead"
  if (state === "restored") return "workspace.inbox.state.restored"
  if (state === "routine_failed") return "workspace.inbox.state.routineFailed"
  if (state === "report_missing") return "workspace.inbox.state.reportMissing"
  if (state === "decision_needed") return "workspace.inbox.state.decisionNeeded"
  return "workspace.inbox.state.error"
}

export function reportMissingNote(item: Pick<AttentionInboxItem, "state" | "detail">): string | null {
  if (item.state !== "report_missing") return null
  return item.detail?.note?.trim() || null
}

export function quotaResumeNote(
  state: AttentionInboxItem["state"],
  task: Pick<Task, "quotaResume"> | undefined,
  t: (key: string, params?: Record<string, string>) => string,
): string | null {
  if (state !== "rate_limited") return null
  const raw = task?.quotaResume?.resumeAt
  if (!raw) return null
  const at = Date.parse(raw)
  if (!Number.isFinite(at)) return null
  return t("workspace.inbox.resumesAt", {
    time: new Date(at).toLocaleTimeString(intlLocale(), { hour: "numeric", minute: "2-digit" }),
  })
}

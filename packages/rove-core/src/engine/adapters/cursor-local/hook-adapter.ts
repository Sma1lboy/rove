import { join } from "node:path"
import { roveHookInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
import { userHome } from "../../core/vendor-home.ts"
import { FlatHookAdapter } from "../../hooks/flat-hook-adapter.ts"
import { type FlatHookFormat, mergeFlatHooks, parseFlatHooks } from "../../hooks/flat-hooks.ts"
import { type EngineSessionRef, firstNonEmptyString } from "../../hooks/hook-adapter-base.ts"
import type { HookEventSpec, HookSettingsParse } from "../../hooks/json-hooks.ts"

export const CURSOR_HOOK_EVENT_MAP: readonly HookEventSpec[] = [{ event: "sessionStart", verb: "session-start" }]

const CURSOR_FORMAT: FlatHookFormat = { vendor: "cursor", eventMap: CURSOR_HOOK_EVENT_MAP }

export function cursorHooksPath(home: string = userHome()): string {
  const override = process.env.CURSOR_CONFIG_DIR?.trim()
  return join(override || join(home, ".cursor"), "hooks.json")
}

export function parseCursorHooks(raw: string | undefined): HookSettingsParse {
  return parseFlatHooks(raw)
}

export function mergeCursorHooks(
  current: Record<string, unknown>,
  install: boolean,
  inv: readonly string[] = roveHookInvocation(),
): Record<string, unknown> {
  return mergeFlatHooks(CURSOR_FORMAT, current, install, inv)
}

export class CursorHookAdapter extends FlatHookAdapter {
  readonly vendor = "cursor" as const
  protected readonly format = CURSOR_FORMAT

  globalSettingsPath(): string {
    return cursorHooksPath()
  }

  cwdFromPayload(payload: Record<string, unknown>): string | undefined {
    const roots = payload.workspace_roots
    return Array.isArray(roots) ? firstNonEmptyString(...roots) : undefined
  }

  override sessionFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined {
    const sessionId = firstNonEmptyString(payload.session_id, payload.conversation_id)
    if (!sessionId) return undefined
    const transcriptPath = firstNonEmptyString(payload.transcript_path)
    return { sessionId, ...(transcriptPath ? { transcriptPath } : {}) }
  }
}

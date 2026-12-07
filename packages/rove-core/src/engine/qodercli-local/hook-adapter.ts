import { homedir } from "node:os"
import { join } from "node:path"
import type { EngineActivityDetail, EngineActivityKind } from "@sma1lboy/rove-core/engine/hook-events.ts"
import { CLAUDE_HOOK_EVENT_MAP, ClaudeHookAdapter } from "../claude-code-local/hook-adapter.ts"
import type { HookEventSpec } from "../json-hooks.ts"
import { SessionStartHookAdapter } from "../session-hook-adapter.ts"

export const QODERCLI_HOOK_EVENT_MAP: readonly HookEventSpec[] = CLAUDE_HOOK_EVENT_MAP.map((spec) => ({
  ...spec,
  matcher: spec.matcher ?? "*",
}))

export function qodercliSettingsPath(home: string = homedir()): string {
  const override = process.env.QODER_CONFIG_DIR?.trim()
  return join(override || join(home, ".qoder"), "settings.json")
}

const claude = new ClaudeHookAdapter()

export class QodercliHookAdapter extends SessionStartHookAdapter {
  readonly vendor = "qodercli" as const
  protected readonly eventMap = QODERCLI_HOOK_EVENT_MAP

  globalSettingsPath(): string {
    return qodercliSettingsPath()
  }

  override activityDetailFromPayload(
    kind: EngineActivityKind,
    payload: Record<string, unknown>,
  ): EngineActivityDetail | undefined {
    return claude.activityDetailFromPayload(kind, payload)
  }
}

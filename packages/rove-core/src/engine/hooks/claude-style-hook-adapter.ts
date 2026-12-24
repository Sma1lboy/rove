import { join } from "node:path"
import type { EngineActivityDetail, EngineActivityKind } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { CLAUDE_HOOK_EVENT_MAP, ClaudeHookAdapter } from "../adapters/claude-code-local/hook-adapter.ts"
import { userHome } from "../core/vendor-home.ts"
import type { HookEventSpec } from "./json-hooks.ts"
import { SessionStartHookAdapter } from "./session-hook-adapter.ts"

const claude = new ClaudeHookAdapter()

export function claudeStyleConfigDir(envVar: string, dirName: string, home: string = userHome()): string {
  return process.env[envVar]?.trim() || join(home, dirName)
}

export class ClaudeStyleHookAdapter extends SessionStartHookAdapter {
  constructor(
    readonly vendor: VendorId,
    private readonly configDir: () => string,
    protected readonly eventMap: readonly HookEventSpec[] = CLAUDE_HOOK_EVENT_MAP,
    private readonly settingsFile = "settings.json",
  ) {
    super()
  }

  globalSettingsPath(): string {
    return join(this.configDir(), this.settingsFile)
  }

  override activityDetailFromPayload(
    kind: EngineActivityKind,
    payload: Record<string, unknown>,
  ): EngineActivityDetail | undefined {
    return claude.activityDetailFromPayload(kind, payload)
  }
}

import { dirname, join } from "node:path"
import { userHome } from "../../core/vendor-home.ts"
import { type EngineSessionRef, firstNonEmptyString } from "../../hooks/hook-adapter-base.ts"
import { SessionStartHookAdapter, sessionStartOnly } from "../../hooks/session-hook-adapter.ts"

export const GROK_HOOK_EVENT_MAP = sessionStartOnly()

export function grokConfigDir(home: string = userHome()): string {
  const override = process.env.GROK_HOME?.trim()
  return override || join(home, ".grok")
}

export function grokHooksPath(home: string = userHome()): string {
  return join(grokConfigDir(home), "hooks", "rove.json")
}

export class GrokHookAdapter extends SessionStartHookAdapter {
  readonly vendor = "grok" as const
  protected readonly eventMap = GROK_HOOK_EVENT_MAP

  globalSettingsPath(): string {
    return grokHooksPath()
  }

  protected override installGuardDir(settingsFilePath: string): string {
    return dirname(dirname(settingsFilePath))
  }

  override sessionFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined {
    const sessionId = firstNonEmptyString(payload.session_id, payload.sessionId)
    if (!sessionId) return undefined
    const transcriptPath = firstNonEmptyString(payload.transcript_path, payload.transcriptPath)
    return { sessionId, ...(transcriptPath ? { transcriptPath } : {}) }
  }
}

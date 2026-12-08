import { dirname, join } from "node:path"
import type { EngineSessionRef } from "../hook-adapter.ts"
import { SessionStartHookAdapter, sessionStartOnly } from "../session-hook-adapter.ts"
import { userHome } from "../vendor-home.ts"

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
    const sessionId = firstString(payload.session_id, payload.sessionId)
    if (!sessionId) return undefined
    const transcriptPath = firstString(payload.transcript_path, payload.transcriptPath)
    return { sessionId, ...(transcriptPath ? { transcriptPath } : {}) }
  }
}

function firstString(...values: readonly unknown[]): string | undefined {
  for (const value of values) if (typeof value === "string" && value) return value
  return undefined
}

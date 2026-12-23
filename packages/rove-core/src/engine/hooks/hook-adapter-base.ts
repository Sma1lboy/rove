import type { EngineActivityDetail, EngineActivityKind } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { HookEditOutcome } from "./json-hooks.ts"

export interface EngineSessionRef {
  readonly sessionId: string
  readonly transcriptPath?: string
}

export function firstNonEmptyString(...values: readonly unknown[]): string | undefined {
  for (const value of values) if (typeof value === "string" && value) return value
  return undefined
}

export function sessionRefFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined {
  if (typeof payload.session_id !== "string" || !payload.session_id) return undefined
  return {
    sessionId: payload.session_id,
    ...(typeof payload.transcript_path === "string" && payload.transcript_path
      ? { transcriptPath: payload.transcript_path }
      : {}),
  }
}

export function sessionIdRefFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined {
  const sessionId = typeof payload.session_id === "string" ? payload.session_id : undefined
  return sessionId ? { sessionId } : undefined
}

export const promptContext = (text: string): string =>
  JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: text } })

export interface EngineHookAdapter {
  readonly vendor: VendorId
  readonly setupCommand?: string
  supportsHooks(): boolean
  globalSettingsPath(): string
  hookSourcePath?(): string
  activityDetailFromPayload(
    kind: EngineActivityKind,
    payload: Record<string, unknown>,
  ): EngineActivityDetail | undefined
  sessionFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined
  isUnattendedSession?(env: NodeJS.ProcessEnv, payload?: Record<string, unknown>): boolean
  turnContext?(text: string): string
  installActivityHooks(
    settingsFilePath: string,
    opts?: {
      toolEvents?: boolean
      quiet?: boolean
    },
  ): Promise<HookEditOutcome>
  externallyManagedHooks?(): Promise<{ readonly notice?: string } | undefined>
  removeActivityHooks(settingsFilePath: string): Promise<void>

  supportsWorktreeSync(): boolean
  removeWorktreeSyncHook(settingsFilePath: string): Promise<void>

  removeWorktreeWatchHook(settingsFilePath: string): Promise<void>

  cwdFromPayload?(payload: Record<string, unknown>): string | undefined

  hookConfigRefusal?(raw: string): string | undefined
}

export class NoopHookAdapter implements EngineHookAdapter {
  constructor(readonly vendor: VendorId) {}
  supportsHooks(): boolean {
    return false
  }
  globalSettingsPath(): string {
    return ""
  }
  activityDetailFromPayload(): EngineActivityDetail | undefined {
    return undefined
  }
  sessionFromPayload(): EngineSessionRef | undefined {
    return undefined
  }
  async installActivityHooks(): Promise<HookEditOutcome> {
    return { ok: true }
  }
  async removeActivityHooks(): Promise<void> {}
  supportsWorktreeSync(): boolean {
    return false
  }
  async removeWorktreeSyncHook(): Promise<void> {}
  async removeWorktreeWatchHook(): Promise<void> {}
}

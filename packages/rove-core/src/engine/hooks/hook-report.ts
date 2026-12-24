import { flagValue } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import type { HookRecord } from "@sma1lboy/rove-daemon/daemon/activity/hook-spool.ts"
import { activityHookAdapters } from "./hook-adapter.ts"
import { isEngineActivityKind } from "./hook-events.ts"

export const HOOK_ENV_NAMES = [
  "ROVE_TASK_ID",
  "ROVE_TAB_ID",
  "ROVE_HEADLESS",
  "CLAUDE_CODE_SESSION_ATTENDED",
  "CODEX_THREAD_ID",
  "CLAUDECODE",
] as const

export function hookEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(HOOK_ENV_NAMES.flatMap((name) => (env[name] ? [[name, env[name]]] : [])))
}

function jsonObject(text: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(text)
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export function hookReport({ args, cwd: hookCwd, env, stdin }: HookRecord): Record<string, unknown> | undefined {
  const [verb, ...rest] = args
  if (!verb || !isEngineActivityKind(verb) || env.ROVE_HEADLESS?.trim() === "1") return
  const payload = { ...jsonObject(stdin), ...jsonObject(flagValue(rest, "--payload") ?? "") }
  const flagTaskId = flagValue(rest, "--task-id")
  const engine = flagValue(rest, "--engine")
  const adapters = activityHookAdapters().filter((a) => !engine || a.vendor === engine)
  if (!flagTaskId && adapters.some((a) => a.isUnattendedSession?.(env, payload) === true)) return
  const first = <T>(read: (adapter: (typeof adapters)[number]) => T | undefined): T | undefined => {
    for (const adapter of adapters) {
      const value = read(adapter)
      if (value) return value
    }
  }
  const cwd = (typeof payload.cwd === "string" && payload.cwd) || first((a) => a.cwdFromPayload?.(payload)) || hookCwd
  const detail = first((a) => a.activityDetailFromPayload(verb, payload))
  const session = first((a) => a.sessionFromPayload(payload))
  const taskId = flagTaskId ?? env.ROVE_TASK_ID
  return {
    ...(taskId ? { taskId } : { cwd }),
    kind: verb,
    ...(engine ? { engine } : {}),
    ...(env.ROVE_TAB_ID ? { tabId: env.ROVE_TAB_ID } : {}),
    ...(detail ? { detail } : {}),
    ...(session ? { sessionId: session.sessionId } : {}),
    ...(session?.transcriptPath ? { transcriptPath: session.transcriptPath } : {}),
  }
}

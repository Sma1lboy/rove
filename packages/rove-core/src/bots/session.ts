import type { DaemonRpc } from "../client/daemon-session.ts"
import {
  CLAUDE_SDK_ENGINE,
  CLAUDE_SDK_SUBCOMMAND,
  isSdkEngine,
  sdkEngineOver,
} from "../engine/claude-code-local/sdk-live.ts"
import { engineProtocolKey, getEngineProtocol } from "../engine/engine-presets.ts"
import { engineCommandKey, engineDisplayName, engineNameKey } from "../engine/interactive-command.ts"
import { roveCliInvocation } from "../lib/invocation.ts"
import { getCustomEngineIds, getPersistedString } from "../state/repos.ts"
import { loadStateFile, patchStateFile } from "../state/store.ts"
import { getGlobalDefaultVendor } from "../state/vendor-prefs.ts"
import { BOT_CONNECTOR, type BotRecord, botHome, installBotSkill, updateBot } from "./store.ts"

const quoted = (word: string): string => (/\s/.test(word) ? JSON.stringify(word) : word)

export function ensureSdkEngine(): void {
  const runner = [...roveCliInvocation({ sameInstall: true }), CLAUDE_SDK_SUBCOMMAND, "--dangerously-skip-permissions"]
  const bases = getCustomEngineIds().filter((id) => !isSdkEngine(id) && getEngineProtocol(id) === "claude")
  const patch: Record<string, unknown> = {
    customEngineIds: [...new Set([...getCustomEngineIds(), CLAUDE_SDK_ENGINE, ...bases.map(sdkEngineOver)])],
    [engineCommandKey(CLAUDE_SDK_ENGINE)]: runner.map(quoted).join(" "),
    [engineProtocolKey(CLAUDE_SDK_ENGINE)]: "claude",
    [engineNameKey(CLAUDE_SDK_ENGINE)]: "Claude (headless)",
  }
  for (const base of bases) {
    const id = sdkEngineOver(base)
    const command = getPersistedString(engineCommandKey(base))?.trim() || base
    patch[engineCommandKey(id)] = [...runner, "--via", command].map(quoted).join(" ")
    patch[engineProtocolKey(id)] = "claude"
    patch[engineNameKey(id)] = `${engineDisplayName(base)} (headless)`
  }
  const state = loadStateFile() as Record<string, unknown>
  if (Object.entries(patch).some(([key, value]) => JSON.stringify(state[key]) !== JSON.stringify(value)))
    patchStateFile(patch)
}

export function sdkEngineForNewBot(): string {
  const usual = getGlobalDefaultVendor()
  return usual && !isSdkEngine(usual) && getCustomEngineIds().includes(usual) && getEngineProtocol(usual) === "claude"
    ? sdkEngineOver(usual)
    : CLAUDE_SDK_ENGINE
}

export async function ensureBotSession(client: Pick<DaemonRpc, "request">, bot: BotRecord): Promise<string> {
  if (isSdkEngine(bot.engine)) ensureSdkEngine()
  installBotSkill(bot.id)
  if (bot.taskId) {
    const { tasks } = await client.request<{ tasks: { id: string; deletion?: { phase?: string } }[] }>("task.list")
    if (tasks.some((t) => t.id === bot.taskId && t.deletion?.phase !== "queued" && t.deletion?.phase !== "running"))
      return bot.taskId
  }
  const { taskId } = await client.request<{ taskId: string }>("task.openDir", {
    dir: botHome(bot.id),
    title: bot.name,
    ...(bot.engine ? { vendor: bot.engine } : {}),
  })
  await client.request("task.pin", { taskId, pinned: true })
  await client.request("task.connector", { taskId, connector: BOT_CONNECTOR })
  updateBot(bot.id, { taskId })
  return taskId
}

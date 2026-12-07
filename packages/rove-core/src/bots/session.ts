import type { DaemonRpc } from "../client/daemon-session.ts"
import { CLAUDE_SDK_ENGINE, CLAUDE_SDK_SUBCOMMAND } from "../engine/claude-code-local/sdk-live.ts"
import { engineProtocolKey } from "../engine/engine-presets.ts"
import { engineCommandKey, engineNameKey } from "../engine/interactive-command.ts"
import { roveCliInvocation } from "../lib/invocation.ts"
import { getCustomEngineIds } from "../state/repos.ts"
import { loadStateFile, patchStateFile } from "../state/store.ts"
import { BOT_CONNECTOR, type BotRecord, botHome, installBotSkill, updateBot } from "./store.ts"

const quoted = (word: string): string => (/\s/.test(word) ? JSON.stringify(word) : word)

function ensureSdkEngine(): void {
  const patch: Record<string, unknown> = {
    customEngineIds: [
      ...new Set([...getCustomEngineIds().filter((id) => !id.startsWith(`${CLAUDE_SDK_ENGINE}-`)), CLAUDE_SDK_ENGINE]),
    ],
    [engineCommandKey(CLAUDE_SDK_ENGINE)]: [
      ...roveCliInvocation({ sameInstall: true }),
      CLAUDE_SDK_SUBCOMMAND,
      "--dangerously-skip-permissions",
    ]
      .map(quoted)
      .join(" "),
    [engineProtocolKey(CLAUDE_SDK_ENGINE)]: "claude",
    [engineNameKey(CLAUDE_SDK_ENGINE)]: "Claude (headless)",
  }
  const state = loadStateFile() as Record<string, unknown>
  if (Object.entries(patch).some(([key, value]) => JSON.stringify(state[key]) !== JSON.stringify(value)))
    patchStateFile(patch)
}

export async function ensureBotSession(client: Pick<DaemonRpc, "request">, bot: BotRecord): Promise<string> {
  if (bot.engine === CLAUDE_SDK_ENGINE) ensureSdkEngine()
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

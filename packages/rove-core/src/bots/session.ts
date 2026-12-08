import type { DaemonRpc } from "../client/daemon-session.ts"
import { engineProtocolKey } from "../engine/engine-presets.ts"
import { engineSpec } from "../engine/engine-spec.ts"
import { HEADLESS_SUBCOMMAND } from "../engine/headless/live.ts"
import { engineCommandKey, engineNameKey } from "../engine/interactive-command.ts"
import { roveCliInvocation } from "../lib/invocation.ts"
import { ROVE_PRODUCT_NAME } from "../product.ts"
import { getCustomEngineIds } from "../state/repos.ts"
import { patchStateFile } from "../state/store.ts"
import {
  BOT_CHECKIN_SCHEDULE,
  BOT_CONNECTOR,
  BOT_ROUTINE_TAG,
  type BotRecord,
  botCheckinPrompt,
  botHome,
  deleteBot,
  installBotSkill,
  refreshBotRules,
  updateBot,
} from "./store.ts"

export const DEFAULT_BOT_ENGINE = "claude"
const LEGACY_ENGINE = "claude-sdk"
const isLegacy = (id: string): boolean => id === LEGACY_ENGINE || id.startsWith(`${LEGACY_ENGINE}-`)

const quoted = (word: string): string => (/\s/.test(word) ? JSON.stringify(word) : word)

export const botEngine = (bot: Pick<BotRecord, "engine">): string =>
  !bot.engine || isLegacy(bot.engine) ? DEFAULT_BOT_ENGINE : bot.engine

export function botCommand(engine: string): string {
  const bypass = engineSpec(engine).permissionBypass?.present[0]
  return [...roveCliInvocation({ sameInstall: true }), HEADLESS_SUBCOMMAND, engine, ...(bypass ? [bypass] : [])]
    .map(quoted)
    .join(" ")
}

function dropLegacyEngines(): void {
  const ids = getCustomEngineIds()
  const legacy = ids.filter(isLegacy)
  if (legacy.length === 0) return
  patchStateFile({
    customEngineIds: ids.filter((id) => !isLegacy(id)),
    ...Object.fromEntries(
      legacy.flatMap((id) =>
        [engineCommandKey(id), engineProtocolKey(id), engineNameKey(id)].map((k) => [k, undefined]),
      ),
    ),
  })
}

interface TaskRow {
  readonly id: string
  readonly vendor?: string
  readonly command?: string
  readonly model?: string
  readonly deletion?: { readonly phase?: string }
}

export function botCheckinScript(taskId: string): { command: string; timeoutSeconds: number } {
  const send = [...roveCliInvocation({ sameInstall: true }), "api", "send", "--task-id", taskId].map(quoted).join(" ")
  return {
    command: `${send} --if-runnable --plain --prompt '${botCheckinPrompt()}' || [ $? -eq 3 ]`,
    timeoutSeconds: 120,
  }
}

async function ensureBotWake(client: Pick<DaemonRpc, "request">, bot: BotRecord, taskId: string): Promise<void> {
  const script = botCheckinScript(taskId)
  if (bot.wake) {
    await client.request("automation.update", { id: bot.wake, script, tag: BOT_ROUTINE_TAG }).catch(() => null)
    return
  }
  const made = await client
    .request<{ automation: { id: string } }>("automation.create", {
      name: `${bot.name} check-in`,
      schedule: BOT_CHECKIN_SCHEDULE,
      script,
      tag: BOT_ROUTINE_TAG,
    })
    .catch(() => null)
  if (made?.automation?.id) updateBot(bot.id, { wake: made.automation.id })
}

export function refreshBotFiles(bot: BotRecord): void {
  installBotSkill(bot.id, undefined, ROVE_PRODUCT_NAME)
  refreshBotRules(bot, ROVE_PRODUCT_NAME)
}

export async function ensureBotSession(client: Pick<DaemonRpc, "request">, bot: BotRecord): Promise<string> {
  const engine = botEngine(bot)
  if (bot.engine !== engine) updateBot(bot.id, { engine })
  dropLegacyEngines()
  refreshBotFiles(bot)
  const command = botCommand(engine)
  if (bot.taskId) {
    const { tasks } = await client.request<{ tasks: TaskRow[] }>("task.list")
    const task = tasks.find((t) => t.id === bot.taskId)
    if (task && task.deletion?.phase !== "queued" && task.deletion?.phase !== "running") {
      const vendorChanged = task.vendor !== engine
      if (task.command !== command || vendorChanged)
        await client.request("task.setCommand", { taskId: task.id, command, vendor: engine })
      const wantModel = bot.model ?? ""
      if ((vendorChanged ? "" : (task.model ?? "")) !== wantModel)
        await client.request("task.setVendor", { taskId: task.id, vendor: engine, model: wantModel })
      await ensureBotWake(client, bot, task.id)
      return task.id
    }
  }
  const { taskId } = await client.request<{ taskId: string }>("task.openDir", {
    dir: botHome(bot.id),
    title: bot.name,
    vendor: engine,
  })
  await client.request("task.setCommand", { taskId, command, vendor: engine })
  if (bot.model) await client.request("task.setVendor", { taskId, vendor: engine, model: bot.model })
  await client.request("task.pin", { taskId, pinned: true })
  await client.request("task.connector", { taskId, connector: BOT_CONNECTOR })
  updateBot(bot.id, { taskId })
  await ensureBotWake(client, bot, taskId)
  return taskId
}

export async function removeBot(
  bot: BotRecord,
  drop: { routine: (id: string) => Promise<unknown>; session: (taskId: string) => Promise<unknown> },
): Promise<void> {
  if (bot.wake) await drop.routine(bot.wake).catch(() => null)
  if (bot.taskId) await drop.session(bot.taskId)
  deleteBot(bot.id)
}

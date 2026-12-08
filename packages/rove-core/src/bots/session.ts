import { spawn } from "node:child_process"
import type { DaemonRpc } from "../client/daemon-session.ts"
import { engineProtocolKey } from "../engine/engine-presets.ts"
import { engineSpec } from "../engine/engine-spec.ts"
import { HEADLESS_SUBCOMMAND, headlessLivePath, readHeadlessLive } from "../engine/headless/live.ts"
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
  botRenameNote,
  deleteBot,
  installBotSkill,
  listBots,
  readBotFile,
  refreshBotRules,
  soulIntro,
  updateBot,
  writeBotFile,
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
  readonly title?: string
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

export async function refreshBots(client: Pick<DaemonRpc, "request">): Promise<void> {
  for (const bot of listBots()) {
    refreshBotFiles(bot)
    if (bot.taskId && bot.wake) await ensureBotWake(client, bot, bot.taskId)
  }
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
      if (task.title !== bot.name) await client.request("task.rename", { taskId: task.id, title: bot.name })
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
): Promise<string> {
  if (bot.wake) await drop.routine(bot.wake).catch(() => null)
  if (bot.taskId) await drop.session(bot.taskId)
  return deleteBot(bot.id)
}

type Rpc = Pick<DaemonRpc, "request">

function tellBot(taskId: string, text: string): void {
  const [cmd = "", ...argv] = roveCliInvocation({ sameInstall: true })
  spawn(cmd, [...argv, "api", "send", "--task-id", taskId, "--if-runnable", "--plain", "--prompt", text], {
    stdio: "ignore",
    detached: true,
  })
    .on("error", () => {})
    .unref()
}

export async function botSessionRenamed(client: Rpc, taskId: string, title: string, tell = tellBot): Promise<void> {
  const bot = listBots().find((row) => row.taskId === taskId)
  const name = title.trim()
  if (!bot || !name || name === bot.name) return
  refreshBotRules(updateBot(bot.id, { name }), ROVE_PRODUCT_NAME)
  const soul = readBotFile(bot.id, "SOUL.md")
  if (soul.includes(soulIntro(bot.name)))
    writeBotFile(
      bot.id,
      "SOUL.md",
      soul.replace(soulIntro(bot.name), () => soulIntro(name)),
    )
  if (bot.wake) await client.request("automation.update", { id: bot.wake, name: `${name} check-in` }).catch(() => null)
  if (readHeadlessLive(headlessLivePath(taskId, "tab-1"))) tell(taskId, botRenameNote(name))
}

export async function botSessionArchived(client: Rpc, taskId: string, archived: boolean): Promise<void> {
  const wake = listBots().find((row) => row.taskId === taskId)?.wake
  if (wake) await client.request("automation.update", { id: wake, enabled: !archived }).catch(() => null)
}

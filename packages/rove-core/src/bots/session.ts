import { spawn } from "node:child_process"
import { existsSync, readdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { BOT_CHAT_CONNECTOR } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import { logDaemonError } from "@sma1lboy/rove-daemon/daemon/infra/crash-log.ts"
import { type DaemonRpc, taskRows } from "../client/daemon-session.ts"
import { commandSetsPins, engineProtocolKey, sessionProtocol } from "../engine/core/engine-presets.ts"
import { engineSpec, nearestEffort } from "../engine/core/engine-spec.ts"
import { MAGPIE_ENGINE } from "../engine/core/magpie.ts"
import {
  HEADLESS_SUBCOMMAND,
  type HeadlessControl,
  headlessControlPath,
  headlessLivePath,
  readHeadlessLive,
  sendHeadlessControl,
} from "../engine/headless/live.ts"
import { GROUP_TAB_PREFIX } from "../engine/session/group-tab.ts"
import { engineCommandKey, engineNameKey } from "../engine/session/interactive-command.ts"
import { roveCliInvocation } from "../lib/node/process/invocation.ts"
import { quoteShellArg } from "../lib/pure/shell-command.ts"
import { ROVE_PRODUCT_NAME } from "../product.ts"
import { getCustomEngineIds } from "../state/repos/repos.ts"
import { patchStateFile } from "../state/store.ts"
import { readBotFile, writeBotFile } from "./bot-files.ts"
import { botChats, editChats, setBotPins } from "./home/chats.ts"
import { settleReminder } from "./home/unfinished.ts"
import { soulIntro } from "./soul.ts"
import {
  BOT_CHECKIN_SCHEDULE,
  BOT_CONNECTOR,
  BOT_ROUTINE_TAG,
  type BotRecord,
  botCheckinPrompt,
  botHome,
  botRenameNote,
  deleteBot,
  getBot,
  installBotSkill,
  listBots,
  refreshBotRules,
  updateBot,
} from "./store.ts"

export const DEFAULT_BOT_ENGINE = "claude"
const LEGACY_ENGINE = "claude-sdk"
const isLegacy = (id: string): boolean => id === LEGACY_ENGINE || id.startsWith(`${LEGACY_ENGINE}-`)

const SAFE_SHELL_WORD = /^[A-Za-z0-9_./:=@%+-]+$/
const quoted = (word: string): string => (SAFE_SHELL_WORD.test(word) ? word : quoteShellArg(word))

export const botEngine = (bot: Pick<BotRecord, "engine">): string =>
  !bot.engine || isLegacy(bot.engine) ? DEFAULT_BOT_ENGINE : bot.engine

export function botEngineFlags(engine: string): string[] {
  const bypass = engineSpec(sessionProtocol(engine)).permissionBypass?.present[0]
  return bypass ? [bypass] : []
}

export function botCommand(engine: string): string {
  return [...roveCliInvocation({ sameInstall: true }), HEADLESS_SUBCOMMAND, engine, ...botEngineFlags(engine)]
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
  readonly modelEffort?: string
  readonly deletion?: { readonly phase?: string }
  readonly connector?: string
}

export function botCheckinScript(taskId: string): { command: string; timeoutSeconds: number } {
  const send = [...roveCliInvocation({ sameInstall: true }), "api", "send", "--task-id", taskId].map(quoted).join(" ")
  return {
    command: `${send} --if-runnable --plain --prompt ${quoted(botCheckinPrompt())}`,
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
      ...(bot.wakeOff ? { enabled: false } : {}),
    })
    .catch(() => null)
  if (made?.automation?.id) updateBot(bot.id, { wake: made.automation.id })
}

export async function botCheckins(client: Pick<DaemonRpc, "request">, id: string): Promise<boolean | null> {
  const wake = getBot(id)?.wake
  if (!wake) return null
  const { automations } = await client
    .request<{ automations: { id: string; enabled: boolean }[] }>("automation.list", { tag: BOT_ROUTINE_TAG })
    .catch(() => ({ automations: [] }))
  return automations.find((row) => row.id === wake)?.enabled ?? null
}

export function refreshBotFiles(bot: BotRecord): void {
  installBotSkill(bot.id, undefined, ROVE_PRODUCT_NAME)
  refreshBotRules(bot, ROVE_PRODUCT_NAME)
}

export async function refreshBots(client: Pick<DaemonRpc, "request">): Promise<void> {
  const bots = listBots()
  if (bots.length === 0) return
  const seated = bots.map((bot) => ({ bot, chats: botChats(bot) }))
  const tasks: TaskRow[] = await taskRows(client, ["id", "vendor", "command", "deletion", "connector"])
  for (const { bot, chats } of seated) {
    refreshBotFiles(bot)
    const engine = botEngine(bot)
    const task = tasks.find((row) => row.id === bot.taskId && !row.deletion)
    if (task?.vendor === sessionProtocol(engine) && task.command !== botCommand(engine))
      await ensureBotSession(client, bot).catch((err) => logDaemonError(`bot-command ${bot.id}`, err))
    else if (bot.taskId && bot.wake) await ensureBotWake(client, bot, bot.taskId)
    const gone = chats.map((chat) => chat.taskId).filter((id) => !tasks.some((row) => row.id === id))
    if (gone.length > 0) editChats(bot.id, (rows) => rows.filter((chat) => !gone.includes(chat.taskId)))
    for (const chat of chats) {
      const row = tasks.find((task) => task.id === chat.taskId && !task.deletion)
      if (row && row.connector !== BOT_CHAT_CONNECTOR)
        await client.request("task.connector", { taskId: chat.taskId, connector: BOT_CHAT_CONNECTOR })
      const own = botEngine(chat)
      if (row?.vendor === sessionProtocol(own) && row.command !== botCommand(own))
        await ensureBotSession(client, chat).catch((err) => logDaemonError(`bot-command ${chat.taskId}`, err))
    }
  }
  await settleReminders(client)
}

export async function settleReminders(client: Pick<DaemonRpc, "request">): Promise<void> {
  for (const bot of listBots())
    await settleReminder(client, bot).catch((err) => logDaemonError(`bot-reminder ${bot.id}`, err))
}

export function botEffortLevels(engine: string): readonly string[] {
  const spec = engineSpec(sessionProtocol(engine))
  return spec.headless?.effort ? (spec.effortLevels ?? []) : []
}

export async function ensureBotSession(client: Pick<DaemonRpc, "request">, bot: BotRecord): Promise<string> {
  const engine = botEngine(bot)
  if (bot.engine !== engine) setBotPins(bot, { engine })
  dropLegacyEngines()
  refreshBotFiles(bot)
  const command = botCommand(engine)
  const vendor = sessionProtocol(engine)
  const effort = (botEffortLevels(engine).length > 0 && nearestEffort(vendor, bot.effort)) || ""
  if (bot.taskId) {
    const fields = ["id", "title", "vendor", "command", "model", "modelEffort", "deletion"] as const
    const tasks: TaskRow[] = await taskRows(client, fields)
    const task = tasks.find((t) => t.id === bot.taskId)
    if (task && task.deletion?.phase !== "queued" && task.deletion?.phase !== "running") {
      if (!bot.chat && task.title !== bot.name)
        await client.request("task.rename", { taskId: task.id, title: bot.name })
      const vendorChanged = task.vendor !== vendor
      if (task.command !== command || vendorChanged)
        await client.request("task.setCommand", { taskId: task.id, command, vendor })
      const cleared = vendorChanged || (task.command !== command && commandSetsPins(command))
      const wantModel = bot.model ?? ""
      const effortChanged = (cleared ? "" : (task.modelEffort ?? "")) !== effort
      if (effortChanged || (cleared ? "" : (task.model ?? "")) !== wantModel)
        await client.request("task.setVendor", {
          taskId: task.id,
          vendor,
          model: wantModel,
          ...(effortChanged ? { effort } : {}),
        })
      if (!bot.chat) await ensureBotWake(client, bot, task.id)
      return task.id
    }
  }
  if (bot.chat) throw new Error(`this conversation of ${bot.name} is gone`)
  const { taskId } = await client.request<{ taskId: string }>("task.openDir", {
    dir: botHome(bot.id),
    title: bot.name,
    vendor,
  })
  await client.request("task.setCommand", { taskId, command, vendor })
  if (bot.model || effort)
    await client.request("task.setVendor", {
      taskId,
      vendor,
      ...(bot.model ? { model: bot.model } : {}),
      ...(effort ? { effort } : {}),
    })
  await client.request("task.pin", { taskId, pinned: true })
  await client.request("task.connector", { taskId, connector: BOT_CONNECTOR })
  updateBot(bot.id, { taskId })
  await ensureBotWake(client, bot, taskId)
  return taskId
}

function controlBot(taskId: string, tab: string, control: HeadlessControl, groupsOnly = false): boolean {
  const live = readHeadlessLive(headlessLivePath(taskId, tab)) !== null
  if (live && !groupsOnly) sendHeadlessControl(headlessControlPath(taskId, tab), control)
  const dir = dirname(headlessLivePath(taskId, tab))
  for (const file of existsSync(dir) ? readdirSync(dir) : []) {
    const group = file.match(new RegExp(`^${taskId}\\.(${GROUP_TAB_PREFIX}[0-9a-f-]{36})\\.json$`))?.[1]
    if (group && readHeadlessLive(headlessLivePath(taskId, group)))
      sendHeadlessControl(headlessControlPath(taskId, group), control)
  }
  return live
}

export async function setBotModel(
  client: Pick<DaemonRpc, "request">,
  bot: BotRecord,
  model: string,
  tab = "tab-1",
): Promise<{ taskId: string; live: boolean }> {
  const taskId = await ensureBotSession(client, setBotPins(bot, { model }))
  return { taskId, live: controlBot(taskId, tab, { op: "model", model }, botEngine(bot) === MAGPIE_ENGINE) }
}

export async function setBotEffort(
  client: Pick<DaemonRpc, "request">,
  bot: BotRecord,
  effort: string | null,
  tab = "tab-1",
): Promise<{ taskId: string; live: boolean }> {
  const engine = botEngine(bot)
  const levels = botEffortLevels(engine)
  if (effort && !levels.includes(effort))
    throw new Error(
      levels.length > 0
        ? `${engine} takes ${levels.join(", ")}, not ${effort}`
        : `${engine} bots have no effort setting`,
    )
  const taskId = await ensureBotSession(client, setBotPins(bot, { effort }))
  if (!effort || engineSpec(sessionProtocol(engine)).headless?.effort !== "live") return { taskId, live: false }
  return { taskId, live: controlBot(taskId, tab, { op: "effort", effort }) }
}

interface RoutineRow {
  readonly id: string
  readonly target?: { readonly taskId: string }
}

export async function removeBot(
  bot: BotRecord,
  drop: {
    routine: (id: string) => Promise<unknown>
    routines: () => Promise<readonly RoutineRow[]>
    session: (taskId: string) => Promise<unknown>
  },
): Promise<string> {
  const seats = [...botChats(bot).map((chat) => chat.taskId), ...(bot.taskId ? [bot.taskId] : [])]
  const delivering = seats.length ? (await drop.routines()).filter((r) => seats.includes(r.target?.taskId ?? "")) : []
  for (const id of [...(bot.wake ? [bot.wake] : []), ...delivering.map((r) => r.id)])
    await drop.routine(id).catch(() => null)
  for (const taskId of seats) await drop.session(taskId)
  const trash = deleteBot(bot.id)
  if (delivering.length > 0) writeFileSync(join(trash, "routines.json"), `${JSON.stringify(delivering, null, 2)}\n`)
  return trash
}

type Rpc = Pick<DaemonRpc, "request">

function rove(args: readonly string[]): void {
  const [cmd = "", ...argv] = roveCliInvocation({ sameInstall: true })
  spawn(cmd, [...argv, "api", ...args], { stdio: "ignore", detached: true })
    .on("error", () => {})
    .unref()
}

function tellBot(taskId: string, text: string): void {
  rove(["send", "--task-id", taskId, "--if-runnable", "--plain", "--prompt", text])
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

export async function botSessionArchived(
  client: Rpc,
  taskId: string,
  archived: boolean,
  revive = (id: string) => rove(["tab-revive", "--task-id", id, "--tab", "tab-1"]),
): Promise<void> {
  const bot = listBots().find((row) => row.taskId === taskId)
  if (!bot) return
  if (!archived) revive(taskId)
  if (!bot.wake) return
  if (archived) {
    const { automations } = await client
      .request<{ automations: { id: string; enabled: boolean }[] }>("automation.list", { tag: BOT_ROUTINE_TAG })
      .catch(() => ({ automations: [] }))
    if (!automations.find((a) => a.id === bot.wake)?.enabled) return
    const off = await client.request("automation.update", { id: bot.wake, enabled: false }).catch(() => null)
    if (off) updateBot(bot.id, { wakeHidden: true })
    return
  }
  if (!bot.wakeHidden) return
  await client.request("automation.update", { id: bot.wake, enabled: true }).catch(() => null)
  updateBot(bot.id, { wakeHidden: false })
}

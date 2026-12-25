import type { Automation } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import { readBotFile, writeBotFile } from "@sma1lboy/rove-core/bots/bot-files.ts"
import { botEndpoint, setBotEndpoint } from "@sma1lboy/rove-core/bots/endpoint.ts"
import { alignBot } from "@sma1lboy/rove-core/bots/home/running-engine.ts"
import { type BotLook, newLook } from "@sma1lboy/rove-core/bots/look.ts"
import {
  DEFAULT_BOT_ENGINE,
  botCheckins,
  botEffortLevels,
  botEngine,
  ensureBotSession,
  removeBot,
  setBotModel,
} from "@sma1lboy/rove-core/bots/session.ts"
import {
  BOT_CONNECTORS,
  BOT_FILES,
  BOT_ROUTINE_TAG,
  type BotConnector,
  type BotRecord,
  ROVE_BOT,
  botConnectorNote,
  botFileNote,
  createBot,
  getBot,
  isCompactWindow,
  listBots,
  readBotAvatar,
  refreshBotRules,
  roveBotPrompt,
  updateBot,
} from "@sma1lboy/rove-core/bots/store.ts"
import { findClaudeBinary } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/binary.ts"
import { sessionProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { MAGPIE_ENGINE, type MagpieStatus, magpieStatus } from "@sma1lboy/rove-core/engine/core/magpie-bot.ts"
import {
  engineEntry,
  headlessEngineIds,
  protocolEntry,
  supportsStructuredHistory,
} from "@sma1lboy/rove-core/engine/core/registry.ts"
import { slashCommands } from "@sma1lboy/rove-core/engine/core/slash-commands.ts"
import { headlessModePath, keepMode } from "@sma1lboy/rove-core/engine/headless/kept-mode.ts"
import {
  ASK_REPLIED,
  HEADLESS_MODES,
  headlessControlPath,
  headlessLivePath,
  readHeadlessLive,
  sendHeadlessControl,
} from "@sma1lboy/rove-core/engine/headless/live.ts"
import { type TranscriptOrigin, taskSessionId } from "@sma1lboy/rove-core/engine/history/task-transcript.ts"
import { isRemoteWorkspace } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { readTabsSnapshot } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { canonicalEngineTab } from "@sma1lboy/rove-daemon/daemon/stores/engine-tabs.ts"
import { invalidateBotsCache } from "../../feeds/bot-cache.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { flag, oneOf, optText, tabId, taskId, taskOrigin, text } from "../args.ts"
import { optEffort, optModel } from "../tasks/tasks-shared.ts"
import type { Args, BridgeApi, OpTable } from "../types.ts"
import { checkBotEffort, magpieModel, restartKeepingConversation } from "./bot-engine-restart.ts"
import { moveBotEngine, switchPlan } from "./bot-engine-switch.ts"

const FILE_MAX = 256 * 1024
export const chatDeps = {
  claude: (): Promise<string> => findClaudeBinary(),
  magpie: (): Promise<MagpieStatus> => magpieStatus(),
  historyModel: async (
    engine: string,
    worktree: string,
    pinnedSessionId?: string,
    origin?: TranscriptOrigin,
    tabId?: string,
  ): Promise<string | null> => {
    const protocol = sessionProtocol(engine as VendorId)
    if (!supportsStructuredHistory(protocol)) return null
    const reader = protocolEntry(engine as VendorId).history
    if (!reader.readSessionModel) return null
    const sid = pinnedSessionId ?? (await taskSessionId(reader, worktree, origin, tabId))
    if (!sid) return null
    return reader.readSessionModel(sid, worktree).catch(() => null)
  },
}

export function lookOf(args: Args): BotLook {
  try {
    return newLook(args.look)
  } catch (err) {
    throw new BridgeError("BAD_ARGS", `look: ${err instanceof Error ? err.message : String(err)}`)
  }
}

function botOf(args: Args): string {
  const id = taskId(args)
  const bot = listBots().find((row) => row.taskId === id)
  if (!bot) throw new BridgeError("NOT_FOUND", `task ${id} is not a bot's session`)
  return bot.id
}

const dropBot = (bot: BotRecord, api: BridgeApi): Promise<string> =>
  removeBot(bot, {
    routine: (id) => api.rpc("automation.delete", { id }),
    routines: async () => (await api.rpc<{ automations: { id: string }[] }>("automation.list", {})).automations,
    session: async (taskId) => {
      const { tasks } = await api.rpc<{ tasks: { id: string }[] }>("task.list", { fields: ["id"] })
      if (tasks.some((task) => task.id === taskId)) await api.rpc("task.delete", { taskId })
    },
  })

async function makeBot(args: Args, api: BridgeApi, asks: boolean) {
  const old = args.template === ROVE_BOT ? getBot(ROVE_BOT) : null
  if (asks && old)
    throw new BridgeError(
      "BAD_ARGS",
      "This bot already exists and keeps its own permission mode. Change it in its chat.",
    )
  const engine = old
    ? botEngine(old)
    : args.engine === undefined
      ? DEFAULT_BOT_ENGINE
      : oneOf(args, "engine", headlessEngineIds())
  if (asks && !engineEntry(engine).headless?.modes.includes("default"))
    throw new BridgeError("BAD_ARGS", `${engine} has no mode that asks before it acts`)
  if (engine === "claude") {
    await chatDeps.claude().catch(() => {
      throw new BridgeError("NOT_FOUND", "Claude Code is not installed on this machine. Install it, then add the bot.")
    })
  }
  if (!old) checkBotEffort(engine, optEffort(args))
  if (args.checkins !== undefined && typeof args.checkins !== "boolean")
    throw new BridgeError("BAD_ARGS", "checkins must be true or false")
  const base = { engine, cli: ROVE_PRODUCT_NAME, ...(args.checkins === false ? { checkins: false } : {}), asks }
  let bot =
    old ??
    (args.template === ROVE_BOT
      ? createBot({ ...base, name: "Rove", id: ROVE_BOT, prompt: roveBotPrompt(ROVE_PRODUCT_NAME) })
      : createBot({
          ...base,
          name: text(args, "name", 80),
          prompt: optText(args, "prompt", 8000) ?? "",
          ...(args.look === undefined ? {} : { look: lookOf(args) }),
        }))
  const model = old ? undefined : optModel(args)
  const effort = old ? undefined : optEffort(args)
  if (model || effort) bot = updateBot(bot.id, { model, effort })
  invalidateBotsCache()
  if (asks && getBot(bot.id)?.startMode !== "default")
    throw new BridgeError("ASK_FIRST_NOT_KEPT", "Could not set this bot to ask before it acts. Nothing ran.")
  const id = await ensureBotSession({ request: api.rpc.bind(api) }, bot)
  if (asks) {
    try {
      keepMode(headlessModePath(id, "tab-1"), "default")
    } catch {}
  }
  if (old) {
    const { tasks } = await api.rpc<{ tasks: { id: string; archived?: boolean }[] }>("task.list", {
      fields: ["id", "archived"],
    })
    if (tasks.find((task) => task.id === id)?.archived) await api.verb("unarchive", [flag("task-id", id)])
  }
  const hello = optText(args, "hello", 400)
  if (hello && !old) void api.verb("send", [flag("task-id", id), "--plain", flag("prompt", hello)]).catch(() => {})
  return {
    taskId: id,
    checkins: await botCheckins({ request: api.rpc.bind(api) }, bot.id),
    ...(asks ? { mode: "default" as const } : {}),
  }
}

export const chatOps: OpTable = {
  "commands.list": {
    kind: "read",
    destructive: false,
    wraps:
      "slashCommands(protocol, worktree): the engine's built-in slash commands plus the commands and skills on disk for the task's directory",
    async run(args, { api }) {
      const id = taskId(args)
      const local = api.machineOf?.(id) === undefined ? api.localTask?.(id) : undefined
      const cwd =
        local?.worktreePath ??
        (
          await api
            .verb<{ task: { worktreePath?: string | null } }>("get-task", [flag("task-id", id)])
            .catch(() => null)
        )?.task.worktreePath
      const here = cwd && !api.machineOf?.(id) && !isRemoteWorkspace(cwd) ? { cwd } : {}
      return { commands: slashCommands(optText(args, "protocol", 32), here) }
    },
  },

  "live.control": {
    kind: "write",
    destructive: false,
    wraps:
      "sendHeadlessControl: answer the open question of a headless Claude session, close it because a message the owner typed in this chat is on its way (`yield`: that message was written before the question, so it is not its answer and the question stays open in the Inbox), or switch its permission mode (the session's runner reads the line)",
    async run(args) {
      const task = taskId(args)
      const tab = tabId(args)
      if (!readHeadlessLive(headlessLivePath(task, tab)))
        throw new BridgeError("NOT_FOUND", "no headless session on this tab")
      const control =
        args.op === "model"
          ? ({ op: "model", model: text(args, "model", 200) } as const)
          : args.op === "yield"
            ? ({ op: "answer", id: text(args, "id", 200), key: ASK_REPLIED } as const)
            : oneOf(args, "op", ["answer", "mode"]) === "mode"
              ? ({ op: "mode", mode: oneOf(args, "mode", HEADLESS_MODES) } as const)
              : ({ op: "answer", id: text(args, "id", 200), key: text(args, "key", 40) } as const)
      sendHeadlessControl(headlessControlPath(task, tab), control)
      return {}
    },
  },

  "session.model": {
    kind: "read",
    destructive: false,
    wraps:
      "readHeadlessLive + task.get + engine history readSessionModel: resolve the session's running engine and model (live > configured > session history > engine default)",
    async run(args, { api }) {
      const id = taskId(args)
      const tab = typeof args.tabId === "string" ? tabId(args) : "tab-1"
      const live = readHeadlessLive(headlessLivePath(id, tab))
      const task =
        (api.machineOf?.(id) === undefined ? api.localTask?.(id) : undefined) ??
        (await api.rpc<{ task: SerializedTask }>("task.get", { taskId: id }).catch(() => null))?.task ??
        null
      const tabs = readTabsSnapshot(id)?.tabs ?? []
      const tabRow = tabs.find((t) => t.id === tab) ?? canonicalEngineTab(tabs)
      const bot = listBots().find((row) => row.taskId === id)
      const engine =
        live?.engine ||
        (bot && botEngine(bot) === MAGPIE_ENGINE ? MAGPIE_ENGINE : undefined) ||
        (tabRow?.kind === "engine" ? tabRow.vendor : undefined) ||
        task?.vendor ||
        null
      const models = live?.models ?? null
      const window = bot?.compactWindow
      const effort = bot ? bot.effort : task?.modelEffort
      const pins = { ...(window ? { compactWindow: window } : {}), ...(effort ? { effort } : {}) }
      if (live?.model) return { engine, model: live.model, source: "live", models, ...pins }
      if (task?.model) return { engine, model: task.model, source: "configured", models, ...pins }
      const worktree = task?.worktreePath
      if (engine && worktree && !api.machineOf?.(id) && !isRemoteWorkspace(worktree)) {
        const pinned = tabRow?.kind === "engine" ? (tabRow.sessionId ?? undefined) : undefined
        const observed = await chatDeps
          .historyModel(engine, worktree, pinned, task ? taskOrigin(api, task) : undefined, tabRow?.id ?? tab)
          .catch(() => null)
        if (observed) return { engine, model: observed, source: "history", models, ...pins }
      }
      return { engine, model: null, source: "default", models, ...pins }
    },
  },

  "bots.engines": {
    kind: "read",
    destructive: false,
    wraps:
      "headlessEngineIds: the engines whose adapter can run a bot without its terminal screen; `magpie` says whether the Magpie mod is on (`reason: off` when not), the local Magpie gateway answers and lists its chat models",
    async run() {
      const status = await chatDeps.magpie()
      const icon = engineEntry(MAGPIE_ENGINE).icon
      const magpie = status.ready
        ? { ready: true, models: status.models, icon }
        : { ready: false, reason: status.reason, icon }
      const engines = headlessEngineIds()
      const effortLevels = Object.fromEntries([...engines, MAGPIE_ENGINE].map((id) => [id, botEffortLevels(id)]))
      return { engines, defaultEngine: DEFAULT_BOT_ENGINE, magpie, effortLevels }
    },
  },

  "bots.setEngine": {
    kind: "write",
    destructive: false,
    wraps:
      "moveBotEngine: move the bot whose session is the task to another headless engine in the same chat. Refused while it works, runs a check-in or waits on a question (BUSY), unless it was stopped with tab.interrupt or its process is gone; a stopped engine that hangs is killed. Returning to an engine it used in this chat resumes that engine's own session; otherwise a new session starts. Either way nothing is sent: the next message the bot gets, from anyone, carries a handoff of what was said since. Waits for as long as the new engine's process lives; once it has exited, the old engine, model and session are restored (SWITCH_FAILED), or RESTORE_FAILED says to retry",
    async run(args, { api }) {
      const task = taskId(args)
      const tab = tabId(args)
      const engine = oneOf(args, "engine", [...headlessEngineIds(), MAGPIE_ENGINE])
      const model = engine === MAGPIE_ENGINE ? await magpieModel(args, await chatDeps.magpie()) : null
      const bot = await alignBot({ request: api.rpc.bind(api) }, getBot(botOf(args)))
      if (!bot || (botEngine(bot) === engine && engine !== MAGPIE_ENGINE)) return {}
      if (botEngine(bot) === engine) {
        await setBotModel({ request: api.rpc.bind(api) }, bot, model as string, tab)
        await restartKeepingConversation(api, task, tab)
        return {}
      }
      if (engine === "claude")
        await chatDeps.claude().catch(() => {
          throw new BridgeError("NOT_FOUND", "Claude Code is not installed on this machine.")
        })
      return moveBotEngine(api, task, tab, bot, { engine, model, plan: switchPlan(bot, engine, model) })
    },
  },

  "bots.setModel": {
    kind: "write",
    destructive: false,
    wraps:
      "setBotModel: persist the bot's model for future launches and apply it live when the headless session is running",
    async run(args, { api }) {
      const tab = typeof args.tabId === "string" ? tabId(args) : "tab-1"
      const model = text(args, "model", 200)
      const bot = getBot(botOf(args))
      if (!bot) return {}
      if (botEngine(bot) === MAGPIE_ENGINE) {
        await magpieModel(args, await chatDeps.magpie())
        await setBotModel({ request: api.rpc.bind(api) }, bot, model, tab)
        return { model, live: await restartKeepingConversation(api, taskId(args), tab) }
      }
      const { live } = await setBotModel({ request: api.rpc.bind(api) }, bot, model, tab)
      return { model, live }
    },
  },

  "bots.setCompactWindow": {
    kind: "write",
    destructive: false,
    wraps:
      "updateBot + headless compactWindow control: persist the bot's Claude auto-compact window (tokens, or null for Claude's default) and apply it live when the headless session is running",
    async run(args) {
      const task = taskId(args)
      const tab = typeof args.tabId === "string" ? tabId(args) : "tab-1"
      const window = args.window ?? null
      if (window !== null && !isCompactWindow(window))
        throw new BridgeError("BAD_ARGS", "window must be null or a whole number of tokens, at least 100000")
      const bot = getBot(botOf(args))
      if (!bot) return {}
      updateBot(bot.id, { compactWindow: window })
      const live = readHeadlessLive(headlessLivePath(task, tab)) !== null
      if (live) sendHeadlessControl(headlessControlPath(task, tab), { op: "compactWindow", window })
      return { window, live }
    },
  },

  "bots.create": {
    kind: "write",
    destructive: false,
    wraps:
      "createBot + ensureBotSession: make a bot from a name and what it does (or the Rove template), open its pinned session and send it a first message. An existing Rove bot is reused as it is and brought back if it was hidden. `checkins: false` makes a new bot's check-in switched off; the reply's `checkins` is what is really set (null when it could not be read)",
    run: (args, { api }) => makeBot(args, api, false),
  },

  "bots.createAsking": {
    kind: "write",
    destructive: false,
    wraps:
      "bots.create for a new bot that asks before it acts: the permission mode `default` is kept for its session before its first message is sent, the choice is written on the bot's record before its session exists, so every start of its engine, the first included, is switched to permission mode `default` before the first turn and refuses to run when it cannot be (`mode` in the reply). Refused for an engine with no such mode and for the existing Rove bot; a creation that stops halfway leaves a bot that still asks first",
    run: (args, { api }) => makeBot(args, api, true),
  },

  "bots.delete": {
    kind: "write",
    destructive: true,
    wraps:
      "removeBot: delete the bot whose pinned session is the task. Its check-in, every routine that delivers into its session and its session go, and its home with SOUL.md, MEMORY.md and everything it saved is moved to bots/.trash/<id>-<time> (returned as `trash`, with the deleted routines in routines.json); sessions it started stay",
    async run(args, { api }) {
      const bot = getBot(botOf(args))
      if (!bot) return {}
      const trash = await dropBot(bot, api)
      invalidateBotsCache()
      return { trash }
    },
  },

  "bots.endpoint": {
    kind: "read",
    destructive: false,
    wraps: "botEndpoint: the address and model headless bots send to, and whether a key is saved",
    async run() {
      return botEndpoint()
    },
  },

  "bots.endpointSet": {
    kind: "write",
    destructive: false,
    wraps: "setBotEndpoint: state.json bots.baseUrl and bots.model, and the key in the secrets file",
    async run(args) {
      const field = (name: string) =>
        typeof args[name] === "string" ? (args[name] as string).slice(0, 2000) : undefined
      try {
        return setBotEndpoint({ baseUrl: field("baseUrl"), model: field("model"), token: field("token") })
      } catch (err) {
        throw new BridgeError("BAD_ARGS", err instanceof Error ? err.message : String(err))
      }
    },
  },

  "bots.files": {
    kind: "read",
    destructive: false,
    wraps: "readBotFile: SOUL.md and MEMORY.md of the bot whose pinned session is the task",
    async run(args) {
      const bot = botOf(args)
      return { files: Object.fromEntries(BOT_FILES.map((file) => [file, readBotFile(bot, file)])) }
    },
  },

  "bots.routines": {
    kind: "read",
    destructive: false,
    wraps:
      "automation.list: the routines that wake the bot whose pinned session is the task, its check-in first (hidden from routine.list), then every routine that delivers into its session, with their last run status",
    async run(args, { api }) {
      const bot = getBot(botOf(args))
      const id = taskId(args)
      type Reply = { automations: Automation[]; lastRunStatus?: Record<string, string> }
      const [own, rest] = await Promise.all([
        api.rpc<Reply>("automation.list", { tag: BOT_ROUTINE_TAG }),
        api.rpc<Reply>("automation.list", {}),
      ])
      return {
        automations: [
          ...own.automations.filter((row) => row.id === bot?.wake),
          ...rest.automations.filter((row) => row.sessionTaskId === id || row.target?.taskId === id),
        ],
        lastRunStatus: { ...rest.lastRunStatus, ...own.lastRunStatus },
      }
    },
  },

  "bots.avatar": {
    kind: "read",
    destructive: false,
    wraps:
      "readBotAvatar + the bot record's look: the bot's own pictures from avatar/ in its home, as data: URLs by action, and the look its plush face is drawn from",
    async run(args) {
      const id = botOf(args)
      const bot = getBot(id)
      return {
        id,
        images: readBotAvatar(id),
        ...(bot?.look ? { look: bot.look } : {}),
        ...(bot?.off ? { off: bot.off } : {}),
      }
    },
  },

  "bots.connectorSet": {
    kind: "write",
    destructive: false,
    wraps:
      "updateBot + refreshBotRules + rove api send: whether the bot whose session is the task may use GitHub (WeChat and Lark go by connectors.chatUpdate's botTaskId); its AGENTS.md says which are off, and a running bot is told at once in a message the owner does not see",
    async run(args, { api }) {
      const id = oneOf(args, "id", Object.keys(BOT_CONNECTORS) as BotConnector[])
      const on = args.on === true
      const old = getBot(botOf(args))
      if (!old) return {}
      const off = [...(old.off ?? []).filter((one) => one !== id), ...(on ? [] : [id])]
      const bot = updateBot(old.id, { off })
      refreshBotRules(bot, ROVE_PRODUCT_NAME)
      const task = taskId(args)
      const tab = typeof args.tabId === "string" ? tabId(args) : "tab-1"
      if (readHeadlessLive(headlessLivePath(task, tab)))
        await api
          .verb("send", [flag("task-id", task), flag("tab", tab), "--plain", flag("prompt", botConnectorNote(id, on))])
          .catch(() => {})
      return { off: bot.off ?? [] }
    },
  },

  "bots.lookSet": {
    kind: "write",
    destructive: false,
    wraps:
      "updateBot: the plush look (a ready-made character, or a shape, colour and face) of the bot whose pinned session is the task; a null look brings back the face drawn from its id",
    async run(args) {
      updateBot(botOf(args), { look: args.look === null ? null : lookOf(args) })
      return {}
    },
  },

  "bots.fileSave": {
    kind: "write",
    destructive: false,
    wraps:
      "writeBotFile + rove api send: replace SOUL.md or MEMORY.md of the bot whose pinned session is the task; a running bot is told at once, in a message the owner does not see, to read it again",
    async run(args, { api }) {
      const body = args.text
      if (typeof body !== "string" || body.length > FILE_MAX)
        throw new BridgeError("BAD_ARGS", `text must be a string of at most ${FILE_MAX} characters`)
      const file = oneOf(args, "file", BOT_FILES)
      const bot = botOf(args)
      if (args.expected !== undefined && typeof args.expected !== "string")
        throw new BridgeError("BAD_ARGS", "expected must be the text you started from")
      const saved = writeBotFile(bot, file, body, undefined, args.expected)
      if (saved.conflict !== undefined) return { conflict: saved.conflict }
      const task = taskId(args)
      if (readHeadlessLive(headlessLivePath(task, "tab-1")))
        await api
          .verb("send", [flag("task-id", task), flag("tab", "tab-1"), "--plain", flag("prompt", botFileNote(file))])
          .catch(() => {})
      return {}
    },
  },
}

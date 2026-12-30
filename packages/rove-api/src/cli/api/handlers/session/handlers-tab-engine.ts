import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { engineResumeArgv, sessionProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { engineSpec } from "@sma1lboy/rove-core/engine/core/engine-spec.ts"
import { protocolEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { engineInputTyped } from "@sma1lboy/rove-core/engine/screen/screen-input.ts"
import { type CommandOwner, commandsRunning } from "@sma1lboy/rove-core/engine/session/background-running.ts"
import { withDeliveryLock } from "@sma1lboy/rove-core/engine/session/delivery-lock.ts"
import { awaitEngineInput, hostedScreenRows } from "@sma1lboy/rove-core/engine/session/hosted-screen-readiness.ts"
import type { HostedSessionRpc } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { fieldsBack, taskEngineArgv } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { EngineTab } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { runsBot } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { COMMANDS, DRAFT, switchText } from "@sma1lboy/rove-daemon/daemon/stores/prompt-queue-switch.ts"
import { type RewindTab, rewindTab } from "../../rewind/rewind-point.ts"
import { askingAgain, isBusy, patchTab, tabState, whileClosed } from "../../rewind/rewind-session.ts"
import { ptyScopeOf } from "../../tabs/pty-scope.ts"
import { ensureHostFor } from "../../tabs/session-failed.ts"
import { tabEngineBase } from "../../tabs/tab-respawn.ts"
import { withDiscoveredSession } from "../../tabs/tab-revive.ts"
import { F } from "../../verbs/flags.ts"
import { ApiError, type VerbContext, type VerbSpec, helpStep } from "../../verbs/types.ts"
import { daemonOf, promptTargetOf } from "../handler-helpers.ts"
import { assertEngineAcceptsEffort, assertEngineAcceptsModel, taskEngine, vendorToRecord } from "./handlers-engines.ts"
import { interruptOne } from "./handlers-interrupt.ts"

const LOCK_WAIT_MS = 60_000
const WHEN = ["after-turn", "idle", "now"] as const
const TAB_PINS = ["vendor", "engineCommand", "model", "modelEffort", "sessionId", "spawned"] as const

interface Pins {
  readonly model?: string
  readonly modelEffort?: string
}

interface Change {
  readonly task: SerializedTask
  readonly row: EngineTab
  readonly vendor: VendorId
  save(): Promise<unknown>
  undo(): Promise<unknown>
}

const why = (err: unknown): string => (err instanceof Error ? err.message : String(err))

const refused = (tab: RewindTab, code: string, message: string, hint?: string) =>
  new ApiError(message, code, { taskId: tab.task.id, tabId: tab.tabId, ...(hint ? { hint } : {}) })

function change(daemon: DaemonRpc, tab: RewindTab, picked: { model?: string; effort?: string }): Change {
  const { task, tabId, row } = tab
  const own = row.vendor !== undefined || row.engineCommand !== undefined
  const engine = taskEngine(own ? { command: row.engineCommand, vendor: row.vendor ?? task.vendor } : task)
  const recover = ["api", "engine-list"]
  if (picked.model) assertEngineAcceptsModel(engine, picked.model, recover)
  if (picked.effort) assertEngineAcceptsEffort(engine, picked.effort, recover)
  const pins: Pins = {
    ...(picked.model === undefined ? {} : { model: picked.model || (engineSpec(engine).defaultModel ?? "") }),
    ...(picked.effort === undefined ? {} : { modelEffort: picked.effort }),
  }
  const vendor = (row.vendor ?? vendorToRecord(task, engine)) as VendorId
  if (own || tabId !== "tab-1") {
    const engineCommand = own ? row.engineCommand : task.command
    const set = { vendor, ...(engineCommand ? { engineCommand } : {}), ...pins }
    return {
      task,
      vendor,
      row: { ...row, ...set },
      save: () => patchTab(daemon, tab, set, []),
      undo: () => {
        const back = fieldsBack(row, TAB_PINS)
        return patchTab(daemon, tab, back.set, back.unset)
      },
    }
  }
  const setTask = ({ model, modelEffort }: Pins, to: string | undefined) =>
    daemon.request("task.setVendor", { taskId: task.id, vendor: to, model, effort: modelEffort })
  return {
    task: { ...task, vendor, ...pins },
    vendor,
    row,
    save: () => setTask(pins, vendor),
    undo: async () => {
      await setTask({ model: task.model ?? "", modelEffort: task.modelEffort ?? "" }, task.vendor ?? vendor)
      const back = fieldsBack(row, TAB_PINS)
      await patchTab(daemon, tab, back.set, back.unset)
    },
  }
}

async function onScreen<T>(tab: RewindTab, look: (rpc: HostedSessionRpc) => Promise<T>): Promise<T> {
  const host = await ensureHostFor(tab.task.id, "no PTY host to look at the session in")
  try {
    return await look(host.rpc)
  } finally {
    host.close()
  }
}

async function refuseDraft(tab: RewindTab, vendor: VendorId): Promise<void> {
  const rows = await onScreen(tab, (rpc) => hostedScreenRows(rpc, tab.key))
  if (!rows || !engineInputTyped(sessionProtocol(vendor), rows)) return
  throw refused(
    tab,
    "ENGINE_DRAFT",
    "the engine's own message box holds text that was not sent, and switching would lose it, so nothing was switched",
    "send or clear that text in the terminal, then ask again",
  )
}

async function conversationOf(daemon: DaemonRpc, tab: RewindTab, next: Change): Promise<EngineTab | null> {
  const known = tab.row.sessionId ?? tab.history?.sessionId
  const row = known ? { ...next.row, sessionId: known } : next.row
  const target = promptTargetOf(next.task, { worktreePath: tab.worktree })
  const held = await withDiscoveredSession(daemon, target, row, tab.worktree)
  const { sessionId } = held
  const reader = protocolEntry(next.vendor).history
  if (sessionId) {
    if (engineResumeArgv(tabEngineBase(target, held), next.vendor, sessionId)) return { ...held, spawned: true }
  } else if ((await reader.listSessionIdsForWorktree(tab.worktree)).length === 0) return null
  throw refused(
    tab,
    "CANNOT_RESUME",
    "Rove cannot reopen this conversation in the engine, so nothing was changed",
    "continue it in a new session with the model and effort you want",
  )
}

async function restart(ctx: VerbContext, daemon: DaemonRpc, tab: RewindTab, next: Change): Promise<void> {
  const held = await conversationOf(daemon, tab, next)
  const { history, sessionIdentity } = protocolEntry(next.vendor)
  const mayBeEmpty =
    sessionIdentity?.pinFlag !== undefined &&
    !!held?.sessionId &&
    (await history.transcriptPath(held.sessionId, tab.worktree)) === null
  const revive = (task: SerializedTask) =>
    ctx.runtime.reviveTab(daemon, promptTargetOf(task, { worktreePath: tab.worktree }), tab.tabId, tab.worktree, {
      replaceExited: true,
      awaitEngine: true,
      awaitInput: true,
      confirmResume: true,
      reopening: true,
    })
  const reopen = async () => {
    if (!held) return void (await revive(next.task))
    try {
      const { resumed } = await revive(next.task)
      if (!resumed) throw new Error("the engine did not reopen the same conversation")
    } catch (err) {
      if (!mayBeEmpty) throw err
      await patchTab(daemon, tab, {}, ["spawned"])
      await revive(next.task)
    }
  }
  try {
    await next.save()
    if (held) await patchTab(daemon, tab, { sessionId: held.sessionId, spawned: true }, [])
    await whileClosed(daemon, tab, async () => {
      try {
        await reopen()
      } catch (err) {
        const back = await next
          .undo()
          .then(() => (held ? patchTab(daemon, tab, { sessionId: held.sessionId, spawned: true }, []) : undefined))
          .then(() => revive(tab.task))
          .then(() => "it runs as before")
          .catch((again: unknown) => `it could not be started again: ${why(again)}`)
        throw refused(tab, "RESTART_FAILED", `${why(err)}. The model and effort were put back, and ${back}`)
      }
    })
  } catch (err) {
    await next.undo().catch(() => {})
    throw err
  }
}

async function tabEngine(ctx: VerbContext): Promise<unknown> {
  const taskId = ctx.args.require("task-id")
  const tabId = ctx.args.require("tab")
  const [model, effort] = [ctx.args.raw("model")?.trim(), ctx.args.raw("effort")?.trim()]
  const when = ctx.args.enumOf<(typeof WHEN)[number]>("when") ?? "after-turn"
  if (model === undefined && effort === undefined)
    throw new ApiError("pass --model, --effort or both", "MISSING_FLAG", helpStep("tab-engine"))
  const picked = { ...(model === undefined ? {} : { model }), ...(effort === undefined ? {} : { effort }) }
  const daemon = askingAgain(daemonOf(ctx))
  const place = { taskId, tabId }
  const go = async () => {
    const tab = await rewindTab(daemon, taskId, tabId)
    if (runsBot(tab.task.connector))
      throw refused(tab, "UNSUPPORTED", "a bot's model and effort are set on the bot", "use `rove bot set`")
    const next = change(daemon, tab, picked)
    const { tabs } = await ctx.runtime.taskTabs(taskId, taskEngineArgv(tab.task), await ptyScopeOf(daemon, tab.task))
    const seen = tabs.find((row) => row.id === tabId)
    if (seen?.alive === false || seen?.engineAlive === false) {
      await next.save()
      return { ...place, applied: "next-start", restarted: false }
    }
    const busy = isBusy(await tabState(daemon, tab))
    const line = async (held?: string) => {
      const added = await daemon.request<{ queued: boolean; item?: { id: string } }>("queue.add", {
        ...place,
        text: switchText(picked),
        restart: picked,
        ...(held ? { held } : {}),
      })
      return added.queued ? { ...place, applied: "after-turn", restarted: false, queueId: added.item?.id } : null
    }
    const waiting = when === "after-turn" ? await line() : null
    if (waiting) return waiting
    if (busy && when !== "now") throw refused(tab, "TASK_BUSY", "a turn is running; nothing was switched")
    if (when !== "now") {
      const engine = { id: tabId, vendor: tab.row.vendor, sessionId: tab.history?.sessionId }
      const running = (await commandsRunning(tab.task as CommandOwner, [engine]).catch(() => "unknown")) === true
      const held = running && when === "after-turn" ? await line(COMMANDS) : null
      if (held) return held
      if (running)
        throw refused(
          tab,
          "COMMANDS_RUNNING",
          "commands this session started are still running, and switching would end them; nothing was changed",
          "wait for them, or pass --when now to end them",
        )
    }
    try {
      if (busy) {
        await patchTab(daemon, tab, { reopening: Date.now() }, [])
        await interruptOne(ctx, taskId, tabId)
        await onScreen(tab, (rpc) => awaitEngineInput(rpc, tab.key, next.vendor, { boxOnly: true }))
      }
      await refuseDraft(tab, next.vendor)
      await restart(ctx, daemon, tab, next)
    } catch (err) {
      if (busy) await patchTab(daemon, tab, {}, ["reopening"]).catch(() => {})
      const drafted = when === "after-turn" && err instanceof ApiError && err.code === "ENGINE_DRAFT"
      const held = drafted ? await line(DRAFT) : null
      if (held) return held
      throw err
    }
    return { ...place, applied: "now", restarted: true }
  }
  return withDeliveryLock(`${taskId}::${tabId}::replace`, go, { timeoutMs: LOCK_WAIT_MS })
}

export const TAB_ENGINE_VERB: VerbSpec = {
  name: "tab-engine",
  brief: "Change the model or reasoning effort of a running session, keeping its conversation.",
  group: "drive",
  summary:
    "Change the model, the reasoning effort or both of one tab's engine. The engine is restarted and reopens the same conversation; an engine that is not running gets them at its next start (`applied: \"next-start\"`). Only this tab changes: the engine's own saved default is left alone. With --when after-turn (the default) a running turn ends first: the restart is held at the head of the tab's queue (`applied: \"after-turn\"`, `queueId`; `queue-cancel` takes it back, and it survives a daemon restart), and prompts held behind it go in once the engine is back. --when idle refuses while a turn runs (TASK_BUSY); --when now interrupts the turn. Text typed into the engine's own message box and not sent is never dropped, and commands the session left running in the background are not cut off: with after-turn the restart is held until that clears, on an idle tab too (while only commands hold it, queued prompts still go in, on the old model); --when idle refuses (ENGINE_DRAFT, COMMANDS_RUNNING); --when now refuses for typed text and ends the commands. Returns { taskId, tabId, applied, restarted, queueId? }.",
  flags: [
    F.taskId(true),
    {
      name: "tab",
      type: "string",
      required: true,
      placeholder: "TAB",
      description: "Exact Terminal Tab id from get-task .tabs[].id (for example tab-1).",
    },
    {
      name: "model",
      type: "string",
      placeholder: "MODEL",
      emptyOk: true,
      description: 'The model to run on; "" goes back to the engine\'s default. Omitted = unchanged.',
    },
    {
      name: "effort",
      type: "string",
      placeholder: "LEVEL",
      emptyOk: true,
      description:
        "The reasoning effort, one of the engine's `effortLevels` (`engine-list`); \"\" goes back to the engine's default. Omitted = unchanged.",
    },
    {
      name: "when",
      type: "enum",
      values: WHEN,
      default: "after-turn",
      placeholder: "WHEN",
      description: "What to do while a turn is running: wait for it to end, refuse, or interrupt it.",
    },
  ],
  handler: tabEngine,
}

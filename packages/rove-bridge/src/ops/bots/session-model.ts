import { botOfTask } from "@sma1lboy/rove-core/bots/home/chats.ts"
import { botEngine } from "@sma1lboy/rove-core/bots/session.ts"
import { engineSpec } from "@sma1lboy/rove-core/engine/core/engine-spec.ts"
import { MAGPIE_ENGINE } from "@sma1lboy/rove-core/engine/core/magpie-bot.ts"
import { headlessLivePath, readHeadlessLive } from "@sma1lboy/rove-core/engine/headless/live.ts"
import type { TranscriptOrigin } from "@sma1lboy/rove-core/engine/history/task-transcript.ts"
import { isRemoteWorkspace } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { readTabsSnapshot } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { pinnedTabSpec } from "@sma1lboy/rove-core/tabs/terminal-tab-argv.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { canonicalEngineTab } from "@sma1lboy/rove-daemon/daemon/stores/engine-tabs.ts"
import type { EngineRestart } from "@sma1lboy/rove-daemon/daemon/stores/prompt-queue-switch.ts"
import type { QueueRow } from "@sma1lboy/rove-daemon/daemon/stores/prompt-queue.ts"
import { tabId, taskId, taskOrigin } from "../args.ts"
import type { BridgeApi, OpTable } from "../types.ts"

interface ModelDeps {
  historyModel(
    engine: string,
    worktree: string,
    sessionId?: string,
    origin?: TranscriptOrigin,
    tabId?: string,
  ): Promise<string | null>
}

async function nextPick(api: BridgeApi, id: string, tab: string) {
  const queue = await api.rpc<{ items?: readonly QueueRow[] }>("queue.list", { taskId: id }).catch(() => null)
  const held = (queue?.items ?? []).filter((item) => item.tabId === tab && item.restart && !item.unsure)
  if (held.length === 0) return {}
  const next: EngineRestart = Object.assign({}, ...held.map((item) => item.restart))
  return { next, ...(held.every((item) => item.waits === "commands") ? { nextLetsPass: true } : {}) }
}

export const sessionModelOps = (deps: ModelDeps): OpTable => ({
  "session.model": {
    kind: "read",
    destructive: false,
    wraps:
      "readHeadlessLive + task.get + engine history readSessionModel: resolve the session's running engine and model (live > configured > session history > engine default). `pinned` and `effort` are what this tab was told to run on; absent = the engine's default. `next` is a change picked but not in use yet (queue.list); with `nextLetsPass` it waits for running commands and messages do not wait behind it",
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
      const bot = botOfTask(id)
      const engine =
        live?.engine ||
        (bot && botEngine(bot) === MAGPIE_ENGINE ? MAGPIE_ENGINE : undefined) ||
        (tabRow?.kind === "engine" ? tabRow.vendor : undefined) ||
        task?.vendor ||
        null
      const models = live?.models ?? null
      const window = bot?.compactWindow
      const own = (tabRow?.kind === "engine" && task && pinnedTabSpec(tabRow, task)) || {
        model: task?.model,
        effort: task?.modelEffort,
      }
      const effort = bot ? bot.effort : own.effort
      const unset = engine ? engineSpec(engine as VendorId).defaultModel : undefined
      const pinned = own.model && own.model !== unset ? own.model : undefined
      const picked = bot ? {} : await nextPick(api, id, tab)
      const pins = {
        ...picked,
        ...(window ? { compactWindow: window } : {}),
        ...(effort ? { effort } : {}),
        ...(pinned ? { pinned } : {}),
      }
      if (live?.model) return { engine, model: live.model, source: "live", models, ...pins }
      if (pinned) return { engine, model: pinned, source: "configured", models, ...pins }
      const worktree = task?.worktreePath
      if (engine && worktree && !api.machineOf?.(id) && !isRemoteWorkspace(worktree)) {
        const sessionId = tabRow?.kind === "engine" ? (tabRow.sessionId ?? undefined) : undefined
        const observed = await deps
          .historyModel(engine, worktree, sessionId, task ? taskOrigin(api, task) : undefined, tabRow?.id ?? tab)
          .catch(() => null)
        if (observed) return { engine, model: observed, source: "history", models, ...pins }
      }
      return { engine, model: null, source: "default", models, ...pins }
    },
  },
})

import { spawnSync } from "node:child_process"
import { constants, accessSync } from "node:fs"
import { delimiter, join } from "node:path"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import {
  TMUX_SHIM_VERSION,
  isShimTmuxValue,
  parseTmuxPaneId,
  tmuxPaneId,
  tmuxShimDir,
  tmuxShimExports,
  tmuxWindowId,
} from "@sma1lboy/rove-core/engine/core/tmux-shim-env.ts"
import { openHostedSessionHost, writeHosted } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { taskCwd } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { leaves } from "@sma1lboy/rove-core/tabs/split-core.ts"
import { splitLeafPtyKey } from "@sma1lboy/rove-core/tabs/split-core.ts"
import { readDaemonTabs } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"
import { shellIdentityInput } from "@sma1lboy/rove-core/tabs/terminal-tab-spawn.ts"
import { tabPtyKeyFor } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { connectIfRunning } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { defaultApiRuntime } from "../api/runtime/runtime.ts"
import { ApiError } from "../api/verbs/types.ts"
import { COSMETIC_COMMANDS, type TmuxCommand, encodeKeys, expandFormat, lastValue, parseTmuxArgv } from "./parse.ts"

export interface ShimIo {
  readonly env: NodeJS.ProcessEnv
  readonly out: (text: string) => void
  readonly err: (text: string) => void
}

interface Pane {
  readonly tabId: string
  readonly leafId: string
}

class ShimError extends Error {}

const DEFAULT_SPLIT_FORMAT = "#{session_name}:#{window_index}.#{pane_index}"

export function findRealTmux(env: NodeJS.ProcessEnv, shimDir = tmuxShimDir()): string | null {
  for (const dir of (env.PATH ?? "").split(delimiter)) {
    if (!dir || dir === shimDir) continue
    const candidate = join(dir, "tmux")
    try {
      accessSync(candidate, constants.X_OK)
      return candidate
    } catch {}
  }
  return null
}

function passThrough(argv: readonly string[], io: ShimIo, env: NodeJS.ProcessEnv): number {
  const real = findRealTmux(env)
  if (!real) {
    io.err("tmux: command not found (the Rove tmux shim only handles calls from a Rove session)\n")
    return 127
  }
  return spawnSync(real, argv, { stdio: "inherit", env }).status ?? 1
}

export async function runTmuxShim(argv: readonly string[], io: ShimIo): Promise<number> {
  const taskId = io.env.ROVE_TASK_ID
  if (!taskId || !isShimTmuxValue(io.env.TMUX)) return passThrough(argv, io, io.env)
  const parsed = parseTmuxArgv(argv)
  if (parsed.kind === "version") {
    io.out(`${TMUX_SHIM_VERSION}\n`)
    return 0
  }
  if (parsed.kind === "other") {
    if (parsed.name && COSMETIC_COMMANDS.has(parsed.name)) return 0
    if (findRealTmux(io.env)) {
      const { TMUX: _t, TMUX_PANE: _p, ...env } = io.env
      return passThrough(argv, io, env)
    }
    io.err(`rove tmux shim: '${parsed.name ?? ""}' is not supported inside a Rove session\n`)
    return 1
  }
  const daemon = await connectIfRunning()
  if (!daemon) {
    io.err("rove tmux shim: the rove daemon is not running\n")
    return 1
  }
  try {
    const home = parseTmuxPaneId(io.env.TMUX_PANE ?? "") ?? { tabId: io.env.ROVE_TAB_ID ?? "tab-1", leafId: "leaf-1" }
    return await new Shim(daemon, taskId, home, io).run(parsed.command)
  } catch (error) {
    io.err(
      `rove tmux shim: ${error instanceof ShimError || error instanceof ApiError ? error.message : errorMessage(error)}\n`,
    )
    return 1
  } finally {
    daemon.close()
  }
}

class Shim {
  constructor(
    private readonly daemon: DaemonRpc,
    private readonly taskId: string,
    private readonly home: Pane,
    private readonly io: ShimIo,
  ) {}

  run(command: TmuxCommand): Promise<number> {
    switch (command.name) {
      case "split-window":
        return this.split(command)
      case "new-window":
        return this.newWindow(command)
      case "send-keys":
        return this.sendKeys(command)
      case "display-message":
        return this.display(command)
      case "list-panes":
        return this.listPanes(command)
      case "kill-pane":
        return this.killPane(command)
      default:
        return Promise.resolve(0)
    }
  }

  private target(command: TmuxCommand): Pane {
    const t = lastValue(command, "t")
    if (!t) return this.home
    const pane = parseTmuxPaneId(t)
    if (pane) return pane
    const window = /^@(\d+)$/.exec(t)?.[1]
    return window ? { tabId: `tab-${window}`, leafId: "leaf-1" } : this.home
  }

  private async tabs(): Promise<readonly TerminalTab[]> {
    return (await readDaemonTabs(this.daemon, this.taskId))?.tabs.filter((t) => t.kind !== "content") ?? []
  }

  private async findTab(pane: Pane): Promise<TerminalTab> {
    const tab = (await this.tabs()).find((t) => t.id === pane.tabId)
    const leafIds = tab?.splitTree ? leaves(tab.splitTree.root).map((l) => l.id) : ["leaf-1"]
    if (!tab || !leafIds.includes(pane.leafId)) {
      throw new ShimError(`can't find pane: ${tmuxPaneId(pane.tabId, pane.leafId) ?? pane.tabId}`)
    }
    return tab
  }

  private async task(): Promise<SerializedTask> {
    return (await this.daemon.request<{ task: SerializedTask }>("task.get", { taskId: this.taskId })).task
  }

  private async write(tab: TerminalTab, leafId: string, data: string): Promise<void> {
    if (!data) return
    const host = await openHostedSessionHost()
    if (!host) throw new ShimError("no PTY host is running")
    try {
      if ((await writeHosted(host.rpc, splitLeafPtyKey(tabPtyKeyFor(this.taskId, tab), leafId), data)) === false)
        throw new ShimError(`can't find pane: ${tmuxPaneId(tab.id, leafId) ?? tab.id}`)
    } finally {
      host.close()
    }
  }

  private async adopt(tab: TerminalTab, leafId: string, command: TmuxCommand): Promise<string> {
    const env = (command.values.e ?? []).map((pair) => {
      const at = pair.indexOf("=")
      return [pair.slice(0, at), pair.slice(at + 1)] as const
    })
    const exports = tmuxShimExports(this.taskId, tab.id, leafId)
    const identity = shellIdentityInput(
      this.taskId,
      tab.id,
      env.filter(([name]) => name),
    )
    await this.write(tab, leafId, identity.replace(/ && clear\r$/, `${exports} && clear\r`))
    const cmd = command.args.join(" ").trim()
    if (cmd) await this.write(tab, leafId, `${cmd}\r`)
    const vars = await this.vars({ tabId: tab.id, leafId })
    if (command.bools.has("P")) this.io.out(`${expandFormat(lastValue(command, "F") ?? DEFAULT_SPLIT_FORMAT, vars)}\n`)
    return vars.pane_id ?? ""
  }

  private async split(command: TmuxCommand): Promise<number> {
    const from = this.target(command)
    const tab = await this.findTab(from)
    const cwd = lastValue(command, "c") ?? taskCwd(await this.task())
    if (!cwd) throw new ShimError(`task ${this.taskId} has no worktree yet`)
    const out = await defaultApiRuntime.splitTab(this.daemon, this.taskId, tab.id, cwd, {
      kind: "open",
      orientation: command.bools.has("h") ? "row" : "column",
      from: from.leafId,
    })
    if (!out.changed) throw new ShimError("no space for new pane")
    await this.daemon.request("terminalTab.add", { taskId: this.taskId, tab: out.tab })
    await this.adopt(out.tab, out.leaf, command)
    return 0
  }

  private async newWindow(command: TmuxCommand): Promise<number> {
    const task = await this.task()
    const cwd = lastValue(command, "c") ?? taskCwd(task)
    if (!cwd) throw new ShimError(`task ${this.taskId} has no worktree yet`)
    const opened = await defaultApiRuntime.openTab(
      this.daemon,
      {
        id: task.id,
        worktreePath: cwd,
        kind: task.kind,
        vendor: task.vendor as VendorId | undefined,
        command: task.command,
        repo: task.repo,
      },
      "shell",
    )
    await this.daemon.request("terminalTab.add", { taskId: this.taskId, tab: opened.tab })
    await this.adopt(opened.tab, "leaf-1", command)
    return 0
  }

  private async sendKeys(command: TmuxCommand): Promise<number> {
    const pane = this.target(command)
    const tab = await this.findTab(pane)
    await this.write(tab, pane.leafId, encodeKeys(command.args, command.bools.has("l")))
    return 0
  }

  private async vars(pane: Pane, tabs?: readonly TerminalTab[]): Promise<Record<string, string>> {
    const tab = (tabs ?? (await this.tabs())).find((t) => t.id === pane.tabId)
    const ids = tab?.splitTree ? leaves(tab.splitTree.root).map((l) => l.id) : ["leaf-1"]
    const active = tab?.splitTree?.activeLeafId ?? "leaf-1"
    const window = tmuxWindowId(pane.tabId)
    return {
      pane_id: tmuxPaneId(pane.tabId, pane.leafId) ?? "",
      pane_index: String(Math.max(0, ids.indexOf(pane.leafId))),
      pane_active: pane.leafId === active ? "1" : "0",
      window_id: window,
      window_index: window.slice(1),
      window_name: tab?.title ?? tab?.autoTitle ?? "",
      session_name: this.taskId,
      session_id: "$0",
    }
  }

  private async display(command: TmuxCommand): Promise<number> {
    if (!command.bools.has("p")) return 0
    const format = command.args.join(" ") || lastValue(command, "F") || ""
    this.io.out(`${expandFormat(format, await this.vars(this.target(command)))}\n`)
    return 0
  }

  private async listPanes(command: TmuxCommand): Promise<number> {
    const all = command.bools.has("a") || command.bools.has("s")
    const windowTab = this.target(command).tabId
    const format = lastValue(command, "F") ?? "#{pane_index}: #{pane_id}"
    const tabs = await this.tabs()
    for (const tab of tabs) {
      if (!all && tab.id !== windowTab) continue
      const ids = tab.splitTree ? leaves(tab.splitTree.root).map((l) => l.id) : ["leaf-1"]
      for (const leafId of ids) {
        const vars = await this.vars({ tabId: tab.id, leafId }, tabs)
        if (vars.pane_id) this.io.out(`${expandFormat(format, vars)}\n`)
      }
    }
    return 0
  }

  private async killPane(command: TmuxCommand): Promise<number> {
    const pane = this.target(command)
    const tab = await this.findTab(pane)
    if (pane.leafId === "leaf-1" && (tab.kind === "engine" || pane.tabId === this.home.tabId)) {
      throw new ShimError(`refusing to kill ${tmuxPaneId(pane.tabId, pane.leafId)}: it is the Rove session's own pane`)
    }
    const panes = tab.splitTree ? leaves(tab.splitTree.root).length : 1
    if (panes > 1) {
      const task = await this.task()
      const out = await defaultApiRuntime.splitTab(this.daemon, this.taskId, tab.id, taskCwd(task) ?? "", {
        kind: "close",
        leaf: pane.leafId,
      })
      if (out.changed) await this.daemon.request("terminalTab.add", { taskId: this.taskId, tab: out.tab })
      return 0
    }
    const closed = await this.daemon.request<{ handled?: boolean }>("terminalTab.close", {
      taskId: this.taskId,
      tabId: tab.id,
    })
    if (!closed.handled) await defaultApiRuntime.closeTerminalTab(this.daemon, this.taskId, tab.id)
    return 0
  }
}

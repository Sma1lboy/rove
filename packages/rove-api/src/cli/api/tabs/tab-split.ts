import type { HostedSessionRpc } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { initialSplit, leaves, removeLeaf, renameLeaf, splitActive } from "@sma1lboy/rove-core/tabs/split-core.ts"
import { type TabsRpc, patchTabSplit, readDaemonTabs } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { shellIdentityInput } from "@sma1lboy/rove-core/tabs/terminal-tab-spawn.ts"
import {
  type PersistedSplit,
  type TabsState,
  type TerminalTab,
  collapseSplit,
  splitLeafPtyKey,
  tabPtyKeyFor,
} from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { readPersistedTerminalDefaultColors } from "@sma1lboy/rove-core/theme/terminal-colors.ts"
import type { PtyOpenResult } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { resolveSessionShell } from "@sma1lboy/rove-daemon/daemon/infra/platform-shell.js"
import { ApiError } from "../verbs/types.ts"
import { killTaskSessions } from "./pty-delivery.ts"
import { ensureHostFor, sessionFailed } from "./session-failed.ts"

export type SplitEdit =
  | {
      kind: "open"
      orientation: "row" | "column"
      from: string
      size?: { cols: number; rows: number }
      command?: { argv: readonly string[]; title: string }
    }
  | { kind: "close"; leaf: string }
  | { kind: "rename"; leaf: string; title: string }
  | { kind: "reset"; leaf: string; size?: { cols: number; rows: number } }

export interface SplitOutcome {
  readonly tab: TerminalTab
  readonly leaf: string
  readonly changed: boolean
}

function tabNotFound(taskId: string, tabId: string): ApiError {
  return new ApiError(`tab ${tabId} does not exist on task ${taskId}`, "TAB_NOT_FOUND", {
    hint: "refresh the task's tab ids with get-task, then retry with one of its .tabs[].id values",
    nextCommandArgs: ["api", "get-task", "--task-id", taskId],
  })
}

function locate(taskId: string, tabId: string, state: TabsState | undefined): { state: TabsState; tab: TerminalTab } {
  const tab = state && Array.isArray(state.tabs) ? state.tabs.find((t) => t.id === tabId) : undefined
  if (!state || !tab) throw tabNotFound(taskId, tabId)
  if (tab.kind === "content") {
    throw new ApiError(`tab ${tabId} is a content tab; only terminal tabs split`, "TAB_NOT_SPLITTABLE")
  }
  return { state, tab }
}

async function editTree(
  client: TabsRpc,
  taskId: string,
  tabId: string,
  edit: (tree: PersistedSplit) => PersistedSplit,
): Promise<{ tab: TerminalTab; before: PersistedSplit; after: PersistedSplit }> {
  const { tab } = locate(taskId, tabId, await readDaemonTabs(client, taskId))
  const before = tab.splitTree ?? initialSplit(null)
  const after = edit(before)
  if (after === before) return { tab, before, after }
  const saved = await patchTabSplit(client, taskId, tabId, collapseSplit(after))
  if (!saved) throw tabNotFound(taskId, tabId)
  return { tab: saved, before, after }
}

async function openLeafShell(
  rpc: HostedSessionRpc,
  key: string,
  cwd: string,
  opts: { size?: { cols: number; rows: number }; identity?: string; command?: readonly string[] } = {},
): Promise<void> {
  await rpc.request<PtyOpenResult>("pty.open", {
    key,
    cwd,
    command: opts.command ?? [resolveSessionShell()],
    defaultColors: readPersistedTerminalDefaultColors(),
    ...(opts.size ? { cols: opts.size.cols, rows: opts.size.rows } : {}),
  })
  if (opts.identity) await rpc.request("pty.write", { key, data: opts.identity })
  await rpc.request("pty.detach", { key }).catch(() => {})
}

export async function splitTab(
  client: TabsRpc,
  taskId: string,
  tabId: string,
  worktree: string,
  edit: SplitEdit,
): Promise<SplitOutcome> {
  const host = await ensureHostFor(
    taskId,
    "no PTY host to run the split in — nothing was changed; check `rove daemon status`",
  )
  try {
    switch (edit.kind) {
      case "open": {
        const { tab, before, after } = await editTree(client, taskId, tabId, (tree) => {
          const from = leaves(tree.root).some((l) => l.id === edit.from) ? edit.from : tree.activeLeafId
          const base = from === tree.activeLeafId ? tree : { ...tree, activeLeafId: from }
          const argv = edit.command?.argv ?? [resolveSessionShell()]
          const next = splitActive(base, edit.orientation, argv, edit.size ?? null)
          if (next === base) return tree
          return edit.command ? renameLeaf(next, next.activeLeafId, edit.command.title) : next
        })
        if (after === before) return { tab, leaf: before.activeLeafId, changed: false }
        const leaf = after.activeLeafId
        try {
          await openLeafShell(host.rpc, splitLeafPtyKey(tabPtyKeyFor(taskId, tab), leaf), worktree, {
            size: edit.size,
            command: edit.command?.argv,
          })
        } catch (error) {
          await editTree(client, taskId, tabId, (tree) => removeLeaf(tree, leaf) ?? tree).catch(() => undefined)
          throw sessionFailed(
            taskId,
            `opening a split shell failed: ${error instanceof Error ? error.message : String(error)}`,
            "the PTY host refused the shell — the split was taken back; check `rove daemon status`, then retry",
          )
        }
        return { tab, leaf, changed: true }
      }
      case "close": {
        const { tab, before, after } = await editTree(client, taskId, tabId, (tree) => {
          const next = removeLeaf(tree, edit.leaf)
          if (next === null) throw new ApiError(`${edit.leaf} is the only pane; close the tab instead`, "LAST_LEAF")
          return next
        })
        if (after === before) return { tab, leaf: edit.leaf, changed: false }
        await killTaskSessions(host.rpc, [splitLeafPtyKey(tabPtyKeyFor(taskId, tab), edit.leaf)])
        return { tab, leaf: edit.leaf, changed: true }
      }
      case "rename": {
        const { tab, before, after } = await editTree(client, taskId, tabId, (tree) =>
          renameLeaf(tree, edit.leaf, edit.title),
        )
        return { tab, leaf: edit.leaf, changed: after !== before }
      }
      case "reset": {
        const { tab } = await editTree(client, taskId, tabId, (tree) => tree)
        const shellTab = tab.kind === "command"
        if (!shellTab && edit.leaf === "leaf-1") {
          throw new ApiError("reset respawns a login shell; this pane runs an engine", "RESET_ENGINE", {
            hint: "close the engine tab and open a new one; shell tabs and split shells reset",
          })
        }
        const key = splitLeafPtyKey(tabPtyKeyFor(taskId, tab), edit.leaf)
        await killTaskSessions(host.rpc, [key], { wait: true })
        await openLeafShell(host.rpc, key, worktree, {
          size: edit.size,
          identity: shellTab && edit.leaf === "leaf-1" ? shellIdentityInput(taskId, tab.id) : undefined,
        })
        return { tab, leaf: edit.leaf, changed: false }
      }
    }
  } finally {
    host.close()
  }
}

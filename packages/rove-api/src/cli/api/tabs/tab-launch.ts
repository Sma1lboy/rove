import { realpathSync, statSync } from "node:fs"
import { join } from "node:path"
import { resolveEditorLaunch } from "@sma1lboy/rove-core/lib/node/editor-launch.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { type TabsRpc, allocateTab, closeTabsSnapshot, readDaemonTabs } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { type TerminalTab, findEditorTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { readPersistedTerminalDefaultColors } from "@sma1lboy/rove-core/theme/terminal-colors.ts"
import type { PtyOpenResult } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { defaultDaemonSocketPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { realFile } from "@sma1lboy/rove-daemon/daemon/infra/real-file.ts"
import { type PaneLaunch, listPaneLaunches } from "@sma1lboy/rove-daemon/mods/pane-command.ts"
import { pathWithin } from "@sma1lboy/rove-daemon/path-identity.ts"
import { ApiError } from "../verbs/types.ts"
import { ensureHostFor, sessionFailed } from "./session-failed.ts"
import { collision, createdFresh } from "./tab-new.ts"
import type { SplitOutcome } from "./tab-split.ts"

export type LaunchSpec =
  | {
      readonly kind: "editor"
      readonly taskId: string
      readonly worktree: string
      readonly file: string
      readonly line?: number
    }
  | {
      readonly kind: "pane"
      readonly taskId: string
      readonly worktree: string
      readonly pane: string
      readonly hostTab?: string
    }
  | {
      readonly kind: "viewport"
      readonly taskId: string
      readonly view: { readonly id: string; readonly worktree: string }
    }

export interface Launched {
  readonly tab: TerminalTab
  readonly session: string
  readonly leaf?: string
  readonly replaces?: string
  readonly atLine?: boolean
}

export type SplitPane = (taskId: string, tabId: string, worktree: string, pane: PaneLaunch) => Promise<SplitOutcome>

export function fileInside(worktree: string, rel: string): string {
  if (!rel || rel.startsWith("/") || rel.includes("\0") || rel.split(/[\\/]/).includes("..")) {
    throw new ApiError("--file must be a path relative to the worktree", "BAD_FLAG")
  }
  let abs: string
  let root: string
  try {
    root = realpathSync(worktree)
    const real = realFile(join(worktree, rel))
    if (real.found !== "file") throw new Error(real.found)
    abs = real.path
  } catch {
    throw new ApiError(`${rel} does not exist in the worktree`, "FILE_NOT_FOUND")
  }
  if (!pathWithin(root, abs)) throw new ApiError(`${rel} resolves outside the worktree`, "BAD_FLAG")
  if (!statSync(abs).isFile()) throw new ApiError(`${rel} is not a file`, "BAD_FLAG")
  return abs
}

async function spawnCommandTab(
  client: TabsRpc,
  taskId: string,
  cwd: string,
  command: readonly string[],
  title: string,
  purpose: "editor" | undefined,
  retryArgs: readonly string[],
): Promise<Launched> {
  const host = await ensureHostFor(
    taskId,
    "no PTY host to run the tab in — nothing was started; check `rove daemon status`, then retry",
  )
  try {
    const tab = await allocateTab(client, taskId, { kind: "command", title, command, ...(purpose ? { purpose } : {}) })
    const key = `${taskId}::${tab.id}`
    try {
      let open: PtyOpenResult
      try {
        open = await host.rpc.request<PtyOpenResult>("pty.open", {
          key,
          cwd,
          command,
          defaultColors: readPersistedTerminalDefaultColors(),
        })
      } catch (error) {
        await closeTabsSnapshot(client, taskId, tab.id).catch(() => undefined)
        throw error
      }
      if (!createdFresh(open)) throw collision(taskId, key, retryArgs)
    } finally {
      await host.rpc.request("pty.detach", { key }).catch(() => {})
    }
    return { tab, session: key }
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw sessionFailed(
      taskId,
      `opening the tab failed for ${taskId}: ${error instanceof Error ? error.message : String(error)}`,
      "the PTY host or the daemon refused the new tab — check `rove daemon status`, then retry",
    )
  } finally {
    host.close()
  }
}

async function launchEditor(client: TabsRpc, spec: Extract<LaunchSpec, { kind: "editor" }>): Promise<Launched> {
  const abs = fileInside(spec.worktree, spec.file)
  const launch = await resolveEditorLaunch(spec.worktree, abs, spec.line)
  if (!launch) {
    throw new ApiError("no editor found — set $VISUAL/$EDITOR, or Settings → General → Editor", "NO_EDITOR", {
      hint: "an editor chosen in Settings wins over $EDITOR; `rove config` shows what resolves",
    })
  }
  const snapshot = await readDaemonTabs(client, spec.taskId)
  const previous = snapshot ? findEditorTab(snapshot)?.id : undefined
  const opened = await spawnCommandTab(
    client,
    spec.taskId,
    spec.worktree,
    ["sh", "-c", launch.command],
    launch.label,
    "editor",
    [
      "api",
      "tab-new",
      "--task-id",
      spec.taskId,
      "--kind",
      "editor",
      `--file=${spec.file}`,
      ...(spec.line === undefined ? [] : [`--line=${spec.line}`]),
    ],
  )
  return {
    ...opened,
    ...(previous ? { replaces: previous } : {}),
    ...(launch.atLine === undefined ? {} : { atLine: launch.atLine }),
  }
}

export function findPane(taskId: string, pane: string): PaneLaunch {
  const launches = listPaneLaunches({ socketPath: defaultDaemonSocketPath(), binPath: ROVE_PRODUCT_NAME, taskId })
  const found = launches.find((p) => `${p.modId}.${p.paneId}` === pane)
  if (!found) {
    throw new ApiError(`no enabled mod pane named ${pane}`, "PANE_NOT_FOUND", {
      hint: "panes of enabled mods only; `rove mod list` shows what is installed",
    })
  }
  return found
}

async function launchPane(
  client: TabsRpc,
  spec: Extract<LaunchSpec, { kind: "pane" }>,
  split: SplitPane,
): Promise<Launched> {
  const pane = findPane(spec.taskId, spec.pane)
  const snapshot = await readDaemonTabs(client, spec.taskId)
  const host = snapshot?.tabs.find((t) => t.id === (spec.hostTab ?? snapshot.activeId))
  if (pane.placement === "split" && host && host.kind !== "content") {
    const out = await split(spec.taskId, host.id, spec.worktree, pane)
    if (out.changed) return { tab: out.tab, session: `${spec.taskId}::${host.id}::${out.leaf}`, leaf: out.leaf }
  }
  return spawnCommandTab(client, spec.taskId, spec.worktree, pane.argv, pane.title, undefined, [
    "api",
    "tab-new",
    "--task-id",
    spec.taskId,
    "--kind",
    "pane",
    `--pane=${spec.pane}`,
  ])
}

async function launchViewport(client: TabsRpc, spec: Extract<LaunchSpec, { kind: "viewport" }>): Promise<Launched> {
  const shown = (await readDaemonTabs(client, spec.view.id))?.tabs.find((t) => t.id === "tab-1")
  const engine = shown?.kind === "engine" ? shown : undefined
  const tab = await allocateTab(client, spec.taskId, {
    kind: "engine",
    title: null,
    ...(engine?.vendor ? { vendor: engine.vendor } : {}),
    sessionId: engine?.sessionId ?? null,
    spawned: true,
    ptyTask: { id: spec.view.id, worktree: spec.view.worktree },
  })
  return { tab, session: `${spec.view.id}::tab-1` }
}

export function launchTab(client: TabsRpc, spec: LaunchSpec, split: SplitPane): Promise<Launched> {
  switch (spec.kind) {
    case "editor":
      return launchEditor(client, spec)
    case "pane":
      return launchPane(client, spec, split)
    case "viewport":
      return launchViewport(client, spec)
  }
}

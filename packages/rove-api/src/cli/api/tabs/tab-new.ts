import { engineLaunchArgv, withPinnedSessionId } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { launchReposOf, repoEnv, trustExtraRepos } from "@sma1lboy/rove-core/engine/core/multi-repo-launch.ts"
import { trustEngineWorktree } from "@sma1lboy/rove-core/engine/core/trust-worktree.ts"
import { type HostedSessionRpc, writeHosted } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { buildEngineSessionLaunch } from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import { fetchHeadlessGatewayEnv } from "@sma1lboy/rove-core/state/integrations/provider-gateway.ts"
import { persistedMaxLiveEngines } from "@sma1lboy/rove-core/state/prefs/engine-limit.ts"
import {
  type TabsRpc,
  allocateTab,
  closeTabsSnapshot,
  markCliTabSession,
  seedCanonicalTab,
  seedShellHome,
} from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { shellTabInput } from "@sma1lboy/rove-core/tabs/terminal-tab-spawn.ts"
import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { readPersistedTerminalDefaultColors } from "@sma1lboy/rove-core/theme/terminal-colors.ts"
import type { PtyOpenResult } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { resolveSessionShell } from "@sma1lboy/rove-daemon/daemon/infra/platform-shell.js"
import { openAdmittedEngine } from "../add/engine-admission.ts"
import { ApiError, type PromptTarget } from "../verbs/types.ts"
import { ensureHostFor, sessionFailed } from "./session-failed.ts"

export type NewTabKind = "shell" | "engine"

export interface OpenedTab {
  readonly tab: TerminalTab
  readonly session: string
}

export function collision(taskId: string, key: string, retryArgs: readonly string[]): ApiError {
  return new ApiError(`session ${key} already existed; no new tab was created`, "TAB_COLLISION", {
    taskId,
    hint: "a session already held the tab id the daemon minted; retry to get a fresh id",
    nextCommandArgs: retryArgs,
  })
}

export const createdFresh = (open: PtyOpenResult): boolean => open.created ?? open.replay.length === 0

async function openShell(
  client: TabsRpc,
  rpc: HostedSessionRpc,
  taskId: string,
  cwd: string,
  multiRepo: boolean,
  home: boolean,
  type?: string,
) {
  const shell = resolveSessionShell()
  const tab = home
    ? await seedShellHome(client, taskId, shell)
    : await allocateTab(client, taskId, { kind: "command", title: null, command: [shell] })
  const key = `${taskId}::${tab.id}`
  try {
    let open: PtyOpenResult
    try {
      open = await rpc.request<PtyOpenResult>("pty.open", {
        key,
        cwd,
        command: [shell],
        defaultColors: readPersistedTerminalDefaultColors(),
      })
    } catch (error) {
      if (!home) await closeTabsSnapshot(client, taskId, tab.id).catch(() => undefined)
      throw error
    }
    if (!createdFresh(open)) {
      throw collision(taskId, key, ["api", "tab-new", "--task-id", taskId, "--kind", "shell"])
    }
    const repos = multiRepo ? await launchReposOf(client, taskId) : undefined
    await rpc.request("pty.write", { key, data: shellTabInput(taskId, tab.id, cwd, repos && repoEnv(repos)) })
    if (type !== undefined && (await writeHosted(rpc, key, `${type}\r`)) === false)
      throw sessionFailed(
        taskId,
        `the shell in ${tab.id} ended before the --type text could go in`,
        "open another tab",
        {
          tabId: tab.id,
        },
      )
  } finally {
    await rpc.request("pty.detach", { key }).catch(() => {})
  }
  return { tab, key }
}

async function openEngine(client: TabsRpc, rpc: HostedSessionRpc, target: PromptTarget, cwd: string) {
  const taskId = target.id
  let tab: TerminalTab = await seedCanonicalTab(client, taskId)
  const key = `${taskId}::${tab.id}`
  const retryArgs = ["api", "tab-new", "--task-id", taskId, "--kind", "engine"]
  try {
    const pinned = withPinnedSessionId(
      engineLaunchArgv({
        command: target.command,
        vendor: target.vendor,
        effort: target.modelEffort,
        model: target.model,
      }),
      target.vendor,
    )
    trustEngineWorktree(target.vendor, cwd)
    const repos = target.multiRepo ? await launchReposOf(client, taskId) : undefined
    trustExtraRepos(target.vendor, repos)
    const gateway = await fetchHeadlessGatewayEnv(client)
    const launch = buildEngineSessionLaunch({
      task: {
        id: taskId,
        kind: target.kind,
        vendor: target.vendor,
        ...(target.profile ? { profile: target.profile } : {}),
        repo: target.repo,
        repos,
      },
      worktreePath: cwd,
      shell: resolveSessionShell(),
      argv: pinned.argv,
      promptIntent: { kind: "none" },
      tabId: tab.id,
      ...(gateway ? { gateway } : {}),
    })
    const open = await openAdmittedEngine(
      rpc,
      { key: launch.key, cwd, command: launch.command, defaultColors: readPersistedTerminalDefaultColors() },
      { maxLiveEngines: persistedMaxLiveEngines(), taskId, retryArgs },
    )
    if (!createdFresh(open) && open.respawned !== true) throw collision(taskId, key, retryArgs)
    if (!open.alive) {
      throw sessionFailed(
        taskId,
        `the new engine tab ${tab.id} exited as it started`,
        "the session was created but nothing stayed running in it — fix the task's launch command (`api update --command`), then open another tab",
        { session: key },
      )
    }
    const marked = await markCliTabSession(client, taskId, tab.id, pinned.sessionId)
    tab = marked?.tabs.find((t) => t.id === tab.id) ?? tab
  } finally {
    await rpc.request("pty.detach", { key }).catch(() => {})
  }
  return { tab, key }
}

export async function openNewTab(
  client: TabsRpc,
  target: PromptTarget,
  worktree: string,
  kind: NewTabKind,
  opts: { readonly home?: boolean; readonly type?: string } = {},
): Promise<OpenedTab> {
  const host = await ensureHostFor(
    target.id,
    "no PTY host to run the tab in — nothing was started; check `rove daemon status`, then retry",
  )
  try {
    const opened =
      kind === "shell"
        ? await openShell(
            client,
            host.rpc,
            target.id,
            worktree,
            target.multiRepo === true,
            opts.home === true,
            opts.type,
          )
        : await openEngine(client, host.rpc, target, worktree)
    return { tab: opened.tab, session: opened.key }
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw sessionFailed(
      target.id,
      `opening a ${kind} tab failed for ${target.id}: ${error instanceof Error ? error.message : String(error)}`,
      "the PTY host or the daemon refused the new tab — check `rove daemon status`, then retry",
    )
  } finally {
    host.close()
  }
}

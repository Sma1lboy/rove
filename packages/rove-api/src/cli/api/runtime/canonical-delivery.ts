import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import {
  engineLaunchArgv,
  engineResumeArgv,
  withPinnedSessionId,
} from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { launchReposOf, trustExtraRepos } from "@sma1lboy/rove-core/engine/core/multi-repo-launch.ts"
import { protocolEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { trustEngineWorktree } from "@sma1lboy/rove-core/engine/core/trust-worktree.ts"
import { withDeliveryLock } from "@sma1lboy/rove-core/engine/session/delivery-lock.ts"
import { isHostedTaskKey } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { buildEngineSessionLaunch } from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import { startFailureHint, startFailureText } from "@sma1lboy/rove-core/engine/session/start-failure.ts"
import { fetchHeadlessGatewayEnv } from "@sma1lboy/rove-core/state/integrations/provider-gateway.ts"
import { persistedMaxLiveEngines } from "@sma1lboy/rove-core/state/prefs/engine-limit.ts"
import {
  markCliTabSession,
  patchSeededTab,
  publishCliTabSnapshot,
  readDaemonTabs,
} from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { EngineTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { resolveSessionShell } from "@sma1lboy/rove-daemon/daemon/infra/platform-shell.js"
import { deliverHostedPrompt, listSessions } from "../tabs/pty-delivery.ts"
import { ptyScopeOf } from "../tabs/pty-scope.ts"
import { sessionFailed } from "../tabs/session-failed.ts"
import type { DeliveredPrompt, PromptTarget } from "../verbs/types.ts"

type Rpc = Parameters<typeof deliverHostedPrompt>[0]

const START_LOCK_MS = 120_000

const launchArgvOf = (target: PromptTarget): readonly string[] =>
  engineLaunchArgv({
    command: target.command,
    vendor: target.vendor,
    effort: target.modelEffort,
    model: target.model,
  })

async function heldTab(client: DaemonRpc, target: PromptTarget): Promise<EngineTab | undefined> {
  if (target.newTask || target.firstConversation) return undefined
  const row = (await readDaemonTabs(client, target.id).catch(() => undefined))?.tabs.find((tab) => tab.id === "tab-1")
  return row?.kind === "engine" && row.spawned && !row.ptyTask ? row : undefined
}

async function resumable(
  client: DaemonRpc,
  target: PromptTarget,
  row: EngineTab,
  worktree: string,
): Promise<{ target: PromptTarget; argv: readonly string[]; sessionId: string } | null> {
  const [{ withDiscoveredSession }, { tabEngineBase }] = await Promise.all([
    import("../tabs/tab-revive.ts"),
    import("../tabs/tab-respawn.ts"),
  ])
  const vendor = row.vendor ?? target.vendor
  const { sessionId } = await withDiscoveredSession(client, target, row, worktree)
  if (!sessionId) return null
  const transcript = await protocolEntry(vendor)
    .history.transcriptPath(sessionId, worktree)
    .catch(() => null)
  const argv = transcript ? engineResumeArgv(tabEngineBase(target, row), vendor, sessionId) : null
  const { profile, ...rest } = target
  const own = vendor === target.vendor && profile ? { profile } : {}
  return argv ? { target: { ...rest, ...own, vendor }, argv, sessionId } : null
}

async function startIn(
  client: DaemonRpc,
  rpc: Rpc,
  target: PromptTarget,
  worktree: string,
  prompt: string,
  argv: readonly string[],
): Promise<DeliveredPrompt> {
  trustEngineWorktree(target.vendor, worktree)
  const repos = target.multiRepo ? await launchReposOf(client, target.id) : undefined
  trustExtraRepos(target.vendor, repos)
  const gateway = await fetchHeadlessGatewayEnv(client)
  const launch = buildEngineSessionLaunch({
    task: {
      id: target.id,
      kind: target.kind,
      vendor: target.vendor,
      ...(target.profile ? { profile: target.profile } : {}),
      repo: target.repo,
      repos,
    },
    worktreePath: worktree,
    shell: resolveSessionShell(),
    argv,
    promptIntent: target.newTask ? { kind: "new-task", prompt } : { kind: "explicit", prompt },
    ...(gateway ? { gateway } : {}),
  })
  return deliverHostedPrompt(
    rpc,
    {
      id: target.id,
      vendor: target.vendor,
      engineBin: argv[0],
      scope: await ptyScopeOf(client, { id: target.id }),
      ...(target.firstConversation ? { firstConversation: true } : {}),
    },
    worktree,
    prompt,
    launch,
    {
      maxLiveEngines: persistedMaxLiveEngines(),
      retryArgs: ["api", "send", "--task-id", target.id, "--plain", "--prompt", prompt],
    },
  )
}

function assertRan(target: PromptTarget, result: DeliveredPrompt): void {
  if (!result.started || result.delivered) return
  throw sessionFailed(
    target.id,
    result.failure ? startFailureText(result.failure) : `failed to start hosted engine session for ${target.id}`,
    result.failure
      ? startFailureHint(result.failure)
      : "the session was created but no engine ran in it — fix the task's launch command (`api update --command`), then retry the send",
    {
      session: result.session,
      engineReady: result.engineReady,
      ...(result.reason ? { reason: result.reason } : {}),
      ...(result.failure ? { failure: result.failure } : {}),
    },
  )
}

async function startNew(
  client: DaemonRpc,
  rpc: Rpc,
  target: PromptTarget,
  worktree: string,
  prompt: string,
  lost?: string,
): Promise<DeliveredPrompt> {
  const { argv, sessionId } = withPinnedSessionId(launchArgvOf(target), target.vendor)
  const result = await startIn(client, rpc, target, worktree, prompt, argv)
  assertRan(target, result)
  const row = result.started ? await heldTab(client, target) : undefined
  await publishCliTabSnapshot(client, target.id, result.started ? sessionId : undefined)
  const tabId = result.started ? result.session.split("::")[1] : undefined
  if (tabId) {
    await markCliTabSession(client, target.id, tabId, sessionId)
    if (!sessionId && row?.sessionId)
      await patchSeededTab(client, target.id, tabId, {}, ["sessionId"]).catch(() => false)
  }
  const previous = lost ?? row?.sessionId
  return row ? { ...result, newConversation: true, ...(previous ? { previousSessionId: previous } : {}) } : result
}

async function startOrResume(
  client: DaemonRpc,
  rpc: Rpc,
  target: PromptTarget,
  worktree: string,
  prompt: string,
): Promise<DeliveredPrompt> {
  const row = await heldTab(client, target)
  const saved = row && (await resumable(client, target, row, worktree))
  if (!saved) return startNew(client, rpc, target, worktree, prompt)
  const back = await startIn(client, rpc, saved.target, worktree, prompt, saved.argv)
  if (back.failure?.cause === "unknown") {
    await rpc.request("pty.kill", { key: back.session, wait: true })
    return startNew(client, rpc, target, worktree, prompt, saved.sessionId)
  }
  assertRan(target, back)
  if (!back.started) return back
  await markCliTabSession(client, target.id, "tab-1", saved.sessionId)
  return { ...back, resumed: true }
}

export async function deliverHostedCanonical(
  client: DaemonRpc,
  rpc: Rpc,
  target: PromptTarget,
  worktree: string,
  prompt: string,
): Promise<DeliveredPrompt> {
  const live = async () => (await listSessions(rpc)).some((s) => s.alive && isHostedTaskKey(s.key, target.id))
  const started = await withDeliveryLock(
    `${target.id}::start`,
    async () => ((await live()) ? null : startOrResume(client, rpc, target, worktree, prompt)),
    { timeoutMs: START_LOCK_MS },
  )
  return started ?? startNew(client, rpc, target, worktree, prompt)
}

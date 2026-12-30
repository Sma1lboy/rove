import { hostname } from "node:os"
import { botOfTask } from "@sma1lboy/rove-core/bots/home/chats.ts"
import { getBot } from "@sma1lboy/rove-core/bots/store.ts"
import {
  engineProtocolKey,
  engineResumeArgv,
  inheritedPins,
  sessionProtocol,
} from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { MAGPIE_ENGINE, magpieQuotaOverlay } from "@sma1lboy/rove-core/engine/core/magpie.ts"
import {
  protocolUpgradeFromLiveSession,
  protocolWriteBackFromLiveSession,
} from "@sma1lboy/rove-core/engine/core/protocol-sniff.ts"
import { protocolEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import {
  engineEntry,
  engineTitleTurnHint,
  programStatusTurnOver,
  vendorsWithQuotaProbe,
} from "@sma1lboy/rove-core/engine/core/registry.ts"
import { toolCallEnd, toolCallsNaming } from "@sma1lboy/rove-core/engine/history/tool-calls.ts"
import { affectsActivityState, isEngineActivityKind } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { hookReport } from "@sma1lboy/rove-core/engine/hooks/hook-report.ts"
import { createEngineTurnDetector } from "@sma1lboy/rove-core/engine/hooks/turn-detector.ts"
import { availableEngineIds } from "@sma1lboy/rove-core/engine/routing/account-detect.ts"
import { collectQuotaUsage, quotaEnabled } from "@sma1lboy/rove-core/engine/routing/quota-pool.ts"
import { lostByStopping } from "@sma1lboy/rove-core/engine/screen/lost-by-stopping.ts"
import { classifyScreen } from "@sma1lboy/rove-core/engine/screen/screen-state.ts"
import { commandsRunning } from "@sma1lboy/rove-core/engine/session/background-running.ts"
import { engineUnknownIn, foregroundEngineIn, parsePsSnapshot } from "@sma1lboy/rove-core/engine/session/foreground.ts"
import { hostedScreen } from "@sma1lboy/rove-core/engine/session/hosted-screen-readiness.ts"
import { engineDisplayName, roveApiInvocation } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { sessionTimers } from "@sma1lboy/rove-core/engine/session/session-timers.ts"
import { knownFailure } from "@sma1lboy/rove-core/engine/session/start-failure.ts"
import { buildCIPromptForWorktree } from "@sma1lboy/rove-core/github/ci-prompt.ts"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { readOnlyGitProcessEnv } from "@sma1lboy/rove-core/lib/node/process/git-env.ts"
import { roveCliInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
import { spawnCapture } from "@sma1lboy/rove-core/lib/node/process/poll-scheduling.ts"
import {
  GH_PR_VIEW_FIELDS,
  classifyGhFailure,
  mapGhPrView,
  nextPrPoll,
  samePrStatus,
} from "@sma1lboy/rove-core/monitor/pr-status.ts"
import { type Orchestrator, PLACEHOLDER_TASK_TITLE } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { startWorktreePoolSweep } from "@sma1lboy/rove-core/orchestrator/worktree/pool.ts"
import { patchMcpConfig, readRawMcpConfig } from "@sma1lboy/rove-core/state/integrations/mcp.ts"
import { readRawProviderGatewayConfig } from "@sma1lboy/rove-core/state/integrations/provider-gateway.ts"
import { preferredReleaseChannel, updateDelayHours } from "@sma1lboy/rove-core/state/prefs/update-channel.ts"
import { resolvePreferredVendor } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import { workflowLimits } from "@sma1lboy/rove-core/state/prefs/workflow-limits.ts"
import {
  getCustomEngineIds,
  getPersistedString,
  getSavedRepos,
  setPersistedString,
} from "@sma1lboy/rove-core/state/repos/repos.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { stateFileTabsPersistence } from "@sma1lboy/rove-core/state/tabs-persistence.ts"
import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"
import { conversationTitle } from "@sma1lboy/rove-core/tabs/terminal-tab-split.ts"
import type { EngineTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { DEFAULT_TASK_VENDOR, isTaskStatus } from "@sma1lboy/rove-core/types/task.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { turnsUsd } from "@sma1lboy/rove-core/usage-stats/prices.ts"
import { CURRENT_VERSION, checkLatestVersion } from "@sma1lboy/rove-core/version.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { logDaemonInfo } from "@sma1lboy/rove-daemon/daemon/infra/crash-log.ts"
import { defaultDaemonSocketPath, defaultPtyHostSocketPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import type { DaemonRuntimeAdapter } from "@sma1lboy/rove-daemon/daemon/runtime/runtime.ts"
import { gitBinary } from "@sma1lboy/rove-daemon/daemon/worktree/git-binary.ts"
import { parseAheadBehind, runGitStatus } from "@sma1lboy/rove-daemon/daemon/worktree/worktree-changes-collector.ts"
import { TextFileError } from "@sma1lboy/rove-daemon/text-file.ts"
import { descendantSnapshot } from "../engine/proc-descendants.ts"
import { startSandboxIdleWatch } from "../machines/sandbox-idle.ts"
import { latestTranscriptMtime } from "../monitor/activity.ts"
import { deriveTitleFromSession, deriveTitleFromSessionId } from "../monitor/auto-title.ts"
import { maybeAutoStart } from "../monitor/status-rules.ts"
import { SYNC_TIMEOUT_MS, syncWorktreeWithBase } from "../orchestrator/sync-base.ts"
import { startAttachmentSweep } from "../state/attachment-sweep.ts"
import { resolveBaseRefCached } from "./base-ref-cache.ts"
import { driftCached } from "./behind-cache.ts"
import {
  deliverPromptToLiveEngineAdapter,
  deliverPromptToLiveEngineDetailedAdapter,
  deliverPromptToLiveEngineTabDetailedAdapter,
  ensureTaskSessionAdapter,
  skipsPromptsAdapter,
  startTaskSessionWithPromptAdapter,
  stopTaskEngineTabAdapter,
  takesParticipantsAdapter,
  tearDownTaskSessionAdapter,
  wantsDocNoteAdapter,
} from "./daemon-session-adapter.ts"
import {
  listUnreadableWorktreesAdapter,
  listWorktreeProjectsAdapter,
  removeWorktreeAdapter,
} from "./daemon-worktree-adapter.ts"

function resolveProtocolUpgradeAndLearnPreset(
  task: { readonly vendor?: string; readonly command?: string },
  evidence: { readonly walkVendor: VendorId | null; readonly title: string },
): { command: string; vendor: VendorId } | null {
  const preset = protocolWriteBackFromLiveSession(task, evidence, getCustomEngineIds())
  if (preset) setPersistedString(engineProtocolKey(preset.id), preset.protocol)
  return protocolUpgradeFromLiveSession(task, evidence)
}

function asInboundDenied(err: { readonly message: string; readonly data?: { readonly hint?: unknown } }): never {
  throw new TextFileError("INBOUND_DENIED", `${err.message} (${err.data?.hint})`)
}

export const daemonRuntime: DaemonRuntimeAdapter = {
  currentVersion: CURRENT_VERSION,
  invocation: roveCliInvocation({ sameInstall: true }),
  tabsPersistence: stateFileTabsPersistence,
  startAttachmentSweep,
  startWorktreePoolSweep,
  startSandboxIdleWatch,
  startMachineHub(bus) {
    let stop: (() => void) | null = null
    let stopped = false
    void import("../machines/daemon-hub.ts").then(({ startDaemonMachineHub }) => {
      if (!stopped) stop = startDaemonMachineHub(bus)
    })
    return () => {
      stopped = true
      stop?.()
    }
  },
  botInfo: (id) => getBot(id),
  async settleReminders(socketPath) {
    const { settleReminders } = await import("@sma1lboy/rove-core/bots/session.ts")
    const client = new RoveDaemonClient(socketPath)
    await settleReminders(client).finally(() => client.close())
  },
  async wakeBot(taskId, tabId) {
    if (botOfTask(taskId)?.paused) return false
    const [{ defaultApiRuntime }, { wakeExitedBot }] = await Promise.all([
      import("@sma1lboy/rove-api/cli/api-cmd.ts"),
      import("@sma1lboy/rove-api/cli/api/runtime/bot-wake.ts"),
    ])
    const client = new RoveDaemonClient(defaultDaemonSocketPath())
    try {
      const { task } = await client.request<{ task: SerializedTask }>("task.get", { taskId })
      return await wakeExitedBot(client, defaultApiRuntime, task, tabId)
    } finally {
      client.close()
    }
  },
  async reopenTab(socketPath, taskId, tabId) {
    if (botOfTask(taskId)?.paused) return "closed"
    const [{ defaultApiRuntime }, { wakeExitedTab }] = await Promise.all([
      import("@sma1lboy/rove-api/cli/api-cmd.ts"),
      import("@sma1lboy/rove-api/cli/api/runtime/bot-wake.ts"),
    ])
    const client = new RoveDaemonClient(socketPath)
    try {
      const { task } = await client.request<{ task: SerializedTask }>("task.get", { taskId })
      return await wakeExitedTab(client, defaultApiRuntime, task, tabId, true)
    } finally {
      client.close()
    }
  },
  async deliverToBot(socketPath, binding, prompt, source) {
    const [{ RoveDaemonClient }, { BOT_TAB }, { ensureBotSession }, { recordInbound }, { createRoveOps }] =
      await Promise.all([
        import("@sma1lboy/rove-daemon/client/index.ts"),
        import("@sma1lboy/rove-core/connectors/bot-entry.ts"),
        import("@sma1lboy/rove-core/bots/session.ts"),
        import("@sma1lboy/rove-core/connectors/inbound-log.ts"),
        import("rove-weixin/ops"),
      ])
    const unavailable = (why: string) =>
      Object.assign(new Error(`bot ${binding.id}: ${why}`), { code: "BOT_UNAVAILABLE" })
    const client = new RoveDaemonClient(socketPath)
    try {
      await client.connect()
      const bot = getBot(binding.id)
      if (!bot || bot.createdAt !== binding.createdAt) throw unavailable("deleted or made again")
      if (bot.paused) throw unavailable("paused")
      const { tasks } = await client.request<{
        tasks: { id: string; archived?: boolean; deletion?: { phase?: string } }[]
      }>("task.list", { fields: ["id", "archived", "deletion"] })
      const task = tasks.find((row) => row.id === bot.taskId)
      if (!task || task.archived || task.deletion?.phase === "queued" || task.deletion?.phase === "running")
        throw unavailable("its session is gone or being deleted")
      const taskId = await ensureBotSession(client, bot)
      if (taskId !== task.id) throw unavailable("its session changed")
      recordInbound(source.marker, {
        connector: "inbox",
        tokenId: source.tokenId,
        channelCreatedAt: source.createdAt,
        owner: false,
        sender: source.sender,
        ...(source.icon ? { icon: source.icon } : {}),
        text: source.text,
        ...(source.images.length > 0 ? { images: source.images } : {}),
      })
      await createRoveOps(client).send(taskId, BOT_TAB, prompt)
      return { taskId }
    } finally {
      client.close()
    }
  },
  async invokeApi(verb, params, socketPath, route) {
    const [{ executeVerb, errorEnvelope }, { daemonCaller }, { RoveDaemonClient }] = await Promise.all([
      import("@sma1lboy/rove-api/cli/api/runtime/invoke.ts"),
      import("@sma1lboy/rove-api/cli/api/verbs/types.ts"),
      import("@sma1lboy/rove-daemon/client/index.ts"),
    ])
    let insideWorktree: string | undefined
    if (route?.forwarded) {
      const { deniedClasses, inboundRefusal } = await import("../cli/api/inbound.ts")
      const denied = inboundRefusal(verb)
      if (denied) {
        const { ApiError } = await import("@sma1lboy/rove-api/cli/api/verbs/types.ts")
        return errorEnvelope(
          new ApiError(
            `this machine refuses "${denied}" verbs from other machines (${verb} from ${route.from ?? "a hub"})`,
            "INBOUND_DENIED",
            { hint: `on this machine: rove machine inbound allow ${denied}` },
          ),
        )
      }
      if (deniedClasses().includes("terminals")) insideWorktree = `inbound:${hostname()}`
    }
    const client = new RoveDaemonClient(socketPath)
    try {
      await client.connect()
      const [{ invokeRouted }, { holdsTask }] = await Promise.all([
        import("@sma1lboy/rove-core/machines/forward.ts"),
        import("@sma1lboy/rove-core/machines/ask-machine.ts"),
      ])
      return await invokeRouted({
        verb,
        params,
        machine: route?.machine,
        forwarded: route?.forwarded,
        isLocalTask: holdsTask(client),
        runHere: async (p) => {
          const run = () =>
            executeVerb(
              verb,
              { params: p },
              {
                client,
                caller: {
                  ...daemonCaller(route?.forwarded === true, route?.from),
                  ...(insideWorktree ? { insideWorktree } : {}),
                },
                once: route?.once,
                signal: route?.signal,
                progress: route?.progress,
              },
            )
          if (!route?.cursorImages) return run()
          const { withCursorImages } = await import("@sma1lboy/rove-core/engine/session/session-launch.ts")
          return withCursorImages(run)
        },
      })
    } catch (err) {
      return errorEnvelope(err)
    } finally {
      client.close()
    }
  },
  async farVerb(machine, verb, params) {
    const { forwardVerb, requireMachine } = await import("@sma1lboy/rove-core/machines/forward.ts")
    return forwardVerb(requireMachine(machine), verb, params)
  },
  async refuseFileOutside(worktree, path) {
    const { deniedClasses } = await import("../cli/api/inbound.ts")
    if (!deniedClasses().includes("terminals")) return
    const { refusePathOutside } = await import("@sma1lboy/rove-api/cli/api/runtime/file-limit.ts")
    await refusePathOutside(worktree, path, `inbound:${hostname()}`).catch(asInboundDenied)
  },
  async refuseUnknownProject(tasks, path, use) {
    const { deniedClasses } = await import("../cli/api/inbound.ts")
    if (!deniedClasses().includes("terminals")) return
    const { refuseUnknownProject } = await import("@sma1lboy/rove-api/cli/api/runtime/project-limit.ts")
    await refuseUnknownProject(`inbound:${hostname()}`, tasks, path, use).catch(asInboundDenied)
  },
  async openSandbox(provider, onProgress, size) {
    const sandbox = await import("@sma1lboy/rove-core/machines/sandbox.ts")
    if (!sandbox.isSandboxProvider(provider)) throw new Error(`unknown sandbox provider "${provider}"`)
    return (
      await sandbox.createSandboxMachine({
        provider,
        ...(sandbox.isSandboxSize(size) ? { size } : {}),
        onProgress,
      })
    ).alias
  },
  async ownSandbox(alias, added) {
    const { ownSandbox } = await import("@sma1lboy/rove-core/machines/sandbox.ts")
    ownSandbox(alias, added)
  },
  async cloneRepo(url, dir, onProgress, signal) {
    const { cloneManaged } = await import("@sma1lboy/rove-core/worktree/clone.ts")
    const done = await cloneManaged(url, dir, onProgress, signal)
    return done.ok ? {} : { error: done.error, ...(done.output ? { output: done.output } : {}) }
  },
  async closeSandbox(alias) {
    const { disposeSandboxMachine } = await import("@sma1lboy/rove-core/machines/sandbox.ts")
    await disposeSandboxMachine(alias)
  },
  engineSwitchTitle: (name, engine, reason) =>
    reason === "quota"
      ? t("automations.switchQuota", { name, engine })
      : reason === "startup"
        ? t("automations.switchStartup", { name, engine })
        : t("automations.switchRecovered", { name, engine }),
  routinePausedTitle: (name, count) => t("automations.pausedAfterFailures", { name, count }),
  spacePressText: ({ name, space, job }) => ({
    question:
      name === null
        ? t("gates.spacePressUnnamed", { space, job })
        : t("gates.spacePress", { name: JSON.stringify(name), space, job }),
    run: t("gates.spaceRun"),
    decline: t("gates.spaceDecline"),
    prompt: t("gates.spacePrompt"),
    promptHidden: t("gates.spacePromptHidden"),
  }),
  preferredDirectoryVendor: resolvePreferredVendor,
  defaultTaskVendor: DEFAULT_TASK_VENDOR,
  placeholderTaskTitle: PLACEHOLDER_TASK_TITLE,
  isTaskStatus,
  isEngineActivityKind,
  affectsActivityState,
  hookReport,
  async foregroundEngines(pids) {
    const rows = parsePsSnapshot(await descendantSnapshot([...pids]))
    const out = new Map<number, { vendor: VendorId; pid: number } | null>()
    for (const pid of pids) {
      if (engineUnknownIn(rows, pid)) continue
      const found = foregroundEngineIn(rows, pid)
      out.set(pid, found ? { vendor: found.vendor, pid: found.pid } : null)
    }
    return out
  },
  titleTurnHint: (vendor, title, statusLost) => engineTitleTurnHint(sessionProtocol(vendor), title, statusLost),
  programStatusTurnOver,
  requiresTaskSession: (vendor) => !!protocolEntry(vendor).history.matchSession,
  matchLaunchedSession(task, vendor) {
    if (!task.worktreePath || !task.prompt || sessionProtocol(vendor) !== "antigravity") return
    return protocolEntry(vendor).history.matchSession?.(task.worktreePath, task)
  },
  commandsRunning,
  timersWaiting: sessionTimers,
  async lostByStopping(task, tab, key, homeDir) {
    const client = new RoveDaemonClient(defaultPtyHostSocketPath(homeDir))
    try {
      await client.connect()
      return await lostByStopping(client, key, task, tab as EngineTab)
    } finally {
      client.close()
    }
  },
  readTurnFailure: (vendor, session) => protocolEntry(vendor).readTurnFailure?.(session),
  signInCommand(vendor, note) {
    const failure = knownFailure(sessionProtocol(vendor), note)
    return failure?.cause === "signIn" ? (failure.fix ?? null) : null
  },
  async screenAsks(vendor, key, homeDir, announced) {
    const { screenManifest, promptScreen } = protocolEntry(vendor)
    const manifest = screenManifest ?? (announced ? promptScreen : undefined)
    if (!manifest) return null
    const client = new RoveDaemonClient(defaultPtyHostSocketPath(homeDir))
    try {
      await client.connect()
      const screen = await hostedScreen(client, key)
      return screen === null ? null : classifyScreen(manifest, screen) === "blocked"
    } catch {
      return null
    } finally {
      client.close()
    }
  },
  canResumeEngine: (vendor) => engineResumeArgv([vendor ?? "engine"], vendor, "probe") !== null,
  sessionProtocol,
  resolveProtocolUpgrade: resolveProtocolUpgradeAndLearnPreset,
  readEngineTurns: async (vendor, transcriptPath) => (await protocolEntry(vendor).readTurns?.(transcriptPath)) ?? [],
  sessionTranscript: async (vendor, sessionId, worktree) =>
    (await protocolEntry(vendor).history.transcriptPath?.(sessionId, worktree)) ?? null,
  toolCallEnd,
  toolCallsNaming,
  turnsUsd,
  checkLatestVersion: () => {
    const state = loadStateFile()
    return checkLatestVersion({ channel: preferredReleaseChannel(state), minAgeHours: updateDelayHours(state) })
  },
  latestTranscriptMtime,
  deriveTitleFromSession,
  deriveTitleFromSessionId,
  conversationTitle: (tab, vendor, rawTitle) => conversationTitle(tab as unknown as TerminalTab, vendor, rawTitle),
  createEngineTurnDetector: (vendor) => createEngineTurnDetector(sessionProtocol(vendor)),
  async runWorktreeStatus(worktreePath, signal, baseRef) {
    const counts = await runGitStatus(worktreePath, signal)
    const base = await resolveBaseRefCached(worktreePath, baseRef, signal)
    if (!base) return counts
    const drift = await driftCached(worktreePath, base, async () => {
      const out = await spawnCapture(gitBinary(), ["rev-list", "--left-right", "--count", `${base}...HEAD`], {
        cwd: worktreePath,
        env: readOnlyGitProcessEnv(),
        signal,
      })
      return out.status === 0 ? parseAheadBehind(out.stdout) : null
    })
    return drift === null ? counts : { ...counts, ...drift }
  },
  maybeAutoStart: (orch, taskId) => maybeAutoStart(orch as Orchestrator, taskId),
  listWorktreeProjects: listWorktreeProjectsAdapter,
  listUnreadableWorktrees: listUnreadableWorktreesAdapter,
  removeWorktree: removeWorktreeAdapter,
  async syncWorktreeWithBase(worktreePath, recordedBaseRef) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), SYNC_TIMEOUT_MS)
    try {
      const baseRef = await resolveBaseRefCached(worktreePath, recordedBaseRef, controller.signal)
      if (!baseRef) throw new Error("no base ref resolves for this worktree")
      return await syncWorktreeWithBase(worktreePath, baseRef, controller.signal)
    } finally {
      clearTimeout(timer)
    }
  },
  availableEngineIds,
  engineDisplayName,
  roveApiInvocation,
  engineEntry,
  inheritedEffort: (from, engine) => inheritedPins(from, { command: engine }).modelEffort,
  ensureTaskSession: ensureTaskSessionAdapter,
  startTaskSessionWithPrompt: startTaskSessionWithPromptAdapter,
  tearDownTaskSession: tearDownTaskSessionAdapter,
  stopTaskEngineTab: stopTaskEngineTabAdapter,
  async readEngineContextUsage(vendor, sessionId) {
    const read = protocolEntry(vendor).history.readUsageSnapshot
    if (!read) return null
    const snapshot = await read(sessionId)
    if (snapshot?.context_tokens === undefined) return null
    return {
      contextTokens: snapshot.context_tokens,
      ...(snapshot.context_window_tokens === undefined ? {} : { contextWindowTokens: snapshot.context_window_tokens }),
      ...(snapshot.context_tokens_approximate ? { approximate: true } : {}),
      ...(snapshot.context_parts ? { parts: snapshot.context_parts } : {}),
      ...(snapshot.context_parts_estimated ? { partsEstimated: true } : {}),
      ...(snapshot.context_costs?.length ? { costs: snapshot.context_costs } : {}),
    }
  },
  probeEngineContext: async (vendor, sessionId, taskId) => {
    if (vendor === MAGPIE_ENGINE || botOfTask(taskId)?.engine === MAGPIE_ENGINE) return
    await protocolEntry(vendor).history.probeContext?.(sessionId)
  },
  quotaEnabled,
  quotaUsage: collectQuotaUsage,
  quotaOverlay: () => magpieQuotaOverlay(),
  vendorsWithQuotaProbe,
  deliverPromptToLiveEngine: deliverPromptToLiveEngineAdapter,
  deliverPromptToLiveEngineDetailed: deliverPromptToLiveEngineDetailedAdapter,
  deliverPromptToLiveEngineTabDetailed: deliverPromptToLiveEngineTabDetailedAdapter,
  wantsDocNote: wantsDocNoteAdapter,
  takesParticipants: takesParticipantsAdapter,
  skipsPrompts: skipsPromptsAdapter,
  getPersistedString,
  buildCIPrompt: (worktree, state) => buildCIPromptForWorktree(worktree, state as never),
  setPersistedString,
  getSavedRepos: () => [...getSavedRepos()],
  workflowLimits: () => workflowLimits(),
  loadProviderGatewayConfig: readRawProviderGatewayConfig,
  loadMcpConfig: readRawMcpConfig,
  patchMcpConfig,
  async handleMcpPayload(payload, mode, socketPath) {
    const { handleMcpPayload } = await import("@sma1lboy/rove-api/cli/mcp/server.ts")
    return handleMcpPayload(payload, {
      mode,
      transportLabel: "http",
      onAudit: (line) => logDaemonInfo("mcp", line),
      invoke: (verb, params, machine) =>
        daemonRuntime.invokeApi!(verb, params, socketPath, { ...(machine ? { machine } : {}) }),
    })
  },
  prStatus: {
    viewFields: GH_PR_VIEW_FIELDS,
    mapView: (view, at) => mapGhPrView(view as never, at),
    sameStatus: samePrStatus,
    nextPoll: (outcome, failures, now, config, random) =>
      nextPrPoll(outcome as never, failures, now, config as never, random),
    classify: classifyGhFailure,
  },
}

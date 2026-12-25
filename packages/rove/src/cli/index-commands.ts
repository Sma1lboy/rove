export type CommandHandler = (args: string[]) => Promise<void>

const ACTIVITY_HOOK_DEADLINE_MS = 5_000

export const DYNAMIC_COMMANDS = new Map<string, CommandHandler>([
  [
    "_acp-bridge",
    async (args) => {
      const { runAcpBridgeSubcommand } = await import("@sma1lboy/rove-core/engine/adapters/acp-local/bridge-runner.ts")
      await runAcpBridgeSubcommand(args)
    },
  ],
  [
    "_bot-group-reply",
    async (args) => {
      const { runGroupReply } = await import("@sma1lboy/rove-core/engine/headless/group-reply.ts")
      await runGroupReply(args)
    },
  ],
  [
    "_headless",
    async (args) => {
      const { runHeadlessSubcommand } = await import("@sma1lboy/rove-core/engine/headless/host.ts")
      await runHeadlessSubcommand(args)
    },
  ],
  [
    "_claude-sdk",
    async (args) => {
      const { runHeadlessSubcommand } = await import("@sma1lboy/rove-core/engine/headless/host.ts")
      await runHeadlessSubcommand(["claude", ...args])
    },
  ],
  [
    "_tmux-shim",
    async (args) => {
      const { runTmuxShim } = await import("@sma1lboy/rove-api/cli/tmux-shim/run.ts")
      const write = (stream: NodeJS.WriteStream) => (text: string) => void stream.write(text)
      process.exit(
        await runTmuxShim(args, { env: process.env, out: write(process.stdout), err: write(process.stderr) }),
      )
    },
  ],
  [
    "_workflow-worker",
    async () => {
      const { runWorkflowWorker } = await import("@sma1lboy/rove-daemon/daemon/workflow/worker.ts")
      runWorkflowWorker()
    },
  ],
  [
    "_trust-claude-worktree",
    async (args) => {
      const { trustClaudeWorktree } = await import("../engine/claude-code-local/trust.ts")
      const exact = args[0] === "--exact"
      for (const path of exact ? args.slice(1) : args) {
        try {
          trustClaudeWorktree(path, undefined, { exact })
        } catch {}
      }
    },
  ],
  [
    "completions",
    async (args) => {
      const { runCompletionsSubcommand } = await import("./commands/completions-cmd.ts")
      await runCompletionsSubcommand(args)
    },
  ],
  [
    "export",
    async (args) => {
      const { runExportSubcommand } = await import("./commands/export-cmd.ts")
      await runExportSubcommand(args)
    },
  ],
  [
    "repo",
    async (args) => {
      const { runRepoSubcommand } = await import("./commands/repo-cmd.ts")
      await runRepoSubcommand(args)
    },
  ],
  [
    "api",
    async (args) => {
      const { runApiSubcommand } = await import("@sma1lboy/rove-api/cli/api-cmd.ts")
      await runApiSubcommand(args)
    },
  ],
  [
    "update",
    async (args) => {
      const { runUpdateSubcommand } = await import("./commands/update.ts")
      await runUpdateSubcommand(args)
    },
  ],
  [
    "theme",
    async (args) => {
      const { runThemeSubcommand } = await import("./theme.ts")
      await runThemeSubcommand(args)
    },
  ],
  [
    "feedback",
    async (args) => {
      const { runFeedbackSubcommand } = await import("./commands/feedback-cmd.ts")
      await runFeedbackSubcommand(args)
    },
  ],
  [
    "daemon",
    async (args) => {
      const { runDaemonSubcommand } = await import("./daemon/daemon-cmd.ts")
      await runDaemonSubcommand(args)
    },
  ],
  [
    "gateway",
    async (args) => {
      const { runGatewaySubcommand } = await import("./commands/gateway-cmd.ts")
      await runGatewaySubcommand(args)
    },
  ],
  [
    "mcp",
    async (args) => {
      const { runMcpSubcommand } = await import("./commands/mcp-cmd.ts")
      await runMcpSubcommand(args)
    },
  ],
  [
    "machine",
    async (args) => {
      const { runMachineSubcommand } = await import("./machine/machine-cmd.ts")
      await runMachineSubcommand(args)
    },
  ],
  [
    "weixin",
    async (args) => {
      const { runConnectorCli } = await import("../connectors/registry.ts")
      await runConnectorCli("weixin", args)
    },
  ],
  [
    "lark",
    async (args) => {
      const { runConnectorCli } = await import("../connectors/registry.ts")
      await runConnectorCli("lark", args)
    },
  ],
  [
    "inbox",
    async (args) => {
      const { runInboxSubcommand } = await import("./commands/inbox-cmd.ts")
      await runInboxSubcommand(args)
    },
  ],
  [
    "bot",
    async (args) => {
      const { runBotSubcommand } = await import("./commands/bot-cmd.ts")
      await runBotSubcommand(args)
    },
  ],
  [
    "doctor",
    async (args) => {
      const { runDoctorSubcommand } = await import("./doctor/doctor-cmd.ts")
      await runDoctorSubcommand(args)
    },
  ],
  [
    "config",
    async (args) => {
      const { runConfigSubcommand } = await import("./commands/config-cmd.ts")
      await runConfigSubcommand(args)
    },
  ],
  [
    "reset",
    async (args) => {
      const { runResetSubcommand } = await import("./commands/reset-cmd.ts")
      await runResetSubcommand(args)
    },
  ],
  [
    "pty-host",
    async (args) => {
      const { runPtyHostSubcommand } = await import("./pty-host-cmd.ts")
      await runPtyHostSubcommand(args)
    },
  ],
  [
    "skill",
    async (args) => {
      const { runSkillSubcommand } = await import("./commands/skill-cmd.ts")
      await runSkillSubcommand(args)
    },
  ],
  [
    "mod",
    async (args) => {
      const { runModSubcommand } = await import("./mod/mod-cmd.ts")
      await runModSubcommand(args)
    },
  ],
  [
    "web",
    async (args) => {
      const { runWebSubcommand } = await import("./web-cmd.ts")
      await runWebSubcommand(args)
    },
  ],
  [
    "remote-workspace",
    async (args) => {
      const { runRemoteWorkspaceSubcommand } = await import("./machine/remote-workspace-cmd.ts")
      await runRemoteWorkspaceSubcommand(args)
    },
  ],
  [
    "hook",
    async (args) => {
      const [{ runHookSubcommand }, { isEngineActivityKind }] = await Promise.all([
        import("@sma1lboy/rove-api/cli/hook-cmd.ts"),
        import("@sma1lboy/rove-core/engine/hooks/hook-events.ts"),
      ])
      const reportsActivity = args[0] !== undefined && isEngineActivityKind(args[0])
      if (reportsActivity) setTimeout(() => process.exit(0), ACTIVITY_HOOK_DEADLINE_MS)
      await runHookSubcommand(args)
      if (reportsActivity) process.exit(0)
    },
  ],
])

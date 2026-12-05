import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { argvHasFlag, bypassFlag } from "@sma1lboy/rove-core/lib/argv.ts"
import { roveCliInvocation } from "@sma1lboy/rove-core/lib/invocation.ts"
import type { BuiltinVendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import {
  detectBobAccount,
  detectClaudeAccount,
  detectCodexAccount,
  detectCopilotAccount,
  detectKimiAccount,
} from "./account-detect.ts"
import { BOB_SCREEN_MANIFEST } from "./bob-local/screen.ts"
import { trustBobWorktree } from "./bob-local/trust.ts"
import { claudeCapabilities, claudeIdentity } from "./claude-code-local/capabilities.ts"
import { ClaudeHookAdapter } from "./claude-code-local/hook-adapter.ts"
import { isRovePluginEnabled } from "./claude-code-local/plugin-migration.ts"
import { fetchClaudeQuotaUsage } from "./claude-code-local/quota.ts"
import { claudeRemoteNotes, claudeRemoteWorkspaceArgv } from "./claude-code-local/remote-workspace.ts"
import { readClaudeTurns } from "./claude-code-local/turns.ts"
import { codexCapabilities, codexIdentity } from "./codex-local/capabilities.ts"
import { CodexHookAdapter } from "./codex-local/hook-adapter.ts"
import { fetchCodexQuotaUsage } from "./codex-local/quota.ts"
import { codexSessionIdFromTitle } from "./codex-local/terminal-title.ts"
import { trustCodexWorktree } from "./codex-local/trust.ts"
import { readCodexTurns } from "./codex-local/turns.ts"
import { CopilotHookAdapter } from "./copilot-local/hook-adapter.ts"
import { COPILOT_SCREEN_MANIFEST } from "./copilot-local/screen.ts"
import { trustCopilotWorktree } from "./copilot-local/trust.ts"
import { BOB_ICON, CLAUDE_ICON, CODEX_ICON, COPILOT_ICON, KIMI_ICON, OMP_ICON, PI_ICON } from "./engine-icons.ts"
import {
  bobHistoryReader,
  claudeHistoryReader,
  codexHistoryReader,
  copilotHistoryReader,
  kimiHistoryReader,
  ompHistoryReader,
  piHistoryReader,
} from "./history-readers.ts"
import { NoopHookAdapter } from "./hook-adapter.ts"
import { KimiHookAdapter } from "./kimi-local/hook-adapter.ts"
import { KIMI_SCREEN_MANIFEST } from "./kimi-local/screen.ts"
import { trustKimiWorktree } from "./kimi-local/trust.ts"
import {
  CLAUDE_MODELS,
  CODEX_MODELS,
  isClaudeFamilyModel,
  isOpenAiFamilyModel,
  listOmpModels,
  listPiModels,
} from "./model-lists.ts"
import { ompCapabilities, ompIdentity, piCapabilities, piIdentity } from "./pi-local/capabilities.ts"
import { PiFamilyHookAdapter } from "./pi-local/hook-adapter.ts"
import { OMP_SCREEN_MANIFEST, PI_SCREEN_MANIFEST } from "./pi-local/screen.ts"
import {
  OMP_ATTENTION_PREFIXES,
  OMP_STATUS_PREFIXES,
  OMP_WORKING_PREFIXES,
  PI_STATUS_PREFIXES,
} from "./pi-local/terminal-title.ts"
import { trustPiWorktree } from "./pi-local/trust.ts"
import type { EngineRegistryEntry } from "./registry.ts"
import { ClaudeTurnDetector, CodexTurnDetector, UnknownTurnDetector } from "./turn-detector.ts"
import { bobHome, skillsDirUnder, vendorAgentDir, vendorConfigHome } from "./vendor-home.ts"

export const BUILTIN_ENGINES: Record<BuiltinVendorId, EngineRegistryEntry> = {
  claude: {
    vendor: "claude",
    builtin: true,
    displayName: claudeIdentity.shortName,
    icon: CLAUDE_ICON,
    defaultCommand: ["claude"],
    listModels: async () => CLAUDE_MODELS,
    modelArgv: (base, model) => [...base, "--model", model],
    addDirArgv: (base, dirs) => [...base, ...dirs.map((dir) => `--add-dir=${dir}`)],
    remoteWorkspace: { argv: claudeRemoteWorkspaceArgv, notes: { file: "CLAUDE.md", text: claudeRemoteNotes } },
    effortLevels: ["low", "medium", "high", "xhigh", "max"],
    effortArgv: (base, level) => [...base, "--effort", level],
    permissionBypass: {
      argv: (argv) =>
        argvHasFlag(argv, "--settings")
          ? [...argv, "--dangerously-skip-permissions"]
          : [...argv, "--dangerously-skip-permissions", "--settings", '{"skipDangerousModePermissionPrompt":true}'],
      present: ["--dangerously-skip-permissions", "--allow-dangerously-skip-permissions", "--permission-mode"],
    },
    foreignModel: isOpenAiFamilyModel,
    gatewayEnv: ({ baseUrl, token }) => ({ ANTHROPIC_BASE_URL: baseUrl, ANTHROPIC_API_KEY: token }),
    profileConfig: {
      configDirEnvVar: "CLAUDE_CONFIG_DIR",
      defaultSourceDir: (deps) => vendorConfigHome("claude", deps),
      sharedSubdirs: ["skills", "plugins"],
      mergeJsonFiles: ["settings.json"],
    },
    history: claudeHistoryReader,
    detectAccount: (deps) => detectClaudeAccount(deps),
    versionArgs: ["--version"],
    createHookAdapter: () => new ClaudeHookAdapter(),
    skillsDir: () => (isRovePluginEnabled() ? null : skillsDirUnder(vendorConfigHome("claude"))),
    createTurnDetector: () => new ClaudeTurnDetector(),
    capabilities: claudeCapabilities,
    identity: claudeIdentity,
    trustWorktreeArgv: (paths) => [...roveCliInvocation({ sameInstall: true }), "_trust-claude-worktree", ...paths],
    terminalTitle: {
      ownsStatus: true,
      statusPrefixes: ["✳", "⠂", "⠐", "◐", "◑"],
      workingPrefixes: ["⠂", "⠐", "◐", "◑"],
    },
    sessionIdentity: {
      pinFlag: "--session-id",
      sessionControlFlags: ["--session-id", "--resume", "-r", "--continue", "-c", "--from-pr"],
      resumeArgv: (base, id) => [...base, "--resume", id],
      forkArgv: (base, sourceId, newId) => {
        const forked = [...base, "--resume", sourceId, "--fork-session"]
        return newId ? [...forked, "--session-id", newId] : forked
      },
    },
    quotaUsage: () => fetchClaudeQuotaUsage(),
    readTurns: readClaudeTurns,
  },
  codex: {
    vendor: "codex",
    builtin: true,
    displayName: codexIdentity.shortName,
    icon: CODEX_ICON,
    defaultCommand: ["codex"],
    effortLevels: ["none", "low", "medium", "high", "xhigh", "max"],
    effortArgv: (base, level) => [...base, "-c", `model_reasoning_effort=${level}`],
    listModels: async () => CODEX_MODELS,
    modelArgv: (base, model) => [...base, "--model", model],
    addDirArgv: (base, dirs) => [...base, ...dirs.map((dir) => `--add-dir=${dir}`)],
    permissionBypass: bypassFlag(
      "--dangerously-bypass-approvals-and-sandbox",
      "--yolo",
      "--full-auto",
      "-a",
      "--ask-for-approval",
      "-s",
      "--sandbox",
    ),
    hostedStartArgv: (argv) => {
      for (let i = 1; i < argv.length; i++) {
        const arg = argv[i]
        if (arg === "--") break
        const config =
          arg === "-c" || arg === "--config"
            ? argv[++i]
            : arg.startsWith("--config=")
              ? arg.slice("--config=".length)
              : arg.startsWith("-c")
                ? arg.slice(2).replace(/^=/, "")
                : undefined
        if (config && /^\s*check_for_update_on_startup\s*=/.test(config)) return argv
      }
      return [...argv, "-c", "check_for_update_on_startup=false"]
    },
    foreignModel: isClaudeFamilyModel,
    gatewayEnv: ({ baseUrl, token }) => ({ OPENAI_BASE_URL: `${baseUrl}/v1`, OPENAI_API_KEY: token }),
    profileConfig: {
      configDirEnvVar: "CODEX_HOME",
      defaultSourceDir: (deps) => vendorConfigHome("codex", deps),
      sharedSubdirs: ["skills"],
      mergeJsonFiles: ["hooks.json"],
    },
    errorLine: /^\s*■\s+\S/,
    history: codexHistoryReader,

    detectAccount: (deps) => detectCodexAccount(deps),
    versionArgs: ["--version"],
    createHookAdapter: () => new CodexHookAdapter(),
    skillsDir: () => skillsDirUnder(vendorConfigHome("codex")),
    createTurnDetector: () => new CodexTurnDetector(),
    capabilities: codexCapabilities,
    identity: codexIdentity,
    trustWorktree: trustCodexWorktree,
    readTurns: readCodexTurns,
    terminalTitle: {
      ownsStatus: true,
      launchArgs: ["-c", 'tui.terminal_title=["activity","thread-title"]'],
      statusPrefixes: ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"],
      workingPrefixes: ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"],
      sessionIdFromTitle: codexSessionIdFromTitle,
    },
    sessionIdentity: {
      resumeArgv: (base, id) => {
        const [bin, ...rest] = base
        return bin ? [bin, "resume", ...rest, id] : base
      },
      forkArgv: (base, sourceId) => {
        const [bin, ...rest] = base
        return bin ? [bin, "fork", ...rest, sourceId] : null
      },
    },
    quotaUsage: () => fetchCodexQuotaUsage(),
  },
  bob: {
    vendor: "bob",
    builtin: true,
    displayName: "IBM Bob",
    icon: BOB_ICON,
    defaultCommand: ["bob", "chat", "--trust"],
    firstMessageDelivery: "paste",
    history: bobHistoryReader,
    detectAccount: (deps) => detectBobAccount(deps),
    trustWorktree: trustBobWorktree,
    createHookAdapter: () => new NoopHookAdapter("bob"),
    skillsDir: () => skillsDirUnder(bobHome()),
    createTurnDetector: () => new UnknownTurnDetector("bob"),
    screenManifest: BOB_SCREEN_MANIFEST,
  },
  copilot: {
    vendor: "copilot",
    builtin: true,
    displayName: "Copilot",
    icon: COPILOT_ICON,
    defaultCommand: ["copilot"],
    firstMessageArgv: (argv, text) => [...argv, "-i", text],
    history: copilotHistoryReader,
    detectAccount: (deps) => detectCopilotAccount(deps),
    versionArgs: ["--version"],
    createHookAdapter: () => new CopilotHookAdapter(),
    skillsDir: () => skillsDirUnder(vendorConfigHome("copilot")),
    profileConfig: {
      configDirEnvVar: "COPILOT_HOME",
      defaultSourceDir: (deps) => vendorConfigHome("copilot", deps),
      sharedSubdirs: ["skills"],
    },
    createTurnDetector: () => new UnknownTurnDetector("copilot"),
    trustWorktree: trustCopilotWorktree,
    screenManifest: COPILOT_SCREEN_MANIFEST,
  },
  kimi: {
    vendor: "kimi",
    builtin: true,
    displayName: "Kimi",
    icon: KIMI_ICON,
    defaultCommand: ["kimi"],
    firstMessageDelivery: "paste",
    processNames: ["kimi-co", "kimi-code"],
    modelArgv: (base, model) => [...base, "--model", model],
    trustWorktree: trustKimiWorktree,
    history: kimiHistoryReader,
    detectAccount: (deps) => detectKimiAccount(deps),
    createHookAdapter: () => new KimiHookAdapter(),
    skillsDir: () => (existsSync(vendorConfigHome("kimi")) ? join(homedir(), ".agents", "skills") : null),
    profileConfig: {
      configDirEnvVar: "KIMI_CODE_HOME",
      defaultSourceDir: (deps) => vendorConfigHome("kimi", deps),
    },
    createTurnDetector: () => new UnknownTurnDetector("kimi"),
    sessionIdentity: {
      sessionControlFlags: ["-S", "--session", "-c", "--continue"],
      resumeArgv: (base, id) => [...base, "-S", id],
    },
    screenManifest: KIMI_SCREEN_MANIFEST,
  },
  pi: {
    vendor: "pi",
    builtin: true,
    displayName: piIdentity.shortName,
    icon: PI_ICON,
    defaultCommand: ["pi"],
    effortLevels: ["off", "minimal", "low", "medium", "high", "xhigh", "max"],
    effortArgv: (base, level) => [...base, "--thinking", level],
    listModels: listPiModels,
    modelArgv: (base, model) => [...base, "--model", model],
    history: piHistoryReader,
    createHookAdapter: () => new PiFamilyHookAdapter("pi"),
    skillsDir: () => skillsDirUnder(vendorAgentDir("pi")),
    profileConfig: {
      configDirEnvVar: "PI_CODING_AGENT_DIR",
      defaultSourceDir: (deps) => vendorAgentDir("pi", deps),
      sharedSubdirs: ["skills"],
    },
    createTurnDetector: () => new UnknownTurnDetector("pi"),
    capabilities: piCapabilities,
    identity: piIdentity,
    trustWorktree: trustPiWorktree,
    terminalTitle: {
      ownsStatus: false,
      statusPrefixes: PI_STATUS_PREFIXES,
    },
    sessionIdentity: {
      pinFlag: "--session-id",
      sessionControlFlags: ["--session-id", "--session", "-c", "--continue", "-r", "--resume", "--fork"],
      resumeArgv: (base, id) => [...base, "--session", id],
      forkArgv: (base, sourceId) => [...base, "--fork", sourceId],
    },
    screenManifest: PI_SCREEN_MANIFEST,
  },
  omp: {
    vendor: "omp",
    builtin: true,
    displayName: ompIdentity.shortName,
    icon: OMP_ICON,
    defaultCommand: ["omp"],
    effortLevels: ["off", "minimal", "low", "medium", "high", "xhigh", "max"],
    effortArgv: (base, level) => [...base, "--thinking", level],
    listModels: listOmpModels,
    modelArgv: (base, model) => [...base, `--model=${model}`],
    history: ompHistoryReader,
    createHookAdapter: () => new PiFamilyHookAdapter("omp"),
    profileConfig: {
      configDirEnvVar: "PI_CODING_AGENT_DIR",
      defaultSourceDir: (deps) => vendorAgentDir("omp", deps),
    },
    createTurnDetector: () => new UnknownTurnDetector("omp"),
    capabilities: ompCapabilities,
    identity: ompIdentity,
    terminalTitle: {
      ownsStatus: true,
      statusPrefixes: OMP_STATUS_PREFIXES,
      workingPrefixes: OMP_WORKING_PREFIXES,
      attentionPrefixes: OMP_ATTENTION_PREFIXES,
    },
    sessionIdentity: {
      sessionControlFlags: ["-c", "--continue", "-r", "--resume"],
      resumeArgv: (base, id) => [...base, "-r", id],
    },
    screenManifest: OMP_SCREEN_MANIFEST,
  },
}

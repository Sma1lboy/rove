import { roveCliInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
import { argvHasFlag, bypassFlag } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import type { RemoteNotesFile } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import type { EngineCapabilities } from "@sma1lboy/rove-core/types/engine.ts"
import {
  BUILTIN_VENDORS,
  type BuiltinVendorId,
  type VendorId,
  isBuiltinVendor,
} from "@sma1lboy/rove-core/types/vendor.ts"
import { ACP_ENGINE_SPEC, ACP_PROTOCOL } from "../adapters/acp-local/adapter.ts"
import { BOB_SCREEN_MANIFEST } from "../adapters/bob-local/screen.ts"
import { trustBobWorktree } from "../adapters/bob-local/trust.ts"
import { claudeCapabilities, claudeIdentity } from "../adapters/claude-code-local/capabilities.ts"
import { skipClaudeFirstScreens } from "../adapters/claude-code-local/onboarding.ts"
import {
  CLAUDE_SKIP_PROMPT_SETTINGS,
  claudeRemoteNotes,
  claudeRemoteWorkspaceArgv,
} from "../adapters/claude-code-local/remote-workspace.ts"
import { codexCapabilities, codexIdentity } from "../adapters/codex-local/capabilities.ts"
import { CODEX_ATTENTION_PREFIXES, codexSessionIdFromTitle } from "../adapters/codex-local/terminal-title.ts"
import { trustCodexWorktree } from "../adapters/codex-local/trust.ts"
import { COPILOT_SCREEN_MANIFEST } from "../adapters/copilot-local/screen.ts"
import { trustCopilotWorktree } from "../adapters/copilot-local/trust.ts"
import { KIMI_SCREEN_MANIFEST } from "../adapters/kimi-local/screen.ts"
import { trustKimiWorktree } from "../adapters/kimi-local/trust.ts"
import { ompCapabilities, ompIdentity, piCapabilities, piIdentity } from "../adapters/pi-local/capabilities.ts"
import { OMP_SCREEN_MANIFEST, PI_SCREEN_MANIFEST } from "../adapters/pi-local/screen.ts"
import {
  OMP_ATTENTION_PREFIXES,
  OMP_STATUS_PREFIXES,
  OMP_WORKING_PREFIXES,
  PI_STATUS_PREFIXES,
} from "../adapters/pi-local/terminal-title.ts"
import { trustPiWorktree } from "../adapters/pi-local/trust.ts"
import { HEADLESS_MODES, HEADLESS_SUBCOMMAND } from "../headless/live.ts"
import { CONTRIB_ENGINE_IDS, modEngineIds, modEngineMap } from "../routing/mod-engine-ids.ts"
import {
  CLAUDE_MODELS,
  isClaudeFamilyModel,
  isOpenAiFamilyModel,
  listCodexModels,
  listOmpModels,
  listPiModels,
} from "../routing/model-lists.ts"
import { CONTRIB_ENGINE_SPECS, type ContribEngineSpec } from "./contrib-engine-specs.ts"
import type { EngineRegistryEntry } from "./registry.ts"
import { vendorAgentDir, vendorConfigHome } from "./vendor-home.ts"

export type EngineAdapterKey =
  | "icon"
  | "history"
  | "detectAccount"
  | "createHookAdapter"
  | "skillsDir"
  | "createTurnDetector"
  | "quotaUsage"
  | "readTurns"
  | "usageLog"

export { CONTRIB_ENGINE_SPECS, type ContribEngineSpec }

export type EngineSpec = Omit<EngineRegistryEntry, EngineAdapterKey>

function codexVerbArgv(base: readonly string[], verb: string, id: string): readonly string[] {
  const at = base.findIndex((word) => word === HEADLESS_SUBCOMMAND)
  const bin = at >= 0 ? at + 2 : 1
  return [...base.slice(0, bin), verb, ...base.slice(bin), id]
}

export const BUILTIN_ENGINE_SPECS: Record<BuiltinVendorId, EngineSpec> = {
  claude: {
    vendor: "claude",
    builtin: true,
    displayName: claudeIdentity.shortName,
    defaultCommand: ["claude"],
    install: {
      posix: "curl -fsSL https://claude.ai/install.sh | bash",
      windows: 'powershell -ExecutionPolicy ByPass -c "irm https://claude.ai/install.ps1 | iex"',
      npm: "@anthropic-ai/claude-code",
    },
    loginCommand: "claude auth login",
    afterSignIn: skipClaudeFirstScreens,
    updateCommand: "claude update",
    setupScreen: /Let'sgetstarted\.|Selectloginmethod|Pastecodehereifprompted|Trustthisfolder\?/,
    trustScreen: /Trustthisfolder\?/,
    startFailures: {
      signIn: /^(Not logged in|Invalid API key|Login expired|Please run \/login)\b/,
      outdated: /^It looks like your version of Claude Code \(.*\) needs an update/,
      usageLimit: /^You've hit your [\w ]*limit\b|^Credit balance is too low\b/,
      badCommand: /^error: (unknown option|option .* argument)/,
    },
    listModels: async () => CLAUDE_MODELS,
    defaultModel: "default",
    modelArgv: (base, model) => [...base, "--model", model],
    addDirArgv: (base, dirs) => [...base, ...dirs.map((dir) => `--add-dir=${dir}`)],
    remoteWorkspace: { argv: claudeRemoteWorkspaceArgv, notes: { file: "CLAUDE.md", text: claudeRemoteNotes } },
    effortLevels: ["low", "medium", "high", "xhigh", "max"],
    effortArgv: (base, level) => [...base, "--effort", level],
    permissionBypass: {
      argv: (argv) =>
        argvHasFlag(argv, "--settings")
          ? [...argv, "--dangerously-skip-permissions"]
          : [...argv, "--dangerously-skip-permissions", "--settings", CLAUDE_SKIP_PROMPT_SETTINGS],
      present: ["--dangerously-skip-permissions", "--allow-dangerously-skip-permissions", "--permission-mode"],
    },
    foreignModel: isOpenAiFamilyModel,
    gatewayEnv: ({ baseUrl, token }) => ({ ANTHROPIC_BASE_URL: baseUrl, ANTHROPIC_API_KEY: token }),
    profileConfig: {
      configDirEnvVar: "CLAUDE_CONFIG_DIR",
      defaultSourceDir: (deps) => vendorConfigHome("claude", deps),
      sharedSubdirs: ["skills", "plugins"],
      mergeJsonFiles: ["settings.json"],
      settingsFile: "settings.json",
    },
    versionArgs: ["--version"],
    capabilities: claudeCapabilities,
    identity: claudeIdentity,
    headless:
      typeof ROVE_HEADLESS_TARGET === "undefined" || ROVE_HEADLESS_TARGET === "claude"
        ? {
            modes: HEADLESS_MODES,
            effort: "restart",
            load: () => import("../adapters/claude-code-local/headless.ts").then((m) => m.runClaudeHeadless),
          }
        : undefined,
    trustWorktreeArgv: (paths, opts) => [
      ...roveCliInvocation({ sameInstall: true }),
      "_trust-claude-worktree",
      ...(opts?.exact ? ["--exact"] : []),
      ...paths,
    ],
    terminalTitle: {
      ownsStatus: true,
      statusPrefixes: ["✳", "⠂", "⠐", "◐", "◑"],
      workingPrefixes: ["⠂", "⠐", "◐", "◑"],
    },
    promptScreen: { rules: [{ state: "blocked", bottomLines: 3, all: ["esc to cancel"] }] },
    programStatus: { app: "claude-code", turnOverWhileWorking: /^\d+ [\w ,]+ still running$/ },
    sessionIdentity: {
      pinFlag: "--session-id",
      unknownSession: /No conversation found with session ID/,
      sessionControlFlags: ["--session-id", "--resume", "-r", "--continue", "-c", "--from-pr"],
      resumeArgv: (base, id) => [...base, "--resume", id],
      forkArgv: (base, sourceId, newId) => {
        const forked = [...base, "--resume", sourceId, "--fork-session"]
        return newId ? [...forked, "--session-id", newId] : forked
      },
    },
  },
  codex: {
    vendor: "codex",
    builtin: true,
    displayName: codexIdentity.shortName,
    defaultCommand: ["codex"],
    install: {
      posix: "curl -fsSL https://chatgpt.com/codex/install.sh | sh",
      windows: 'powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"',
      npm: "@openai/codex",
    },
    loginCommand: "codex login",
    startFailures: {
      signIn:
        /^(Error: |unexpected status 401 Unauthorized: )?(Not logged in\b|Your .*\bPlease log out and sign in again\b)/,
      usageLimit: /^(Error: )?You['’]ve hit your usage limit\b/,
      badCommand: /^error: (unexpected argument|invalid value|a value is required)/,
    },
    effortLevels: ["low", "medium", "high", "xhigh", "max", "ultra", "persistent"],
    effortArgv: (base, level) => [...base, "-c", `model_reasoning_effort=${level}`],
    listModels: listCodexModels,
    modelArgv: (base, model) => [...base, "--model", model],
    ownPinArg: /^(-m|(-c=?|--config=)?model(_reasoning_effort)?\s*=)/,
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
      settingsFile: "config.toml",
    },
    errorLine: /^\s*■\s+\S/,
    trustWorktree: trustCodexWorktree,
    versionArgs: ["--version"],
    capabilities: codexCapabilities,
    identity: codexIdentity,
    terminalTitle: {
      ownsStatus: true,
      launchArgs: ["-c", 'tui.terminal_title=["activity","thread-title"]'],
      statusPrefixes: ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏", ...CODEX_ATTENTION_PREFIXES],
      workingPrefixes: ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"],
      attentionPrefixes: CODEX_ATTENTION_PREFIXES,
      sessionIdFromTitle: codexSessionIdFromTitle,
    },
    sessionIdentity: {
      resumeArgv: (base, id) => (base.length > 0 ? codexVerbArgv(base, "resume", id) : base),
      forkArgv: (base, sourceId) => (base.length > 0 ? codexVerbArgv(base, "fork", sourceId) : null),
    },
    headless:
      typeof ROVE_HEADLESS_TARGET === "undefined" || ROVE_HEADLESS_TARGET === "codex"
        ? {
            modes: ["default", "auto", "bypassPermissions"],
            effort: "live",
            load: () => import("../adapters/codex-local/headless.ts").then((m) => m.runCodexHeadless),
          }
        : undefined,
  },
  bob: {
    vendor: "bob",
    builtin: true,
    displayName: "IBM Bob",
    defaultCommand: ["bob", "chat", "--trust"],
    install: { npm: "@ibm/bob" },
    firstMessageArgv: (argv, text) => [...argv, "--", text],
    trustWorktree: trustBobWorktree,
    screenManifest: BOB_SCREEN_MANIFEST,
  },
  copilot: {
    vendor: "copilot",
    builtin: true,
    displayName: "Copilot",
    defaultCommand: ["copilot"],
    install: {
      posix: "curl -fsSL https://gh.io/copilot-install | bash",
      windows: "winget install --silent --accept-source-agreements --accept-package-agreements GitHub.Copilot",
      npm: "@github/copilot",
    },
    firstMessageArgv: (argv, text) => [...argv, "-i", text],
    trustWorktree: trustCopilotWorktree,
    versionArgs: ["--version"],
    profileConfig: {
      configDirEnvVar: "COPILOT_HOME",
      defaultSourceDir: (deps) => vendorConfigHome("copilot", deps),
      sharedSubdirs: ["skills"],
    },
    screenManifest: COPILOT_SCREEN_MANIFEST,
  },
  kimi: {
    vendor: "kimi",
    builtin: true,
    displayName: "Kimi",
    defaultCommand: ["kimi"],
    install: {
      posix: "curl -fsSL https://code.kimi.com/kimi-code/install.sh | bash",
      windows: 'powershell -ExecutionPolicy ByPass -c "irm https://code.kimi.com/kimi-code/install.ps1 | iex"',
      npm: "@moonshot-ai/kimi-code",
    },
    firstMessageDelivery: "paste",
    processNames: ["kimi-co", "kimi-code"],
    trustWorktree: trustKimiWorktree,
    modelArgv: (base, model) => [...base, "--model", model],
    ownPinArg: /^-m/,
    profileConfig: {
      configDirEnvVar: "KIMI_CODE_HOME",
      defaultSourceDir: (deps) => vendorConfigHome("kimi", deps),
    },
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
    defaultCommand: ["pi"],
    install: {
      posix: "curl -fsSL https://pi.dev/install.sh | sh",
      windows: 'powershell -ExecutionPolicy ByPass -c "irm https://pi.dev/install.ps1 | iex"',
      npm: "@earendil-works/pi-coding-agent",
    },
    effortLevels: ["off", "minimal", "low", "medium", "high", "xhigh", "max"],
    effortArgv: (base, level) => [...base, "--thinking", level],
    listModels: listPiModels,
    trustWorktree: trustPiWorktree,
    modelArgv: (base, model) => [...base, "--model", model],
    profileConfig: {
      configDirEnvVar: "PI_CODING_AGENT_DIR",
      defaultSourceDir: (deps) => vendorAgentDir("pi", deps),
      sharedSubdirs: ["skills"],
    },
    capabilities: piCapabilities,
    identity: piIdentity,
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
    defaultCommand: ["omp"],
    install: {
      posix: "curl -fsSL https://omp.sh/install | sh",
      windows: 'powershell -ExecutionPolicy ByPass -c "irm https://omp.sh/install.ps1 | iex"',
      npm: "@oh-my-pi/pi-coding-agent",
    },
    effortLevels: ["off", "minimal", "low", "medium", "high", "xhigh", "max", "persistent", "auto"],
    effortArgv: (base, level) => [...base, "--thinking", level],
    listModels: listOmpModels,
    modelArgv: (base, model) => [...base, `--model=${model}`],
    addDirArgv: (base, dirs) => [...base, ...dirs.map((dir) => `--add-dir=${dir}`)],
    profileConfig: {
      configDirEnvVar: "PI_CODING_AGENT_DIR",
      defaultSourceDir: (deps) => vendorAgentDir("omp", deps),
    },
    capabilities: ompCapabilities,
    identity: ompIdentity,
    terminalTitle: {
      ownsStatus: true,
      statusPrefixes: OMP_STATUS_PREFIXES,
      workingPrefixes: OMP_WORKING_PREFIXES,
      attentionPrefixes: OMP_ATTENTION_PREFIXES,
    },
    sessionIdentity: {
      pinFlag: "--session-id",
      sessionControlFlags: ["--session-id", "-c", "--continue", "-r", "--resume", "--restore"],
      resumeArgv: (base, id) => [...base, "-r", id],
    },
    screenManifest: OMP_SCREEN_MANIFEST,
  },
}

const modEngines = modEngineMap as Map<string, ContribEngineSpec>

export function isContribEngine(id: string): boolean {
  return Object.hasOwn(CONTRIB_ENGINE_SPECS, id) || modEngines.has(id)
}

export function customEngineSpec(vendor: VendorId): EngineSpec {
  return { vendor, builtin: false, displayName: vendor, defaultCommand: [vendor] }
}

export function declaredContribFields(id: string): Partial<EngineRegistryEntry> | null {
  const spec = CONTRIB_ENGINE_SPECS[id] ?? modEngines.get(id)
  return spec ? Object.fromEntries(Object.entries(spec).filter(([, v]) => v !== undefined)) : null
}

export function engineSpec(vendor: VendorId): EngineSpec {
  if (isBuiltinVendor(vendor)) return BUILTIN_ENGINE_SPECS[vendor]
  if (vendor === ACP_PROTOCOL) return ACP_ENGINE_SPEC
  const base = customEngineSpec(vendor)
  const declared = declaredContribFields(vendor)
  return declared ? { ...base, ...declared } : base
}

export function remoteNotesFiles(): readonly RemoteNotesFile[] {
  return BUILTIN_VENDORS.flatMap((id) => BUILTIN_ENGINE_SPECS[id].remoteWorkspace?.notes ?? [])
}

export function identifiableEngineIds(): readonly VendorId[] {
  return [...BUILTIN_VENDORS, ...CONTRIB_ENGINE_IDS, ...modEngineIds()]
}

export function getCapabilities(vendor: VendorId): EngineCapabilities | undefined {
  return engineSpec(vendor).capabilities
}

export function vendorsWithEffortLevels(): readonly VendorId[] {
  return identifiableEngineIds().filter((id) => (engineSpec(id).effortLevels?.length ?? 0) > 0)
}

const EFFORT_RANK: Readonly<Record<string, number>> = {
  off: 0,
  none: 0,
  minimal: 1,
  low: 2,
  medium: 3,
  high: 4,
  xhigh: 5,
  max: 6,
  ultra: 7,
}

export function nearestEffort(vendor: VendorId, level: string | undefined): string | undefined {
  const want = level?.trim()
  const levels = engineSpec(vendor).effortLevels ?? []
  if (!want || levels.length === 0) return undefined
  if (levels.includes(want)) return want
  const rank = EFFORT_RANK[want]
  if (rank === undefined) return undefined
  let best: string | undefined
  for (const candidate of levels) {
    const at = EFFORT_RANK[candidate]
    if (at === undefined) continue
    if (best === undefined || Math.abs(at - rank) < Math.abs((EFFORT_RANK[best] ?? 0) - rank)) best = candidate
  }
  return best
}

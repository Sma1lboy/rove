import { argvHasFlag, bypassFlag } from "@sma1lboy/rove-core/lib/argv.ts"
import { roveCliInvocation } from "@sma1lboy/rove-core/lib/invocation.ts"
import type { RemoteNotesFile } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import type { EngineCapabilities } from "@sma1lboy/rove-core/types/engine.ts"
import {
  BUILTIN_VENDORS,
  type BuiltinVendorId,
  type VendorId,
  isBuiltinVendor,
} from "@sma1lboy/rove-core/types/vendor.ts"
import { ACP_ENGINE_SPEC, ACP_PROTOCOL } from "./acp-local/adapter.ts"
import { antigravityCapabilities } from "./antigravity-local/capabilities.ts"
import { trustAntigravityWorktree } from "./antigravity-local/trust.ts"
import { BOB_SCREEN_MANIFEST } from "./bob-local/screen.ts"
import { trustBobWorktree } from "./bob-local/trust.ts"
import { claudeCapabilities, claudeIdentity } from "./claude-code-local/capabilities.ts"
import { claudeRemoteNotes, claudeRemoteWorkspaceArgv } from "./claude-code-local/remote-workspace.ts"
import { codexCapabilities, codexIdentity } from "./codex-local/capabilities.ts"
import { codexSessionIdFromTitle } from "./codex-local/terminal-title.ts"
import { trustCodexWorktree } from "./codex-local/trust.ts"
import {
  AMP,
  ANTIGRAVITY,
  CLINE,
  CODEBUDDY,
  CURSOR,
  DEVIN,
  DROID,
  GEMINI,
  GROK,
  HERMES,
  KILO,
  KIRO,
  MAKI,
  MASTRACODE,
  OPENCODE,
  QODERCLI,
} from "./contrib-screen-manifests.ts"
import { COPILOT_SCREEN_MANIFEST } from "./copilot-local/screen.ts"
import { trustCopilotWorktree } from "./copilot-local/trust.ts"
import { HEADLESS_MODES, HEADLESS_SUBCOMMAND } from "./headless/live.ts"
import { KIMI_SCREEN_MANIFEST } from "./kimi-local/screen.ts"
import { trustKimiWorktree } from "./kimi-local/trust.ts"
import { CONTRIB_ENGINE_IDS, modEngineIds, modEngineMap } from "./mod-engine-ids.ts"
import {
  CLAUDE_MODELS,
  CODEX_MODELS,
  isClaudeFamilyModel,
  isOpenAiFamilyModel,
  listModelLines,
  listOmpModels,
  listPiModels,
} from "./model-lists.ts"
import { ompCapabilities, ompIdentity, piCapabilities, piIdentity } from "./pi-local/capabilities.ts"
import { OMP_SCREEN_MANIFEST, PI_SCREEN_MANIFEST } from "./pi-local/screen.ts"
import {
  OMP_ATTENTION_PREFIXES,
  OMP_STATUS_PREFIXES,
  OMP_WORKING_PREFIXES,
  PI_STATUS_PREFIXES,
} from "./pi-local/terminal-title.ts"
import { trustPiWorktree } from "./pi-local/trust.ts"
import type { EngineRegistryEntry } from "./registry.ts"
import type { EngineScreenManifest } from "./screen-state.ts"
import { stripStatusPrefix, titleIsPlaceholder, titleSessionId, titleTurnHint } from "./terminal-title.ts"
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

export type EngineSpec = Omit<EngineRegistryEntry, EngineAdapterKey>

export type ContribEngineSpec = Pick<EngineRegistryEntry, "displayName" | "defaultCommand"> & {
  readonly screenManifest: EngineScreenManifest
} & Partial<Omit<EngineRegistryEntry, "vendor" | "builtin" | "displayName" | "defaultCommand" | "screenManifest">>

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
    installCommand: "npm install -g @anthropic-ai/claude-code",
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
    versionArgs: ["--version"],
    capabilities: claudeCapabilities,
    identity: claudeIdentity,
    headless: {
      modes: HEADLESS_MODES,
      load: () => import("./claude-code-local/headless.ts").then((m) => m.runClaudeHeadless),
    },
    trustWorktreeArgv: (paths) => [...roveCliInvocation({ sameInstall: true }), "_trust-claude-worktree", ...paths],
    terminalTitle: {
      ownsStatus: true,
      statusPrefixes: ["✳", "⠂", "⠐", "◐", "◑"],
      workingPrefixes: ["⠂", "⠐", "◐", "◑"],
    },
    programStatus: { app: "claude-code", turnOverWhileWorking: /^\d+ [\w ,]+ still running$/ },
    sessionIdentity: {
      pinFlag: "--session-id",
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
    installCommand: "npm install -g @openai/codex",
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
    trustWorktree: trustCodexWorktree,
    versionArgs: ["--version"],
    capabilities: codexCapabilities,
    identity: codexIdentity,
    terminalTitle: {
      ownsStatus: true,
      launchArgs: ["-c", 'tui.terminal_title=["activity","thread-title"]'],
      statusPrefixes: ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"],
      workingPrefixes: ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"],
      sessionIdFromTitle: codexSessionIdFromTitle,
    },
    sessionIdentity: {
      resumeArgv: (base, id) => (base.length > 0 ? codexVerbArgv(base, "resume", id) : base),
      forkArgv: (base, sourceId) => (base.length > 0 ? codexVerbArgv(base, "fork", sourceId) : null),
    },
    headless: {
      modes: ["default", "auto", "bypassPermissions"],
      load: () => import("./codex-local/headless.ts").then((m) => m.runCodexHeadless),
    },
  },
  bob: {
    vendor: "bob",
    builtin: true,
    displayName: "IBM Bob",
    defaultCommand: ["bob", "chat", "--trust"],
    installCommand: "npm install -g @ibm/bob",
    firstMessageDelivery: "paste",
    trustWorktree: trustBobWorktree,
    screenManifest: BOB_SCREEN_MANIFEST,
  },
  copilot: {
    vendor: "copilot",
    builtin: true,
    displayName: "Copilot",
    defaultCommand: ["copilot"],
    installCommand: "npm install -g @github/copilot",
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
    installCommand: "npm install -g @moonshot-ai/kimi-code",
    firstMessageDelivery: "paste",
    processNames: ["kimi-co", "kimi-code"],
    trustWorktree: trustKimiWorktree,
    modelArgv: (base, model) => [...base, "--model", model],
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
    installCommand: "npm install -g @earendil-works/pi-coding-agent",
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
    installCommand: "npm install -g @oh-my-pi/pi-coding-agent",
    effortLevels: ["off", "minimal", "low", "medium", "high", "xhigh", "max"],
    effortArgv: (base, level) => [...base, "--thinking", level],
    listModels: listOmpModels,
    modelArgv: (base, model) => [...base, `--model=${model}`],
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
      sessionControlFlags: ["-c", "--continue", "-r", "--resume"],
      resumeArgv: (base, id) => [...base, "-r", id],
    },
    screenManifest: OMP_SCREEN_MANIFEST,
  },
}

export const CONTRIB_ENGINE_SPECS: Record<string, ContribEngineSpec> = {
  gemini: {
    displayName: "Gemini CLI",
    defaultCommand: ["gemini"],
    screenManifest: GEMINI,
    modelArgv: (base, model) => [...base, "--model", model],
  },
  opencode: {
    displayName: "OpenCode",
    defaultCommand: ["opencode"],
    screenManifest: OPENCODE,
    firstMessageDelivery: "paste",
    listModels: listModelLines("opencode", ["models"]),
    modelArgv: (base, model) => [...base, "--model", model],
  },
  cursor: {
    displayName: "Cursor Agent",
    defaultCommand: ["cursor-agent"],
    screenManifest: CURSOR,
    modelArgv: (base, model) => [...base, "--model", model],
    permissionBypass: bypassFlag("--force", "-f", "--yolo"),
    sessionIdentity: {
      sessionControlFlags: ["--resume", "--continue"],
      resumeArgv: (base, id) => [...base, "--resume", id],
    },
  },
  grok: { displayName: "Grok CLI", defaultCommand: ["grok"], screenManifest: GROK },
  droid: { displayName: "Droid", defaultCommand: ["droid"], screenManifest: DROID },
  amp: { displayName: "Amp", defaultCommand: ["amp"], screenManifest: AMP },
  devin: { displayName: "Devin", defaultCommand: ["devin"], processNames: ["devin-cli"], screenManifest: DEVIN },
  qodercli: {
    displayName: "Qoder CLI",
    defaultCommand: ["qodercli"],
    processNames: ["qoder", "qoderclicn", "qodercn"],
    installCommand: "npm install -g @qoder-ai/qodercli",
    screenManifest: QODERCLI,
    firstMessageArgv: (argv, text) => [...argv, "-i", text],
    modelArgv: (base, model) => [...base, "--model", model],
    effortLevels: ["low", "medium", "high", "xhigh", "max"],
    effortArgv: (base, level) => [...base, "--reasoning-effort", level],
    permissionBypass: bypassFlag("--yolo", "--dangerously-skip-permissions"),
    sessionIdentity: {
      sessionControlFlags: ["--session-id", "-r", "--resume", "-c", "--continue", "--fork-session"],
      resumeArgv: (base, id) => [...base, "--resume", id],
      forkArgv: (base, sourceId) => [...base, "--resume", sourceId, "--fork-session"],
    },
  },
  cline: { displayName: "Cline", defaultCommand: ["cline"], screenManifest: CLINE },
  kiro: { displayName: "Kiro CLI", defaultCommand: ["kiro-cli"], processNames: ["kiro"], screenManifest: KIRO },
  maki: { displayName: "Maki", defaultCommand: ["maki"], screenManifest: MAKI },
  antigravity: {
    displayName: "Antigravity",
    defaultCommand: ["agy"],
    processNames: ["antigravity", "antigravity-cli"],
    screenManifest: ANTIGRAVITY,
    firstMessageArgv: (argv, text) => [...argv, "-i", text],
    trustWorktree: trustAntigravityWorktree,
    listModels: listModelLines("agy", ["models"]),
    modelArgv: (base, model) => [...base, "--model", model],
    effortLevels: ["low", "medium", "high", "xhigh", "max"],
    effortArgv: (base, level) => [...base, "--effort", level],
    permissionBypass: bypassFlag("--dangerously-skip-permissions"),
    capabilities: antigravityCapabilities,
    sessionIdentity: {
      sessionControlFlags: ["--conversation", "-r", "--resume", "--continue", "-c"],
      resumeArgv: (base, id) => [...base, "--conversation", id],
    },
    headless: {
      modes: ["default", "acceptEdits", "auto", "plan", "bypassPermissions"],
      load: () => import("./acp-local/headless.ts").then((m) => m.acpHeadless(["agy", "acp"])),
    },
  },
  hermes: {
    displayName: "Hermes Agent",
    defaultCommand: ["hermes"],
    processNames: ["hermes-agent"],
    screenManifest: HERMES,
  },
  kilo: {
    displayName: "Kilo",
    defaultCommand: ["kilo"],
    processNames: ["kilo-code"],
    screenManifest: KILO,
    firstMessageDelivery: "paste",
  },
  mastracode: {
    displayName: "MastraCode",
    defaultCommand: ["mastracode"],
    processNames: ["mastra-code"],
    screenManifest: MASTRACODE,
  },
  qwen: {
    displayName: "Qwen Code",
    defaultCommand: ["qwen"],
    processNames: ["qwen-code"],
    installCommand: "npm install -g @qwen-code/qwen-code",
    screenManifest: GEMINI,
    firstMessageArgv: (argv, text) => [...argv, "-i", text],
    modelArgv: (base, model) => [...base, "--model", model],
    permissionBypass: bypassFlag("--yolo", "-y"),
    sessionIdentity: {
      sessionControlFlags: ["--session-id", "-r", "--resume", "-c", "--continue"],
      resumeArgv: (base, id) => [...base, "--resume", id],
    },
  },
  codebuddy: {
    displayName: "CodeBuddy Code",
    defaultCommand: ["codebuddy"],
    processNames: ["cbc", "codebuddy-code"],
    installCommand: "npm install -g @tencent-ai/codebuddy-code",
    screenManifest: CODEBUDDY,
    modelArgv: (base, model) => [...base, "--model", model],
    effortLevels: ["minimal", "low", "medium", "high", "xhigh", "max"],
    effortArgv: (base, level) => [...base, "--effort", level],
    permissionBypass: bypassFlag("--dangerously-skip-permissions", "-y"),
    sessionIdentity: {
      sessionControlFlags: ["--session-id", "-r", "--resume", "-c", "--continue", "--fork-session"],
      resumeArgv: (base, id) => [...base, "--resume", id],
      forkArgv: (base, sourceId) => [...base, "--resume", sourceId, "--fork-session"],
    },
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

const ALL_STATUS_PREFIXES: readonly string[] = [
  ...new Set(Object.values(BUILTIN_ENGINE_SPECS).flatMap((spec) => spec.terminalTitle?.statusPrefixes ?? [])),
]

export function engineStatusPrefixes(vendor: VendorId): readonly string[] {
  const declared = engineSpec(vendor).terminalTitle?.statusPrefixes
  return declared && declared.length > 0 ? declared : ALL_STATUS_PREFIXES
}

export function stripEngineStatusPrefix(title: string, vendor: VendorId | null | undefined): string {
  return stripStatusPrefix(title, vendor ? engineStatusPrefixes(vendor) : ALL_STATUS_PREFIXES)
}

export function engineTitleTurnHint(vendor: VendorId, title: string): "working" | "rest" | null {
  return titleTurnHint(engineSpec(vendor).terminalTitle, title)
}

export function programStatusTurnOver(app: string | undefined, msg: string | undefined): boolean {
  if (!app || !msg) return false
  return Object.values(BUILTIN_ENGINE_SPECS).some(
    (spec) => spec.programStatus?.app === app && spec.programStatus.turnOverWhileWorking.test(msg),
  )
}

export function engineSessionIdFromTitle(vendor: VendorId, title: string): string | null {
  return titleSessionId(engineSpec(vendor).terminalTitle, title)
}

export function isEnginePlaceholderTitle(title: string, vendor: VendorId): boolean {
  return titleIsPlaceholder(engineSpec(vendor).terminalTitle, title)
}

export function getCapabilities(vendor: VendorId): EngineCapabilities | undefined {
  return engineSpec(vendor).capabilities
}

export function vendorsWithEffortLevels(): readonly VendorId[] {
  return Object.values(BUILTIN_ENGINE_SPECS)
    .filter((spec) => (spec.effortLevels?.length ?? 0) > 0)
    .map((spec) => spec.vendor)
}

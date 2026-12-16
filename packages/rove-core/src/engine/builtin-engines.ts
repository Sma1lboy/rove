import { existsSync } from "node:fs"
import { join } from "node:path"
import type { BuiltinVendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import {
  detectBobAccount,
  detectClaudeAccount,
  detectCodexAccount,
  detectCopilotAccount,
  detectKimiAccount,
} from "./account-detect.ts"
import { ACP_ENGINE_SPEC, ACP_PROTOCOL } from "./acp-local/adapter.ts"
import { AcpTurnDetector, acpHistoryReader } from "./acp-local/history.ts"
import { claudeBackgroundCommands } from "./claude-code-local/background.ts"
import { ClaudeHookAdapter } from "./claude-code-local/hook-adapter.ts"
import { isRovePluginEnabled } from "./claude-code-local/plugin-migration.ts"
import { fetchClaudeQuotaUsage } from "./claude-code-local/quota.ts"
import { readClaudeTurns } from "./claude-code-local/turns.ts"
import { claudeUsageLog } from "./claude-code-local/usage-log.ts"
import { CodexHookAdapter } from "./codex-local/hook-adapter.ts"
import { codexProfileQuotaDeps, fetchCodexQuotaUsage } from "./codex-local/quota.ts"
import { readCodexTurns } from "./codex-local/turns.ts"
import { codexUsageLog } from "./codex-local/usage-log.ts"
import { CopilotHookAdapter } from "./copilot-local/hook-adapter.ts"
import { BOB_ICON, CLAUDE_ICON, CODEX_ICON, COPILOT_ICON, KIMI_ICON, OMP_ICON, PI_ICON } from "./engine-icons.ts"
import { BUILTIN_ENGINE_SPECS } from "./engine-spec.ts"
import {
  bobHistoryReader,
  claudeHistoryReader,
  codexHistoryReader,
  copilotHistoryReader,
  kimiHistoryReader,
  ompHistoryReader,
  piHistoryReader,
} from "./history-readers.ts"
import { NoopHookAdapter } from "./hook-adapter-base.ts"
import { KimiHookAdapter } from "./kimi-local/hook-adapter.ts"
import { PiFamilyHookAdapter } from "./pi-local/hook-adapter.ts"
import { piUsageLog } from "./pi-local/usage-log.ts"
import type { EngineRegistryEntry } from "./registry.ts"
import { ClaudeTurnDetector, CodexTurnDetector, UnknownTurnDetector } from "./turn-detectors.ts"
import { bobHome, skillsDirUnder, userHome, vendorAgentDir, vendorConfigHome } from "./vendor-home.ts"

export const BUILTIN_ENGINES: Record<BuiltinVendorId, EngineRegistryEntry> = {
  claude: {
    ...BUILTIN_ENGINE_SPECS.claude,
    icon: CLAUDE_ICON,
    history: claudeHistoryReader,
    detectAccount: (deps) => detectClaudeAccount(deps),
    createHookAdapter: () => new ClaudeHookAdapter(),
    skillsDir: () => (isRovePluginEnabled() ? null : skillsDirUnder(vendorConfigHome("claude"))),
    createTurnDetector: () => new ClaudeTurnDetector(),
    quotaUsage: (configDir) => fetchClaudeQuotaUsage(Date.now, configDir),
    readTurns: readClaudeTurns,
    usageLog: claudeUsageLog,
    backgroundCommands: claudeBackgroundCommands,
  },
  codex: {
    ...BUILTIN_ENGINE_SPECS.codex,
    icon: CODEX_ICON,
    history: codexHistoryReader,
    detectAccount: (deps) => detectCodexAccount(deps),
    createHookAdapter: () => new CodexHookAdapter(),
    skillsDir: () => skillsDirUnder(vendorConfigHome("codex")),
    createTurnDetector: () => new CodexTurnDetector(),
    readTurns: readCodexTurns,
    usageLog: codexUsageLog,
    quotaUsage: (configDir) => fetchCodexQuotaUsage(Date.now, configDir ? codexProfileQuotaDeps(configDir) : undefined),
  },
  bob: {
    ...BUILTIN_ENGINE_SPECS.bob,
    icon: BOB_ICON,
    history: bobHistoryReader,
    detectAccount: (deps) => detectBobAccount(deps),
    createHookAdapter: () => new NoopHookAdapter("bob"),
    skillsDir: () => skillsDirUnder(bobHome()),
    createTurnDetector: () => new UnknownTurnDetector("bob"),
  },
  copilot: {
    ...BUILTIN_ENGINE_SPECS.copilot,
    icon: COPILOT_ICON,
    history: copilotHistoryReader,
    detectAccount: (deps) => detectCopilotAccount(deps),
    createHookAdapter: () => new CopilotHookAdapter(),
    skillsDir: () => skillsDirUnder(vendorConfigHome("copilot")),
    createTurnDetector: () => new UnknownTurnDetector("copilot"),
  },
  kimi: {
    ...BUILTIN_ENGINE_SPECS.kimi,
    icon: KIMI_ICON,
    history: kimiHistoryReader,
    detectAccount: (deps) => detectKimiAccount(deps),
    createHookAdapter: () => new KimiHookAdapter(),
    skillsDir: () => (existsSync(vendorConfigHome("kimi")) ? join(userHome(), ".agents", "skills") : null),
    createTurnDetector: () => new UnknownTurnDetector("kimi"),
  },
  pi: {
    ...BUILTIN_ENGINE_SPECS.pi,
    icon: PI_ICON,
    history: piHistoryReader,
    createHookAdapter: () => new PiFamilyHookAdapter("pi"),
    usageLog: piUsageLog("pi"),
    skillsDir: () => skillsDirUnder(vendorAgentDir("pi")),
    createTurnDetector: () => new UnknownTurnDetector("pi"),
  },
  omp: {
    ...BUILTIN_ENGINE_SPECS.omp,
    icon: OMP_ICON,
    history: ompHistoryReader,
    createHookAdapter: () => new PiFamilyHookAdapter("omp"),
    usageLog: piUsageLog("omp"),
    createTurnDetector: () => new UnknownTurnDetector("omp"),
  },
}

export const ACP_ENGINE_ENTRY: EngineRegistryEntry = {
  ...ACP_ENGINE_SPEC,
  history: acpHistoryReader,
  createHookAdapter: () => new NoopHookAdapter(ACP_PROTOCOL),
  createTurnDetector: () => new AcpTurnDetector(),
}

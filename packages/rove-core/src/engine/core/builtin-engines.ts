import { existsSync } from "node:fs"
import { join } from "node:path"
import type { BuiltinVendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { ACP_ENGINE_SPEC, ACP_PROTOCOL } from "../adapters/acp-local/adapter.ts"
import { AcpTurnDetector, acpHistoryReader } from "../adapters/acp-local/history.ts"
import { claudeBackgroundCommands } from "../adapters/claude-code-local/background.ts"
import { ClaudeHookAdapter } from "../adapters/claude-code-local/hook-adapter.ts"
import { isRovePluginEnabled } from "../adapters/claude-code-local/plugin-migration.ts"
import { fetchClaudeQuotaUsage } from "../adapters/claude-code-local/quota.ts"
import { readClaudeTurns } from "../adapters/claude-code-local/turns.ts"
import { claudeUsageLog } from "../adapters/claude-code-local/usage-log.ts"
import { codexBackgroundCommands } from "../adapters/codex-local/background.ts"
import { CodexHookAdapter } from "../adapters/codex-local/hook-adapter.ts"
import { codexProfileQuotaDeps, fetchCodexQuotaUsage } from "../adapters/codex-local/quota.ts"
import { readCodexTurnFailure } from "../adapters/codex-local/turn-failure.ts"
import { readCodexTurns } from "../adapters/codex-local/turns.ts"
import { codexUsageLog } from "../adapters/codex-local/usage-log.ts"
import { CopilotHookAdapter } from "../adapters/copilot-local/hook-adapter.ts"
import { KimiHookAdapter } from "../adapters/kimi-local/hook-adapter.ts"
import { PiFamilyHookAdapter } from "../adapters/pi-local/hook-adapter.ts"
import { piUsageLog } from "../adapters/pi-local/usage-log.ts"
import {
  bobHistoryReader,
  claudeHistoryReader,
  codexHistoryReader,
  copilotHistoryReader,
  kimiHistoryReader,
  ompHistoryReader,
  piHistoryReader,
} from "../history/history-readers.ts"
import { NoopHookAdapter } from "../hooks/hook-adapter-base.ts"
import { ClaudeTurnDetector, CodexTurnDetector, UnknownTurnDetector } from "../hooks/turn-detectors.ts"
import {
  detectBobAccount,
  detectClaudeAccount,
  detectCodexAccount,
  detectCopilotAccount,
  detectKimiAccount,
} from "../routing/account-detect.ts"
import {
  BOB_ICON,
  CLAUDE_ICON,
  CODEX_ICON,
  COPILOT_ICON,
  KIMI_ICON,
  OMP_ICON,
  PI_ICON,
} from "../screen/engine-icons.ts"
import { BUILTIN_ENGINE_SPECS } from "./engine-spec.ts"
import type { EngineRegistryEntry } from "./registry.ts"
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
    readTurnFailure: readCodexTurnFailure,
    backgroundCommands: codexBackgroundCommands,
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

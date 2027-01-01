import { join } from "node:path"
import { AmpHookAdapter } from "../adapters/amp-local/hook-adapter.ts"
import { antigravityHistoryReader } from "../adapters/antigravity-local/history.ts"
import { CLAUDE_HOOK_EVENT_MAP } from "../adapters/claude-code-local/hook-config.ts"
import { CrushHookAdapter, crushConfigDir } from "../adapters/crush-local/hook-adapter.ts"
import { cursorHistoryReader } from "../adapters/cursor-local/history.ts"
import { CursorHookAdapter } from "../adapters/cursor-local/hook-adapter.ts"
import { DevinHookAdapter } from "../adapters/devin-local/hook-adapter.ts"
import { DroidHookAdapter } from "../adapters/droid-local/hook-adapter.ts"
import { GrokHookAdapter, grokConfigDir } from "../adapters/grok-local/hook-adapter.ts"
import { HermesHookAdapter, hermesConfigDir } from "../adapters/hermes-local/hook-adapter.ts"
import { MastracodeHookAdapter } from "../adapters/mastracode-local/hook-adapter.ts"
import { OpencodeFamilyHookAdapter } from "../adapters/opencode-local/hook-adapter.ts"
import { opencodeUsageLog } from "../adapters/opencode-local/usage-log.ts"
import { QodercliHookAdapter } from "../adapters/qodercli-local/hook-adapter.ts"
import { VibeHookAdapter, vibeHome } from "../adapters/vibe-local/hook-adapter.ts"
import { ClaudeStyleHookAdapter, claudeStyleConfigDir } from "../hooks/claude-style-hook-adapter.ts"
import { CONTRIB_ENGINE_IDS, modEngineIds, modEngineMap } from "../routing/mod-engine-ids.ts"
import {
  AMP_ICON,
  ANTIGRAVITY_ICON,
  CLINE_ICON,
  CODEBUDDY_ICON,
  CRUSH_ICON,
  CURSOR_ICON,
  DCODE_ICON,
  DEVIN_ICON,
  DROID_ICON,
  GEMINI_ICON,
  GROK_ICON,
  HERMES_ICON,
  KILO_ICON,
  KIRO_ICON,
  MASTRACODE_ICON,
  OPENCODE_ICON,
  QODER_ICON,
  QWEN_ICON,
  VIBE_ICON,
} from "../screen/engine-icons.ts"
import { CONTRIB_ENGINE_SPECS, type ContribEngineSpec, isContribEngine } from "./engine-spec.ts"
import type { EngineRegistryEntry } from "./registry.ts"
import { skillsDirUnder, userHome, xdgConfigHome } from "./vendor-home.ts"

export { CONTRIB_ENGINE_IDS, type ContribEngineSpec, isContribEngine, modEngineIds }

const modEngines = modEngineMap as Map<string, ContribEngineSpec>

export function registerModEngine(id: string, spec: ContribEngineSpec): boolean {
  if (Object.hasOwn(CONTRIB_ENGINES, id)) return false
  modEngines.set(id, spec)
  return true
}

export function clearModEngines(): void {
  modEngines.clear()
}

const S = CONTRIB_ENGINE_SPECS

const DCODE_HOOK_EVENT_MAP = [
  ...CLAUDE_HOOK_EVENT_MAP.filter(
    (e) => e.event !== "StopFailure" && e.event !== "PostCompact" && e.matcher !== "elicitation_dialog",
  ),
  { event: "Notification", matcher: "agent_needs_input", verb: "awaiting-input" },
] as const
const GEMINI_HOOK_EVENT_MAP = [
  { event: "SessionStart", verb: "session-start" },
  { event: "BeforeAgent", verb: "turn-start" },
  { event: "AfterAgent", verb: "turn-complete" },
  { event: "Notification", verb: "awaiting-input" },
  { event: "SessionEnd", verb: "session-end" },
  { event: "PreCompress", verb: "pre-compact" },
  { event: "BeforeTool", verb: "tool-pre" },
  { event: "AfterTool", verb: "tool-post" },
] as const
const geminiHome = () => join(process.env.GEMINI_CLI_HOME?.trim() || userHome(), ".gemini")
const dcodeHome = () => claudeStyleConfigDir("DEEPAGENTS_HOME", ".deepagents")

export const CONTRIB_ENGINES: Record<string, ContribEngineSpec> = {
  antigravity: {
    ...S.antigravity!,
    icon: ANTIGRAVITY_ICON,
    history: antigravityHistoryReader(),
    skillsDir: () => skillsDirUnder(join(userHome(), ".gemini", "antigravity")),
  },
  opencode: {
    ...S.opencode!,
    icon: OPENCODE_ICON,
    createHookAdapter: () => new OpencodeFamilyHookAdapter("opencode"),
    usageLog: opencodeUsageLog,
    skillsDir: () => skillsDirUnder(join(xdgConfigHome(), "opencode")),
  },
  cursor: {
    ...S.cursor!,
    icon: CURSOR_ICON,
    createHookAdapter: () => new CursorHookAdapter(),
    history: cursorHistoryReader(),
    skillsDir: () => skillsDirUnder(join(userHome(), ".cursor")),
  },
  grok: {
    ...S.grok!,
    icon: GROK_ICON,
    createHookAdapter: () => new GrokHookAdapter(),
    skillsDir: () => skillsDirUnder(grokConfigDir()),
  },
  droid: {
    ...S.droid!,
    icon: DROID_ICON,
    createHookAdapter: () => new DroidHookAdapter(),
    skillsDir: () => skillsDirUnder(join(userHome(), ".factory")),
  },
  amp: { ...S.amp!, icon: AMP_ICON, createHookAdapter: () => new AmpHookAdapter() },
  devin: {
    ...S.devin!,
    icon: DEVIN_ICON,
    createHookAdapter: () => new DevinHookAdapter(),
    skillsDir: () => skillsDirUnder(join(xdgConfigHome(), "devin")),
  },
  qodercli: {
    ...S.qodercli!,
    icon: QODER_ICON,
    createHookAdapter: () => new QodercliHookAdapter(),
    skillsDir: () => skillsDirUnder(join(userHome(), ".qoder")),
  },
  cline: { ...S.cline!, icon: CLINE_ICON },
  kiro: { ...S.kiro!, icon: KIRO_ICON, skillsDir: () => skillsDirUnder(join(userHome(), ".kiro")) },
  maki: S.maki!,
  gemini: {
    ...S.gemini!,
    icon: GEMINI_ICON,
    createHookAdapter: () => new ClaudeStyleHookAdapter("gemini", geminiHome, GEMINI_HOOK_EVENT_MAP),
    skillsDir: () => skillsDirUnder(geminiHome()),
  },
  hermes: {
    ...S.hermes!,
    icon: HERMES_ICON,
    createHookAdapter: () => new HermesHookAdapter(),
    skillsDir: () => skillsDirUnder(hermesConfigDir()),
  },
  kilo: {
    ...S.kilo!,
    icon: KILO_ICON,
    createHookAdapter: () => new OpencodeFamilyHookAdapter("kilo"),
    skillsDir: () => skillsDirUnder(join(userHome(), ".kilo")),
  },
  mastracode: { ...S.mastracode!, icon: MASTRACODE_ICON, createHookAdapter: () => new MastracodeHookAdapter() },
  qwen: {
    ...S.qwen!,
    icon: QWEN_ICON,
    createHookAdapter: () => new ClaudeStyleHookAdapter("qwen", () => claudeStyleConfigDir("QWEN_HOME", ".qwen")),
    skillsDir: () => skillsDirUnder(claudeStyleConfigDir("QWEN_HOME", ".qwen")),
  },
  codebuddy: {
    ...S.codebuddy!,
    icon: CODEBUDDY_ICON,
    createHookAdapter: () =>
      new ClaudeStyleHookAdapter("codebuddy", () => claudeStyleConfigDir("CODEBUDDY_CONFIG_DIR", ".codebuddy")),
    skillsDir: () => skillsDirUnder(claudeStyleConfigDir("CODEBUDDY_CONFIG_DIR", ".codebuddy")),
  },
  vibe: {
    ...S.vibe!,
    icon: VIBE_ICON,
    createHookAdapter: () => new VibeHookAdapter(),
    skillsDir: () => skillsDirUnder(vibeHome()),
  },
  crush: {
    ...S.crush!,
    icon: CRUSH_ICON,
    createHookAdapter: () => new CrushHookAdapter(),
    skillsDir: () => skillsDirUnder(crushConfigDir()),
  },
  dcode: {
    ...S.dcode!,
    icon: DCODE_ICON,
    createHookAdapter: () => new ClaudeStyleHookAdapter("dcode", dcodeHome, DCODE_HOOK_EVENT_MAP, "hooks.json"),
    skillsDir: () => skillsDirUnder(join(dcodeHome(), "agent")),
  },
}

export function contribEngineEntry(id: string, base: EngineRegistryEntry): EngineRegistryEntry {
  const spec = CONTRIB_ENGINES[id] ?? modEngines.get(id)
  if (!spec) return base
  const declared = Object.fromEntries(Object.entries(spec).filter(([, v]) => v !== undefined))
  return { ...base, ...declared }
}

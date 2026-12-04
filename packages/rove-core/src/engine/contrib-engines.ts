import { homedir } from "node:os"
import { join } from "node:path"
import { bypassFlag } from "@sma1lboy/rove-core/lib/argv.ts"
import { trustAntigravityWorktree } from "./antigravity-local/trust.ts"
import {
  AMP,
  ANTIGRAVITY,
  CLINE,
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
import { CursorHookAdapter } from "./cursor-local/hook-adapter.ts"
import { DevinHookAdapter } from "./devin-local/hook-adapter.ts"
import { DroidHookAdapter } from "./droid-local/hook-adapter.ts"
import {
  AMP_ICON,
  ANTIGRAVITY_ICON,
  CLINE_ICON,
  CURSOR_ICON,
  DEVIN_ICON,
  DROID_ICON,
  GEMINI_ICON,
  GROK_ICON,
  HERMES_ICON,
  KILO_ICON,
  KIRO_ICON,
  OPENCODE_ICON,
  QODER_ICON,
} from "./engine-icons.ts"
import { GrokHookAdapter, grokConfigDir } from "./grok-local/hook-adapter.ts"
import { HermesHookAdapter, hermesConfigDir } from "./hermes-local/hook-adapter.ts"
import { MastracodeHookAdapter } from "./mastracode-local/hook-adapter.ts"
import { listModelLines } from "./model-lists.ts"
import { OpencodeFamilyHookAdapter } from "./opencode-local/hook-adapter.ts"
import { QodercliHookAdapter } from "./qodercli-local/hook-adapter.ts"
import type { EngineRegistryEntry } from "./registry.ts"
import type { EngineScreenManifest } from "./screen-state.ts"
import { skillsDirUnder, xdgConfigHome } from "./vendor-home.ts"

export type ContribEngineSpec = Pick<EngineRegistryEntry, "displayName" | "defaultCommand"> & {
  readonly screenManifest: EngineScreenManifest
} & Partial<Omit<EngineRegistryEntry, "vendor" | "builtin" | "displayName" | "defaultCommand" | "screenManifest">>

const pluginEngines = new Map<string, ContribEngineSpec>()

export function registerPluginEngine(id: string, spec: ContribEngineSpec): boolean {
  if (Object.hasOwn(CONTRIB_ENGINES, id)) return false
  pluginEngines.set(id, spec)
  return true
}

export function clearPluginEngines(): void {
  pluginEngines.clear()
}

export function pluginEngineIds(): readonly string[] {
  return [...pluginEngines.keys()]
}

export const CONTRIB_ENGINES: Record<string, ContribEngineSpec> = {
  gemini: {
    displayName: "Gemini CLI",
    icon: GEMINI_ICON,
    defaultCommand: ["gemini"],
    screenManifest: GEMINI,
    modelArgv: (base, model) => [...base, "--model", model],
    skillsDir: () => skillsDirUnder(join(homedir(), ".gemini")),
  },
  opencode: {
    displayName: "OpenCode",
    icon: OPENCODE_ICON,
    defaultCommand: ["opencode"],
    screenManifest: OPENCODE,
    firstMessageDelivery: "paste",
    listModels: listModelLines("opencode", ["models"]),
    modelArgv: (base, model) => [...base, "--model", model],
    createHookAdapter: () => new OpencodeFamilyHookAdapter("opencode"),
    skillsDir: () => skillsDirUnder(join(xdgConfigHome(), "opencode")),
  },
  cursor: {
    displayName: "Cursor Agent",
    icon: CURSOR_ICON,
    defaultCommand: ["cursor-agent"],
    screenManifest: CURSOR,
    modelArgv: (base, model) => [...base, "--model", model],
    permissionBypass: bypassFlag("--force", "-f", "--yolo"),
    createHookAdapter: () => new CursorHookAdapter(),
    skillsDir: () => skillsDirUnder(join(homedir(), ".cursor")),
  },
  grok: {
    displayName: "Grok CLI",
    icon: GROK_ICON,
    defaultCommand: ["grok"],
    screenManifest: GROK,
    createHookAdapter: () => new GrokHookAdapter(),
    skillsDir: () => skillsDirUnder(grokConfigDir()),
  },
  droid: {
    displayName: "Droid",
    icon: DROID_ICON,
    defaultCommand: ["droid"],
    screenManifest: DROID,
    createHookAdapter: () => new DroidHookAdapter(),
    skillsDir: () => skillsDirUnder(join(homedir(), ".factory")),
  },
  amp: { displayName: "Amp", icon: AMP_ICON, defaultCommand: ["amp"], screenManifest: AMP },
  devin: {
    displayName: "Devin",
    icon: DEVIN_ICON,
    defaultCommand: ["devin"],
    processNames: ["devin-cli"],
    screenManifest: DEVIN,
    createHookAdapter: () => new DevinHookAdapter(),
    skillsDir: () => skillsDirUnder(join(xdgConfigHome(), "devin")),
  },
  qodercli: {
    displayName: "Qoder CLI",
    icon: QODER_ICON,
    defaultCommand: ["qodercli"],
    processNames: ["qoder", "qoderclicn", "qodercn"],
    screenManifest: QODERCLI,
    createHookAdapter: () => new QodercliHookAdapter(),
    skillsDir: () => skillsDirUnder(join(homedir(), ".qoder")),
  },
  cline: { displayName: "Cline", icon: CLINE_ICON, defaultCommand: ["cline"], screenManifest: CLINE },
  kiro: {
    displayName: "Kiro CLI",
    icon: KIRO_ICON,
    defaultCommand: ["kiro-cli"],
    processNames: ["kiro"],
    screenManifest: KIRO,
    skillsDir: () => skillsDirUnder(join(homedir(), ".kiro")),
  },
  maki: { displayName: "Maki", defaultCommand: ["maki"], screenManifest: MAKI },
  antigravity: {
    displayName: "Antigravity",
    icon: ANTIGRAVITY_ICON,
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
    skillsDir: () => skillsDirUnder(join(homedir(), ".gemini", "antigravity")),
  },
  hermes: {
    displayName: "Hermes Agent",
    icon: HERMES_ICON,
    defaultCommand: ["hermes"],
    processNames: ["hermes-agent"],
    screenManifest: HERMES,
    createHookAdapter: () => new HermesHookAdapter(),
    skillsDir: () => skillsDirUnder(hermesConfigDir()),
  },
  kilo: {
    displayName: "Kilo",
    icon: KILO_ICON,
    defaultCommand: ["kilo"],
    processNames: ["kilo-code"],
    screenManifest: KILO,
    firstMessageDelivery: "paste",
    createHookAdapter: () => new OpencodeFamilyHookAdapter("kilo"),
    skillsDir: () => skillsDirUnder(join(homedir(), ".kilo")),
  },
  mastracode: {
    displayName: "MastraCode",
    defaultCommand: ["mastracode"],
    processNames: ["mastra-code"],
    screenManifest: MASTRACODE,
    createHookAdapter: () => new MastracodeHookAdapter(),
  },
}

export function isContribEngine(id: string): boolean {
  return Object.hasOwn(CONTRIB_ENGINES, id) || pluginEngines.has(id)
}

export const CONTRIB_ENGINE_IDS: readonly string[] = Object.keys(CONTRIB_ENGINES)

export function contribEngineEntry(id: string, base: EngineRegistryEntry): EngineRegistryEntry {
  const spec = CONTRIB_ENGINES[id] ?? pluginEngines.get(id)
  if (!spec) return base
  const declared = Object.fromEntries(Object.entries(spec).filter(([, v]) => v !== undefined))
  return { ...base, ...declared }
}

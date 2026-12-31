import { bypassFlag } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { antigravityCapabilities } from "../adapters/antigravity-local/capabilities.ts"
import { trustAntigravityWorktree } from "../adapters/antigravity-local/trust.ts"
import { listDevinModels, listModelLines } from "../routing/model-lists.ts"
import {
  AMP,
  ANTIGRAVITY,
  CLINE,
  CODEBUDDY,
  CRUSH,
  CURSOR,
  DCODE,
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
  VIBE,
} from "../screen/contrib-screen-manifests.ts"
import type { EngineScreenManifest } from "../screen/screen-state.ts"
import type { EngineRegistryEntry } from "./registry.ts"

export type ContribEngineSpec = Pick<EngineRegistryEntry, "displayName" | "defaultCommand"> & {
  readonly screenManifest: EngineScreenManifest
} & Partial<Omit<EngineRegistryEntry, "vendor" | "builtin" | "displayName" | "defaultCommand" | "screenManifest">>

export const CONTRIB_ENGINE_SPECS: Record<string, ContribEngineSpec> = {
  antigravity: {
    displayName: "Antigravity",
    defaultCommand: ["agy"],
    processNames: ["antigravity", "antigravity-cli"],
    startFailures: { usageLimit: /^(⚠\uFE0F?\s*)?Individual quota reached\b/ },
    screenManifest: ANTIGRAVITY,
    firstMessageArgv: (argv, text) => [...argv, "-i", text],
    trustWorktree: trustAntigravityWorktree,
    listModels: listModelLines("agy", ["models"]),
    modelArgv: (base, model) => [...base, "--model", model],
    effortLevels: ["none", "low", "medium", "high", "xhigh", "max"],
    effortArgv: (base, level) => [...base, "--effort", level],
    permissionBypass: bypassFlag("--dangerously-skip-permissions"),
    capabilities: antigravityCapabilities,
    sessionIdentity: {
      sessionControlFlags: ["--conversation", "-r", "--resume", "--continue", "-c"],
      resumeArgv: (base, id) => [...base, "--conversation", id],
    },
    headless:
      typeof ROVE_HEADLESS_TARGET === "undefined" || ROVE_HEADLESS_TARGET === "antigravity"
        ? {
            modes: ["default", "acceptEdits", "auto", "plan", "bypassPermissions"],
            load: () =>
              import("../adapters/acp-local/headless.ts").then((m) =>
                m.acpHeadless(["agy", "acp"], { steersSince: "1.5.0" }),
              ),
          }
        : undefined,
  },
  opencode: {
    displayName: "OpenCode",
    defaultCommand: ["opencode"],
    screenManifest: OPENCODE,
    firstMessageDelivery: "paste",
    listModels: listModelLines("opencode", ["models"]),
    modelArgv: (base, model) => [...base, "--model", model],
    ownPinArg: /^-m/,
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
  droid: {
    displayName: "Droid",
    defaultCommand: ["droid"],
    screenManifest: DROID,
    permissionBypass: { argv: (argv) => [...argv, "--auto", "high"], present: ["--auto"] },
    sessionIdentity: {
      sessionControlFlags: ["-r", "--resume", "--last", "--fork", "--fork-at"],
      resumeArgv: (base, id) => [...base, "--resume", id],
      forkArgv: (base, sourceId) => [...base, "--fork", sourceId],
    },
  },
  amp: {
    displayName: "Amp",
    defaultCommand: ["amp"],
    install: {
      posix: "curl -fsSL https://ampcode.com/install.sh | bash",
      windows: 'powershell -ExecutionPolicy ByPass -c "irm https://ampcode.com/install.ps1 | iex"',
      npm: "@ampcode/cli",
    },
    screenManifest: AMP,
    firstMessageDelivery: "paste",
    sessionIdentity: {
      sessionControlFlags: ["threads", "thread", "t", "last", "l"],
      resumeArgv: (base, id) => [...base.slice(0, 1), "threads", "continue", id, ...base.slice(1)],
    },
  },
  devin: {
    displayName: "Devin",
    defaultCommand: ["devin"],
    processNames: ["devin-cli"],
    screenManifest: DEVIN,
    firstMessageArgv: (argv, text) => [...argv, "--", text],
    listModels: listDevinModels,
    modelArgv: (base, model) => [...base, "--model", model],
    permissionBypass: {
      argv: (argv) => [...argv, "--permission-mode", "dangerous"],
      present: ["--permission-mode"],
    },
    sessionIdentity: {
      sessionControlFlags: ["-c", "--continue", "-r", "--resume"],
      resumeArgv: (base, id) => [...base, "--resume", id],
    },
  },
  qodercli: {
    displayName: "Qoder CLI",
    defaultCommand: ["qodercli"],
    processNames: ["qoder", "qoderclicn", "qodercn"],
    install: {
      posix: "curl -fsSL https://qoder.com/install | bash",
      windows: 'powershell -ExecutionPolicy ByPass -c "irm https://qoder.com/install.ps1 | iex"',
      npm: "@qoder-ai/qodercli",
    },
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
  gemini: {
    displayName: "Gemini CLI",
    defaultCommand: ["gemini"],
    screenManifest: GEMINI,
    modelArgv: (base, model) => [...base, "--model", model],
    addDirArgv: (base, dirs) => [...base, ...dirs.map((dir) => `--include-directories=${dir}`)],
    sessionIdentity: {
      pinFlag: "--session-id",
      sessionControlFlags: ["--session-id", "-r", "--resume", "--session-file"],
      resumeArgv: (base, id) => [...base, "--resume", id],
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
    install: {
      posix:
        "curl -fsSL https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/installation/install-qwen-standalone.sh | bash",
      windows:
        'powershell -ExecutionPolicy ByPass -c "irm https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/installation/install-qwen-standalone.ps1 | iex"',
      npm: "@qwen-code/qwen-code",
    },
    screenManifest: GEMINI,
    firstMessageArgv: (argv, text) => [...argv, "-i", text],
    modelArgv: (base, model) => [...base, "--model", model],
    ownPinArg: /^-m/,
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
    install: {
      posix: "curl -fsSL https://www.codebuddy.cn/cli/install.sh | bash",
      windows: 'powershell -ExecutionPolicy ByPass -c "irm https://www.codebuddy.cn/cli/install.ps1 | iex"',
      npm: "@tencent-ai/codebuddy-code",
    },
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
  vibe: {
    displayName: "Mistral Vibe",
    defaultCommand: ["vibe"],
    install: {
      posix: "curl -LsSf https://mistral.ai/vibe/install.sh | bash",
      windows:
        'powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex" && "$HOME/.local/bin/uv" tool install --python 3.14 mistral-vibe',
    },
    screenManifest: VIBE,
    modelArgv: (base, model) => [...base, "--model", model],
    effortLevels: ["off", "low", "medium", "high", "xhigh", "max"],
    effortArgv: (base, level) => [...base, "--thinking", level],
    permissionBypass: bypassFlag("--auto-approve", "--yolo", "--approval-policy", "--smart-approve"),
    sessionIdentity: {
      pinFlag: "--session-id",
      sessionControlFlags: ["--session-id", "-c", "--continue", "--resume"],
      resumeArgv: (base, id) => [...base, "--resume", id],
    },
  },
  crush: {
    displayName: "Crush",
    defaultCommand: ["crush"],
    install: {
      windows: "winget install --silent --accept-source-agreements --accept-package-agreements charmbracelet.crush",
      npm: "@charmland/crush",
    },
    screenManifest: CRUSH,
    firstMessageDelivery: "paste",
    permissionBypass: bypassFlag("--yolo", "-y", "-yy", "--sysadmin", "--normal"),
    sessionIdentity: {
      sessionControlFlags: ["-s", "--session", "-C", "--continue"],
      resumeArgv: (base, id) => [...base, "--session", id],
    },
  },
  dcode: {
    displayName: "Deep Agents Code",
    defaultCommand: ["dcode"],
    processNames: ["deepagents-code"],
    install: { posix: "curl -LsSf https://langch.in/dcode | bash" },
    screenManifest: DCODE,
    firstMessageArgv: (argv, text) => [...argv, "-m", text],
    modelArgv: (base, model) => [...base, "--model", model],
    permissionBypass: bypassFlag("--yolo"),
    sessionIdentity: {
      sessionControlFlags: ["-r", "--resume"],
      resumeArgv: (base, id) => [...base, "--resume", id],
    },
  },
}

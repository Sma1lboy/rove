import { homedir } from "node:os"
import { isAbsolute, join } from "node:path"
import type { KeychainCandidate } from "./browser-keychain"
import type { BrowserEngineKind, BrowserImportSourceId } from "../browser-protocol"

export interface BrowserPathContext {
  readonly platform: NodeJS.Platform
  readonly homeDir: string
  readonly env: Readonly<Record<string, string | undefined>>
}

export interface BrowserSourceDefinition {
  readonly id: BrowserImportSourceId
  readonly name: string
  readonly engine: BrowserEngineKind
  readonly platforms: readonly NodeJS.Platform[]
  readonly keychainCandidates?: readonly KeychainCandidate[]
  readonly linuxSecretApp?: string
  readonly userDataDir: (ctx: BrowserPathContext) => string | undefined
  readonly alternateRoots?: (ctx: BrowserPathContext) => readonly string[]
}

const macSupport = (ctx: BrowserPathContext, ...parts: readonly string[]): string =>
  join(ctx.homeDir, "Library", "Application Support", ...parts)

const linuxConfig = (ctx: BrowserPathContext): string => {
  const xdg = ctx.env.XDG_CONFIG_HOME
  return xdg && isAbsolute(xdg) ? xdg : join(ctx.homeDir, ".config")
}

function chromiumDef(opts: {
  readonly id: BrowserImportSourceId
  readonly name: string
  readonly keychain: readonly KeychainCandidate[]
  readonly mac: readonly string[]
  readonly linux?: readonly string[]
  readonly linuxSecretApp?: string
  readonly windows?: readonly string[]
}): BrowserSourceDefinition {
  const platforms: NodeJS.Platform[] = [
    "darwin",
    ...(opts.linux ? (["linux"] as const) : []),
    ...(opts.windows ? (["win32"] as const) : []),
  ]
  return {
    id: opts.id,
    name: opts.name,
    engine: "chromium",
    platforms,
    keychainCandidates: opts.keychain,
    ...(opts.linuxSecretApp ? { linuxSecretApp: opts.linuxSecretApp } : {}),
    userDataDir: (ctx) => {
      if (ctx.platform === "darwin") return macSupport(ctx, ...opts.mac)
      if (ctx.platform === "linux" && opts.linux) return join(linuxConfig(ctx), ...opts.linux)
      if (ctx.platform === "win32" && opts.windows && ctx.env.LOCALAPPDATA) {
        return join(ctx.env.LOCALAPPDATA, ...opts.windows)
      }
      return undefined
    },
  }
}

export const BROWSER_SOURCES: readonly BrowserSourceDefinition[] = [
  chromiumDef({
    id: "chrome",
    name: "Google Chrome",
    keychain: [{ service: "Chrome Safe Storage", account: "Chrome" }],
    mac: ["Google", "Chrome"],
    linux: ["google-chrome"],
    linuxSecretApp: "chrome",
    windows: ["Google", "Chrome", "User Data"],
  }),
  chromiumDef({
    id: "arc",
    name: "Arc",
    keychain: [{ service: "Arc Safe Storage", account: "Arc" }],
    mac: ["Arc", "User Data"],
  }),
  chromiumDef({
    id: "brave",
    name: "Brave",
    keychain: [{ service: "Brave Safe Storage", account: "Brave" }],
    mac: ["BraveSoftware", "Brave-Browser"],
    linux: ["BraveSoftware", "Brave-Browser"],
    linuxSecretApp: "brave",
    windows: ["BraveSoftware", "Brave-Browser", "User Data"],
  }),
  chromiumDef({
    id: "edge",
    name: "Microsoft Edge",
    keychain: [{ service: "Microsoft Edge Safe Storage", account: "Microsoft Edge" }],
    mac: ["Microsoft Edge"],
    linux: ["microsoft-edge"],
    linuxSecretApp: "msedge",
    windows: ["Microsoft", "Edge", "User Data"],
  }),
  {
    id: "safari",
    name: "Safari",
    engine: "safari",
    platforms: ["darwin"],
    userDataDir: (ctx) =>
      ctx.platform === "darwin"
        ? join(ctx.homeDir, "Library", "Containers", "com.apple.Safari", "Data", "Library", "Cookies")
        : undefined,
  },
  {
    id: "firefox",
    name: "Firefox",
    engine: "firefox",
    platforms: ["darwin", "linux", "win32"],
    userDataDir: (ctx) => {
      if (ctx.platform === "darwin") return macSupport(ctx, "Firefox")
      if (ctx.platform === "win32") return ctx.env.APPDATA ? join(ctx.env.APPDATA, "Mozilla", "Firefox") : undefined
      return join(ctx.homeDir, ".mozilla", "firefox")
    },
    alternateRoots: (ctx) =>
      ctx.platform === "linux" ? [join(ctx.homeDir, "snap", "firefox", "common", ".mozilla", "firefox")] : [],
  },
  {
    id: "zen",
    name: "Zen",
    engine: "firefox",
    platforms: ["darwin", "linux", "win32"],
    userDataDir: (ctx) => {
      if (ctx.platform === "darwin") return macSupport(ctx, "zen")
      if (ctx.platform === "win32") return ctx.env.APPDATA ? join(ctx.env.APPDATA, "zen") : undefined
      return join(linuxConfig(ctx), "zen")
    },
    alternateRoots: (ctx) =>
      ctx.platform === "linux"
        ? [join(ctx.homeDir, ".zen"), join(ctx.homeDir, ".var", "app", "app.zen_browser.zen", "zen")]
        : ctx.platform === "darwin"
          ? [macSupport(ctx, "Zen")]
          : [],
  },
  chromiumDef({
    id: "chromium",
    name: "Chromium",
    keychain: [{ service: "Chromium Safe Storage", account: "Chromium" }],
    mac: ["Chromium"],
    linux: ["chromium"],
    linuxSecretApp: "chromium",
    windows: ["Chromium", "User Data"],
  }),
  chromiumDef({
    id: "vivaldi",
    name: "Vivaldi",
    keychain: [{ service: "Vivaldi Safe Storage", account: "Vivaldi" }],
    mac: ["Vivaldi"],
    linux: ["vivaldi"],
    linuxSecretApp: "chrome",
    windows: ["Vivaldi", "User Data"],
  }),
  chromiumDef({
    id: "opera",
    name: "Opera",
    keychain: [{ service: "Opera Safe Storage", account: "Opera" }],
    mac: ["com.operasoftware.Opera"],
    linux: ["opera"],
    linuxSecretApp: "opera",
  }),
  chromiumDef({
    id: "dia",
    name: "Dia",
    keychain: [
      { service: "Dia Safe Storage", account: "Dia" },
      { service: "Dia Storage Key", account: "Dia" },
    ],
    mac: ["Dia", "User Data"],
  }),
  chromiumDef({
    id: "helium",
    name: "Helium",
    keychain: [
      { service: "Helium Storage Key", account: "Helium" },
      { service: "Helium Safe Storage", account: "Helium" },
    ],
    mac: ["net.imput.helium"],
    linux: ["net.imput.helium"],
    linuxSecretApp: "chromium",
    windows: ["imput", "Helium", "User Data"],
  }),
]

export function getBrowserSourceDefinition(id: BrowserImportSourceId): BrowserSourceDefinition | undefined {
  return BROWSER_SOURCES.find((s) => s.id === id)
}

export function makeBrowserPathContext(opts?: {
  readonly platform?: NodeJS.Platform
  readonly homeDir?: string
  readonly env?: Readonly<Record<string, string | undefined>>
}): BrowserPathContext {
  return {
    platform: opts?.platform ?? process.platform,
    homeDir: opts?.homeDir ?? homedir(),
    env: opts?.env ?? process.env,
  }
}

export function resolveSourceRoots(def: BrowserSourceDefinition, ctx: BrowserPathContext): string[] {
  const primary = def.userDataDir(ctx)
  const alternates = def.alternateRoots?.(ctx) ?? []
  return [...new Set([primary, ...alternates].filter((d): d is string => Boolean(d)))]
}

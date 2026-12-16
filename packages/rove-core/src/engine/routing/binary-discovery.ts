import { spawnSync } from "node:child_process"
import { existsSync, statSync } from "node:fs"
import path from "node:path"
import { userHome } from "../core/vendor-home.ts"

export interface BinaryDiscoveryDeps {
  fileExists(p: string): boolean
  env(name: string): string | undefined
  home(): string
  which(name: string): string | undefined
  readdir?(p: string): string[]
  platform?(): NodeJS.Platform
}

const defaultBinaryDeps: BinaryDiscoveryDeps = {
  fileExists(p) {
    try {
      return statSync(p).isFile()
    } catch {
      return false
    }
  },
  env(name) {
    return process.env[name]
  },
  home() {
    return userHome()
  },
  which(name) {
    const bunWhich = (globalThis as { Bun?: { which?: (bin: string) => string | null } }).Bun?.which
    if (typeof bunWhich === "function") return bunWhich(name) ?? undefined
    const cmd = process.platform === "win32" ? "where" : "which"
    const out = spawnSync(cmd, [name], { encoding: "utf8" })
    if (out.status !== 0) return undefined
    const first = out.stdout
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)[0]
    if (!first) return undefined
    if (first.startsWith(`${name}:`) && first.includes("aliased to")) {
      const aliasTarget = first.split("aliased to")[1]?.trim()
      return aliasTarget && existsSync(aliasTarget) ? aliasTarget : undefined
    }
    return first
  },
  readdir(p) {
    try {
      const fs = require("node:fs") as typeof import("node:fs")
      return fs.readdirSync(p)
    } catch {
      return []
    }
  },
}

export class BinaryNotFoundError extends Error {
  readonly checkedPaths: readonly string[]
  constructor(label: string, hint: string, checkedPaths: readonly string[]) {
    super(`${label} not found. Checked: ${checkedPaths.join(", ")}. ${hint}`)
    this.name = "BinaryNotFoundError"
    this.checkedPaths = checkedPaths
  }
}

interface BinaryCandidateContext {
  readonly deps: BinaryDiscoveryDeps
  readonly home: string
}

export function npmStyleDirs(
  { deps, home }: BinaryCandidateContext,
  locations: readonly (
    | "system"
    | "homebrew"
    | "nvm"
    | "windowsNpm"
    | "npmGlobal"
    | "local"
    | "yarn"
    | "bun"
    | "bin"
  )[] = ["system", "nvm", "windowsNpm", "npmGlobal", "local", "bun", "bin"],
): string[] {
  return locations.flatMap((location) => {
    switch (location) {
      case "system":
        return ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"]
      case "homebrew":
        return ["/opt/homebrew/bin", "/usr/local/bin"]
      case "nvm": {
        const bin = deps.env("NVM_BIN")
        return bin ? [bin] : []
      }
      case "windowsNpm": {
        if ((deps.platform?.() ?? process.platform) !== "win32") return []
        const appData = deps.env("APPDATA")
        const localAppData = deps.env("LOCALAPPDATA")
        return [
          ...(localAppData ? [path.join(localAppData, "npm")] : []),
          ...(appData ? [path.join(appData, "npm")] : []),
          path.join(home, "AppData/Roaming/npm"),
        ]
      }
      case "npmGlobal":
        return [path.join(home, ".npm-global/bin")]
      case "local":
        return [path.join(home, ".local/bin")]
      case "yarn":
        return [path.join(home, ".yarn/bin")]
      case "bun":
        return [path.join(home, ".bun/bin")]
      case "bin":
        return [path.join(home, "bin")]
    }
  })
}

export function npmStyleBinaryCandidates(ctx: BinaryCandidateContext, name: string): string[] {
  const win32 = (ctx.deps.platform?.() ?? process.platform) === "win32"
  const names = win32 ? [`${name}.exe`, `${name}.cmd`, name] : [name]
  return npmStyleDirs(ctx).flatMap((dir) => names.map((n) => path.join(dir, n)))
}

export interface BinaryFinderSpec {
  readonly name: string
  candidates(ctx: BinaryCandidateContext): readonly string[]
  notFound(checkedPaths: readonly string[]): BinaryNotFoundError
}

export function createBinaryFinder(spec: BinaryFinderSpec): (deps?: BinaryDiscoveryDeps) => Promise<string> {
  return async function findBinary(deps: BinaryDiscoveryDeps = defaultBinaryDeps): Promise<string> {
    const checked: string[] = []

    const whichResult = deps.which(spec.name)
    if (whichResult) {
      checked.push(`which:${whichResult}`)
      if (deps.fileExists(whichResult)) return whichResult
    }

    for (const candidate of spec.candidates({ deps, home: deps.home() })) {
      checked.push(candidate)
      if (deps.fileExists(candidate)) return candidate
    }

    throw spec.notFound(checked)
  }
}

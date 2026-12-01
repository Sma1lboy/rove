import { existsSync } from "node:fs"

function windowsBashCandidates(env) {
  const roots = [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA && `${env.LOCALAPPDATA}\\Programs`]
  return roots.filter(Boolean).map((root) => `${root}\\Git\\bin\\bash.exe`)
}

const WINDOWS_BASH_FALLBACK = "C:\\Program Files\\Git\\bin\\bash.exe"

function isWindowsSpawnable(shellPath) {
  return /^[A-Za-z]:[\\/]/.test(shellPath) || shellPath.startsWith("\\\\")
}

const POSIX_SHELL_NAMES = new Set(["bash", "sh", "zsh", "dash", "ash", "ksh", "mksh"])

function isPosixShell(shellPath) {
  const base = (shellPath.split(/[\\/]/).pop() ?? "").toLowerCase()
  return POSIX_SHELL_NAMES.has(base.endsWith(".exe") ? base.slice(0, -4) : base)
}

const cache = new Map()

export function resolveLoginShell(options = {}) {
  const fallback = options.fallback ?? "/bin/bash"
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const exists = options.exists ?? existsSync
  const cacheable = platform === process.platform && env === process.env && options.exists === undefined
  if (cacheable) {
    const hit = cache.get(fallback)
    if (hit) return hit
  }
  const resolved = resolveUncached(fallback, platform, env, exists)
  if (cacheable) cache.set(fallback, resolved)
  return resolved
}

export function resolveSessionShell(options = {}) {
  return resolveLoginShell({ ...options, fallback: "/bin/zsh" })
}

function resolveUncached(fallback, platform, env, exists) {
  const explicit = env.SHELL?.trim()
  if (platform !== "win32") {
    if (explicit) return explicit
    return [fallback, "/bin/bash", "/bin/sh"].find((candidate) => exists(candidate)) ?? fallback
  }
  if (explicit && isPosixShell(explicit) && isWindowsSpawnable(explicit) && exists(explicit)) return explicit
  for (const candidate of windowsBashCandidates(env)) {
    if (exists(candidate)) return candidate
  }
  return WINDOWS_BASH_FALLBACK
}

export function toPosixPath(filePath, platform = process.platform) {
  if (platform !== "win32") return filePath
  const slashed = filePath.replace(/\\/g, "/")
  const drive = /^([A-Za-z]):\//.exec(slashed)
  return drive ? `/${drive[1].toLowerCase()}${slashed.slice(2)}` : slashed
}

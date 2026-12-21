import { randomBytes } from "node:crypto"
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { engineProfilesDir } from "@sma1lboy/rove-core/env.ts"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { pathWithin } from "@sma1lboy/rove-daemon/path-identity.ts"
import { parse as parseToml, stringify as stringifyToml } from "smol-toml"
import { engineSpec } from "../core/engine-spec.ts"
import type { EngineProfileSpec } from "../core/registry.ts"
import type { VendorHomeDeps } from "../core/vendor-home.ts"
import { userHome } from "../core/vendor-home.ts"

export const ENGINE_PROFILES_STATE_KEY = "engineProfiles"

const PROFILE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/
const VENDOR_SEGMENT_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/
const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/
const SAFE_SEGMENT_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/

export interface EngineProfileConfig {
  readonly name: string
  readonly vendor: VendorId
  readonly description?: string
  readonly env?: Readonly<Record<string, string>>
  readonly settings?: Readonly<Record<string, unknown>>
  readonly sharedSubdirs?: readonly string[]
  readonly sourceDir?: string
}

export interface EngineProfileSummary {
  readonly name: string
  readonly description?: string
  readonly dir?: string
}

export type ProfileResolution =
  | { readonly ok: true; readonly profile: EngineProfileConfig }
  | { readonly ok: false; readonly reason: "invalid_name" | "not_found" }
  | { readonly ok: false; readonly reason: "vendor_mismatch"; readonly profileVendor: VendorId }

export interface MaterializedEngineProfile {
  readonly profile: EngineProfileConfig
  readonly dir: string | null
  readonly env: Readonly<Record<string, string>>
}

export interface MaterializeProfileOptions {
  readonly profilesRoot?: string
  readonly home?: string
  readonly spec?: EngineProfileSpec
}

export function isValidProfileName(name: string): boolean {
  return PROFILE_NAME_RE.test(name) && !name.includes("..")
}

function isSafeSegment(value: string): boolean {
  return SAFE_SEGMENT_RE.test(value) && !value.includes("..")
}

function isSafeRelFile(rel: string): boolean {
  if (!rel || isAbsolute(rel) || rel.includes("\0")) return false
  const parts = rel.split(/[\\/]/)
  return parts.length > 0 && parts.every((part) => isSafeSegment(part))
}

function parseStringEnv(raw: unknown): Readonly<Record<string, string>> | undefined {
  if (!isObject(raw)) return undefined
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (ENV_KEY_RE.test(key) && typeof value === "string") out[key] = value
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function parseSharedSubdirs(raw: unknown): readonly string[] | undefined {
  if (!Array.isArray(raw)) return undefined
  return raw.filter((item): item is string => typeof item === "string" && isSafeSegment(item))
}

export function parseEngineProfiles(raw: unknown): Readonly<Record<string, EngineProfileConfig>> {
  if (!isObject(raw)) return {}
  const profiles: Record<string, EngineProfileConfig> = {}
  for (const [name, entry] of Object.entries(raw)) {
    if (!isValidProfileName(name) || !isObject(entry)) continue
    const vendorRaw =
      typeof entry.vendor === "string" ? entry.vendor : typeof entry.engine === "string" ? entry.engine : ""
    const vendor = vendorRaw.trim()
    if (!VENDOR_SEGMENT_RE.test(vendor)) continue
    const description = typeof entry.description === "string" ? entry.description.trim() : ""
    const sourceDir = typeof entry.sourceDir === "string" ? entry.sourceDir.trim() : ""
    const env = parseStringEnv(entry.env)
    const settings = isObject(entry.settings) ? entry.settings : undefined
    const sharedSubdirs = parseSharedSubdirs(entry.sharedSubdirs)
    profiles[name] = {
      name,
      vendor,
      ...(description ? { description } : {}),
      ...(env ? { env } : {}),
      ...(settings ? { settings } : {}),
      ...(sharedSubdirs !== undefined ? { sharedSubdirs } : {}),
      ...(sourceDir ? { sourceDir } : {}),
    }
  }
  return profiles
}

export function loadEngineProfiles(): Readonly<Record<string, EngineProfileConfig>> {
  return parseEngineProfiles(loadStateFile()[ENGINE_PROFILES_STATE_KEY])
}

export function engineProfileDir(
  vendor: VendorId,
  profileName: string,
  profilesRoot: string = engineProfilesDir(),
): string {
  if (!VENDOR_SEGMENT_RE.test(vendor)) throw new Error(`invalid profile vendor segment: ${vendor}`)
  if (!isValidProfileName(profileName)) throw new Error(`invalid profile name: ${profileName}`)
  return join(profilesRoot, vendor, profileName)
}

export function listProfilesForVendor(
  vendor: VendorId,
  profiles: Readonly<Record<string, EngineProfileConfig>> = loadEngineProfiles(),
  profilesRoot: string = engineProfilesDir(),
): readonly EngineProfileSummary[] {
  const hasDir = Boolean(engineSpec(vendor).profileConfig)
  return Object.values(profiles)
    .filter((profile) => profile.vendor === vendor)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((profile) => ({
      name: profile.name,
      ...(profile.description ? { description: profile.description } : {}),
      ...(hasDir ? { dir: engineProfileDir(vendor, profile.name, profilesRoot) } : {}),
    }))
}

export function resolveEngineProfile(
  vendor: VendorId,
  profileName: string,
  profiles: Readonly<Record<string, EngineProfileConfig>> = loadEngineProfiles(),
): ProfileResolution {
  const trimmed = profileName.trim()
  if (!isValidProfileName(trimmed)) return { ok: false, reason: "invalid_name" }
  const found = profiles[trimmed]
  if (!found) return { ok: false, reason: "not_found" }
  if (found.vendor !== vendor) return { ok: false, reason: "vendor_mismatch", profileVendor: found.vendor }
  return { ok: true, profile: found }
}

function expandHome(raw: string, home: string): string {
  if (raw === "~") return home
  if (raw.startsWith("~/") || raw.startsWith("~\\")) return join(home, raw.slice(2))
  return resolve(raw)
}

function resolveSourceDir(
  spec: EngineProfileSpec,
  profile: EngineProfileConfig,
  profilesRoot: string,
  home: string,
): string {
  if (profile.sourceDir) return expandHome(profile.sourceDir, home)
  const deps: VendorHomeDeps = {
    home: () => home,
    env: (name) => {
      const value = process.env[name]?.trim()
      if (!value) return undefined
      if (pathWithin(profilesRoot, value) !== null) return undefined
      return value
    },
  }
  return spec.defaultSourceDir(deps)
}

function syncSharedSubdir(sourceDir: string, profileDir: string, subdir: string): void {
  if (!isSafeSegment(subdir)) return
  const sourcePath = join(sourceDir, subdir)
  try {
    if (!statSync(sourcePath).isDirectory()) return
  } catch {
    return
  }
  const targetPath = join(profileDir, subdir)
  try {
    lstatSync(targetPath)
    return
  } catch (err) {
    if (!(err instanceof Error && "code" in err && err.code === "ENOENT")) return
  }
  symlinkSync(sourcePath, targetPath, process.platform === "win32" ? "junction" : "dir")
}

function readJsonObject(file: string): { readonly exists: boolean; readonly data: Record<string, unknown> | null } {
  try {
    if (!lstatSync(file).isFile()) return { exists: true, data: null }
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return { exists: false, data: {} }
    return { exists: true, data: null }
  }
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown
    return isObject(parsed) ? { exists: true, data: parsed } : { exists: true, data: null }
  } catch {
    return { exists: true, data: null }
  }
}

function sameJsonShallow(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  for (const key of keysA) {
    if (!Object.hasOwn(b, key)) return false
    if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) return false
  }
  return true
}

function atomicWriteText(file: string, text: string): void {
  const tmp = `${file}.rove-${process.pid}-${randomBytes(6).toString("hex")}.tmp`
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  try {
    writeFileSync(tmp, text, { encoding: "utf8", mode: 0o600, flag: "wx" })
    renameSync(tmp, file)
  } finally {
    try {
      unlinkSync(tmp)
    } catch {}
  }
}

function mergeJsonFileAtomic(
  sourceFile: string,
  targetFile: string,
  overrides?: Readonly<Record<string, unknown>>,
  stray?: Readonly<Record<string, unknown>>,
): void {
  const target = readJsonObject(targetFile)
  if (target.data === null) return
  const source = readJsonObject(sourceFile)
  const base = source.data ?? {}
  const merged: Record<string, unknown> = { ...base, ...target.data, ...(overrides ?? {}) }
  for (const [key, value] of Object.entries(stray ?? {})) {
    if (!Object.hasOwn(base, key) && JSON.stringify(merged[key]) === JSON.stringify(value)) delete merged[key]
  }
  if (!target.exists && Object.keys(merged).length === 0) return
  if (target.exists && sameJsonShallow(target.data, merged)) return
  atomicWriteText(targetFile, `${JSON.stringify(merged, null, 2)}\n`)
}

function mergeTomlSettingsAtomic(file: string, settings: Readonly<Record<string, unknown>>): void {
  let text = ""
  try {
    if (!lstatSync(file).isFile()) return
    text = readFileSync(file, "utf8")
  } catch (err) {
    if (!(err instanceof Error && "code" in err && err.code === "ENOENT")) return
  }
  try {
    const doc = parseToml(text) as Record<string, unknown>
    if (Object.entries(settings).every(([key, value]) => JSON.stringify(doc[key]) === JSON.stringify(value))) return
    atomicWriteText(file, `${stringifyToml({ ...doc, ...settings })}\n`)
  } catch {}
}

export function materializeEngineProfile(
  profile: EngineProfileConfig,
  opts: MaterializeProfileOptions = {},
): MaterializedEngineProfile {
  const spec = opts.spec ?? engineSpec(profile.vendor).profileConfig
  const profilesRoot = opts.profilesRoot ?? engineProfilesDir()
  const customEnv = profile.env ?? {}
  if (!spec) {
    return { profile, dir: null, env: { ...customEnv } }
  }
  const dir = engineProfileDir(profile.vendor, profile.name, profilesRoot)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const sourceDir = resolveSourceDir(spec, profile, profilesRoot, opts.home ?? userHome())
  if (resolve(sourceDir) !== resolve(dir)) {
    const sharedSubdirs = profile.sharedSubdirs ?? spec.sharedSubdirs ?? []
    for (const sub of sharedSubdirs) syncSharedSubdir(sourceDir, dir, sub)
    const settingsFile = spec.settingsFile
    const mergeFiles = spec.mergeJsonFiles ?? []
    for (let i = 0; i < mergeFiles.length; i++) {
      const relFile = mergeFiles[i]
      if (!relFile || !isSafeRelFile(relFile)) continue
      const own = relFile === settingsFile
      const stray = !own && i === 0 ? profile.settings : undefined
      mergeJsonFileAtomic(join(sourceDir, relFile), join(dir, relFile), own ? profile.settings : undefined, stray)
    }
    if (profile.settings && settingsFile && !mergeFiles.includes(settingsFile) && isSafeRelFile(settingsFile)) {
      const file = join(dir, settingsFile)
      if (settingsFile.endsWith(".toml")) mergeTomlSettingsAtomic(file, profile.settings)
      else mergeJsonFileAtomic(file, file, profile.settings)
    }
  }
  const env: Record<string, string> = { ...customEnv, [spec.configDirEnvVar]: dir }
  return { profile, dir, env }
}

export function prepareEngineProfileEnv(
  vendor: VendorId | undefined,
  profileName: string | undefined,
  opts: {
    readonly profiles?: Readonly<Record<string, EngineProfileConfig>>
    readonly profilesRoot?: string
    readonly home?: string
  } = {},
): Readonly<Record<string, string>> {
  if (!vendor || !profileName?.trim()) return {}
  const resolved = resolveEngineProfile(vendor, profileName, opts.profiles)
  if (resolved.ok) {
    return materializeEngineProfile(resolved.profile, {
      profilesRoot: opts.profilesRoot,
      home: opts.home,
    }).env
  }
  if (resolved.reason === "not_found") {
    const trimmed = profileName.trim()
    const spec = engineSpec(vendor).profileConfig
    if (spec && VENDOR_SEGMENT_RE.test(vendor) && isValidProfileName(trimmed)) {
      const dir = engineProfileDir(vendor, trimmed, opts.profilesRoot)
      if (existsSync(dir)) return { [spec.configDirEnvVar]: dir }
    }
  }
  return {}
}

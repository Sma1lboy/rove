import { execFile } from "node:child_process"
import { pbkdf2Sync } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { BrowserCookieError } from "./browser-cookie-types"

const CHROME_SALT = "saltysalt"
const DPAPI_PREFIX = Buffer.from("DPAPI", "ascii")
const WINDOWS_KEY_LEN = 32
const WINDOWS_DPAPI_SCRIPT =
  "Add-Type -AssemblyName System.Security;" +
  "$v=[Console]::In.ReadToEnd();" +
  "$e=[Convert]::FromBase64String($v);" +
  "$p=[Security.Cryptography.ProtectedData]::Unprotect($e,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);" +
  "[Console]::Out.Write([Convert]::ToBase64String($p))"

export interface KeychainExecResult {
  readonly stdout: string
  readonly stderr: string
  readonly code: number | null
}

export type CommandRunner = (
  cmd: string,
  args: readonly string[],
  timeoutMs: number,
  stdin?: string,
) => Promise<KeychainExecResult>

export interface KeychainCandidate {
  readonly service: string
  readonly account: string
}

interface NativeKeychainResult {
  readonly ok: boolean
  readonly value?: string
  readonly code?: "NOT_FOUND" | "DENIED" | "ERROR"
  readonly status?: number
}

interface NativeKeychainAddon {
  getGenericPassword(service: string, account: string): Promise<NativeKeychainResult>
}

let cachedNativeDir: string | null = null
let cachedAddon: NativeKeychainAddon | null | undefined

export function registerKeychainNativeDir(dir: string): void {
  cachedNativeDir = dir
  cachedAddon = undefined
}

function loadNativeKeychainAddon(): NativeKeychainAddon | null {
  if (process.platform !== "darwin") return null
  if (cachedAddon !== undefined) return cachedAddon
  const candidates = [
    ...(cachedNativeDir ? [join(cachedNativeDir, "rove-keychain.node")] : []),
    join(__dirname, "native", "rove-keychain.node"),
    join(process.resourcesPath ?? "", "native", "rove-keychain.node"),
  ]
  const req = createRequire(import.meta.url)
  for (const candidate of candidates) {
    if (!candidate || !existsSync(candidate)) continue
    try {
      const mod = req(candidate) as Partial<NativeKeychainAddon>
      if (typeof mod?.getGenericPassword === "function") {
        cachedAddon = mod as NativeKeychainAddon
        return cachedAddon
      }
    } catch {}
  }
  cachedAddon = null
  return null
}

export function defaultRunCommand(
  cmd: string,
  args: readonly string[],
  timeoutMs: number,
  stdin?: string,
): Promise<KeychainExecResult> {
  return new Promise((done) => {
    const child = execFile(cmd, [...args], { encoding: "utf8", timeout: timeoutMs }, (err, stdout, stderr) => {
      if (!err) return done({ stdout: String(stdout ?? ""), stderr: String(stderr ?? ""), code: 0 })
      const code = typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : null
      done({ stdout: String(stdout ?? ""), stderr: String(stderr || err.message || ""), code })
    })
    if (stdin !== undefined && child.stdin) {
      child.stdin.end(stdin)
    }
  })
}

export function deriveChromeKey(password: string, platform: NodeJS.Platform = process.platform): Buffer {
  return pbkdf2Sync(password, CHROME_SALT, platform === "darwin" ? 1003 : 1, 16, "sha1")
}

async function readMacKeychainViaCli(
  candidate: KeychainCandidate,
  runCommand: CommandRunner,
): Promise<NativeKeychainResult & { readonly message?: string }> {
  const res = await runCommand(
    "security",
    ["find-generic-password", "-w", "-s", candidate.service, "-a", candidate.account],
    60_000,
  )
  if (res.code === 0) return { ok: true, value: res.stdout.replace(/\r?\n$/, "") }
  const errText = res.stderr.trim()
  if (res.code === 128 || res.code === 36 || res.code === 51 || /cancel|denied|not allowed/i.test(errText)) {
    return { ok: false, code: "DENIED", message: errText }
  }
  if (res.code === 44 || /could not be found/i.test(errText)) {
    return { ok: false, code: "NOT_FOUND", message: errText }
  }
  return { ok: false, code: "ERROR", message: errText }
}

export async function readMacKeychainSecret(
  candidates: readonly KeychainCandidate[],
  opts?: { readonly runCommand?: CommandRunner; readonly useNativeAddon?: boolean },
): Promise<string> {
  const addon = opts?.useNativeAddon === false || opts?.runCommand ? null : loadNativeKeychainAddon()
  const runCommand = opts?.runCommand ?? defaultRunCommand
  let lastNotFound = false
  let lastMessage = ""

  for (const candidate of candidates) {
    const res = addon
      ? await addon.getGenericPassword(candidate.service, candidate.account)
      : await readMacKeychainViaCli(candidate, runCommand)
    if (res.ok && typeof res.value === "string") return res.value
    if (res.code === "DENIED") {
      throw new BrowserCookieError("KEYCHAIN_DENIED", "macOS Keychain access was cancelled or denied")
    }
    if (res.code === "NOT_FOUND") {
      lastNotFound = true
      continue
    }
    lastMessage =
      ("message" in res && typeof res.message === "string" && res.message) ||
      `Keychain status ${res.status ?? "unknown"}`
  }

  if (lastNotFound) {
    const label = candidates[0]?.service ?? "Safe Storage"
    throw new BrowserCookieError("KEYCHAIN_NOT_FOUND", `${label} item was not found in macOS Keychain`)
  }
  throw new BrowserCookieError("KEYCHAIN_ERROR", lastMessage || "Failed to read browser key from macOS Keychain")
}

export async function readLinuxSecret(application: string, runCommand: CommandRunner): Promise<string | null> {
  const res = await runCommand("secret-tool", ["lookup", "application", application], 10_000)
  const value = res.code === 0 ? res.stdout.replace(/\r?\n$/, "") : ""
  return value.length > 0 ? value : null
}

export function decodeWindowsWrappedKey(localStateRaw: string): Buffer {
  let parsed: { os_crypt?: { encrypted_key?: unknown; app_bound_encrypted_key?: unknown } }
  try {
    parsed = JSON.parse(localStateRaw) as typeof parsed
  } catch (err) {
    throw new BrowserCookieError("READ_FAILED", err instanceof Error ? err.message : "Invalid Local State JSON")
  }
  if (typeof parsed.os_crypt?.app_bound_encrypted_key === "string" && parsed.os_crypt.app_bound_encrypted_key) {
    throw new BrowserCookieError(
      "APP_BOUND_UNSUPPORTED",
      "This Windows Chromium browser uses App-Bound Encryption, which blocks other apps from reading its cookies",
    )
  }
  const encoded = parsed.os_crypt?.encrypted_key
  if (typeof encoded !== "string" || !encoded) {
    throw new BrowserCookieError("KEYCHAIN_NOT_FOUND", "Windows Local State has no encrypted_key")
  }
  const wrapped = Buffer.from(encoded, "base64")
  if (!wrapped.subarray(0, DPAPI_PREFIX.length).equals(DPAPI_PREFIX)) {
    throw new BrowserCookieError("READ_FAILED", "Unexpected Windows encrypted_key format")
  }
  return wrapped.subarray(DPAPI_PREFIX.length)
}

export async function readWindowsChromiumKey(
  localStatePath: string,
  runCommand: CommandRunner = defaultRunCommand,
): Promise<Buffer> {
  let raw: string
  try {
    raw = readFileSync(localStatePath, "utf8")
  } catch (err) {
    throw new BrowserCookieError("READ_FAILED", err instanceof Error ? err.message : String(err))
  }
  const wrapped = decodeWindowsWrappedKey(raw)
  const systemRoot = process.env.SystemRoot ?? process.env.WINDIR
  const powershell = systemRoot ? `${systemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe` : "powershell.exe"
  const res = await runCommand(
    powershell,
    ["-NoLogo", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", WINDOWS_DPAPI_SCRIPT],
    15_000,
    wrapped.toString("base64"),
  )
  if (res.code !== 0) {
    throw new BrowserCookieError("KEYCHAIN_ERROR", res.stderr.trim() || "Failed to unwrap Windows DPAPI key")
  }
  const plain = Buffer.from(res.stdout.trim(), "base64")
  if (plain.length !== WINDOWS_KEY_LEN) {
    throw new BrowserCookieError("READ_FAILED", "Unwrapped Windows DPAPI key has unexpected length")
  }
  return plain
}

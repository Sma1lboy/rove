import { spawn } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statfsSync, writeFileSync } from "node:fs"
import { arch, homedir, platform } from "node:os"
import { basename, delimiter, dirname, join, resolve } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { fileURLToPath } from "node:url"
import { BridgeError } from "../protocol.ts"
import type { Args, OpTable } from "./types.ts"
import { type VoiceHealth, voiceDir, voiceHealth, voicePort } from "./voice.ts"

const LOCAL_BYTES = 3.5 * 1024 ** 3
const SPAWN_GAP_MS = 30_000
const REVIVE_POLLS = 60
const TEXT_MAX = 300

function voiceCodeDir(): string | null {
  const here = fileURLToPath(import.meta.url)
  const candidates = [resolve(here, "../../../../../scripts/voice"), resolve(here, "../../voice")]
  return candidates.find((dir) => existsSync(join(dir, "asr_server.py"))) ?? null
}

function findUv(): string | null {
  const dirs = [
    ...(process.env.PATH ?? "").split(delimiter),
    join(homedir(), ".local/bin"),
    join(homedir(), ".cargo/bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
  ]
  return dirs.map((dir) => join(dir, "uv")).find((path) => path.startsWith("/") && existsSync(path)) ?? null
}

const venvDir = () => join(voiceDir(), "venv")

function readJson<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T
  } catch {
    return null
  }
}

function alive(pid: number | undefined): boolean {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

type VoiceBackend = "off" | "local" | "cloud"

interface VoiceConfig {
  readonly backend?: VoiceBackend
  readonly cloudSaved?: { readonly baseURL?: string; readonly model?: string }
  readonly model?: string
  readonly baseURL?: string
  readonly apiKey?: string
  readonly apiKeyEnv?: string
  readonly [key: string]: unknown
}

function cloudEndpoint(config: VoiceConfig): { baseURL: string; model: string } {
  const from = config.backend === "cloud" ? config : (config.cloudSaved ?? {})
  return { baseURL: String(from.baseURL ?? ""), model: String(from.model ?? "") }
}

const configPath = () => join(voiceDir(), "config.json")
export const readConfig = (): VoiceConfig => readJson<VoiceConfig>(configPath()) ?? {}

export function writeConfig(config: VoiceConfig): void {
  mkdirSync(voiceDir(), { recursive: true })
  writeFileSync(configPath(), `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 })
  chmodSync(configPath(), 0o600)
}

type InstallPhase = "idle" | "running" | "done" | "failed"

interface InstallState {
  readonly phase: InstallPhase
  readonly line: string | null
}

function installState(): InstallState {
  const job = readJson<{ pid?: number }>(join(voiceDir(), "install.json"))
  if (!job) return { phase: "idle", line: null }
  let log = ""
  try {
    log = readFileSync(join(voiceDir(), "install.log"), "utf8")
  } catch {}
  const lines = log
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter(Boolean)
  const exit = lines.findLast((l) => l.startsWith("__exit "))
  const last = lines.findLast((l) => !l.startsWith("__exit ")) ?? null
  if (exit) return { phase: exit === "__exit 0" ? "done" : "failed", line: last }
  if (alive(job.pid)) return { phase: "running", line: last }
  return { phase: "failed", line: last ?? "the install stopped before it finished" }
}

interface VoiceSetup {
  readonly localSupported: boolean
  readonly uv: boolean
  readonly freeBytes: number | null
  readonly localInstalled: boolean
  readonly install: InstallState
  readonly backend: VoiceBackend
  readonly cloud: { readonly baseURL: string; readonly model: string; readonly hasKey: boolean } | null
  readonly blocked: string | null
}

function freeBytes(): number | null {
  try {
    const fs = statfsSync(homedir())
    return fs.bavail * fs.bsize
  } catch {
    return null
  }
}

function voiceSetup(): VoiceSetup {
  const config = readConfig()
  const localSupported = platform() === "darwin" && arch() === "arm64"
  const uv = findUv() !== null
  const free = freeBytes()
  const localInstalled = existsSync(join(voiceDir(), "installed.json"))
  const hasKey = Boolean(config.apiKey || (config.apiKeyEnv && process.env[config.apiKeyEnv]))
  const backend: VoiceBackend =
    config.backend === "cloud" || config.backend === "off"
      ? config.backend
      : localInstalled || config.backend
        ? "local"
        : "off"
  const endpoint = cloudEndpoint(config)
  const blocked = !voiceCodeDir()
    ? "this Rove build does not include the voice sidecar"
    : !localSupported
      ? "the local recognizer needs an Apple Silicon Mac; a cloud endpoint works here"
      : !uv
        ? "uv is not installed: curl -LsSf https://astral.sh/uv/install.sh | sh"
        : free !== null && free < LOCAL_BYTES && !localInstalled
          ? `the local model needs ~3.5 GB free; ${(free / 1024 ** 3).toFixed(1)} GB is`
          : null
  return {
    localSupported,
    uv,
    freeBytes: free,
    localInstalled,
    install: installState(),
    backend,
    cloud: endpoint.baseURL || hasKey ? { baseURL: endpoint.baseURL, model: endpoint.model, hasKey } : null,
    blocked,
  }
}

export const configured = (setup: VoiceSetup): boolean =>
  setup.backend === "cloud" ? setup.cloud?.hasKey === true : setup.backend === "local" && setup.localInstalled

function uvEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ROVE_VOICE_HOME: voiceDir(),
    ROVE_VOICE_PORT: String(voicePort()),
    UV_PROJECT_ENVIRONMENT: venvDir(),
  }
}

function detached(command: string, args: readonly string[], log: string): number | undefined {
  mkdirSync(voiceDir(), { recursive: true })
  const out = openSync(join(voiceDir(), log), "a")
  const child = spawn(command, args, { detached: true, stdio: ["ignore", out, out], env: uvEnv() })
  child.unref()
  return child.pid
}

let lastSpawn = 0

function startSidecar(force = false): boolean {
  const code = voiceCodeDir()
  const uv = findUv()
  if (!code || !uv || !existsSync(venvDir())) return false
  if (!force && Date.now() - lastSpawn < SPAWN_GAP_MS) return false
  lastSpawn = Date.now()
  detached(
    uv,
    ["run", "--frozen", "--no-sync", "--project", code, "python", join(code, "asr_server.py")],
    "sidecar.log",
  )
  return true
}

export async function reviveSidecar(): Promise<boolean> {
  if (!configured(voiceSetup())) return false
  if (!(await voiceHealth()).up) startSidecar()
  for (let i = 0; i < REVIVE_POLLS; i++) {
    if ((await voiceHealth()).ready) return true
    await sleep(500)
  }
  return false
}

async function stopSidecar(): Promise<void> {
  const pid = Number(readJson<number>(join(voiceDir(), "sidecar.pid")) ?? 0)
  if (!alive(pid)) return
  process.kill(pid, "SIGTERM")
  for (let i = 0; i < 25 && (await voiceHealth()).up; i++) await sleep(200)
}

async function restartSidecar(): Promise<void> {
  await stopSidecar()
  if (configured(voiceSetup())) startSidecar(true)
}

export function modelRepoDir(snapshot: unknown): string | null {
  if (typeof snapshot !== "string") return null
  const repo = resolve(snapshot, "../..")
  const shaped = basename(dirname(snapshot)) === "snapshots" && basename(repo).startsWith("models--")
  return shaped && basename(dirname(repo)) === "hub" ? repo : null
}

function startInstall(local: boolean): void {
  const code = voiceCodeDir()
  const uv = findUv()
  if (!code || !uv) throw new BridgeError("VOICE_SETUP", voiceSetup().blocked ?? "cannot install here")
  if (installState().phase === "running") return
  const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`
  const steps = [
    `${q(uv)} sync --frozen --project ${q(code)}${local ? " --extra local" : ""}`,
    ...(local
      ? [`${q(uv)} run --frozen --no-sync --project ${q(code)} python ${q(join(code, "fetch_model.py"))}`]
      : []),
  ]
  writeFileSync(join(voiceDir(), "install.log"), "")
  const script = `( set -e; ${steps.join("; ")} ); echo "__exit $?"`
  const pid = detached("/bin/sh", ["-c", script], "install.log")
  writeFileSync(join(voiceDir(), "install.json"), JSON.stringify({ pid, local, at: Date.now() }))
}

export interface VoiceStatus extends VoiceHealth {
  readonly port: number
  readonly available: boolean
  readonly setup: VoiceSetup
}

async function status(): Promise<VoiceStatus> {
  const health = await voiceHealth()
  const setup = voiceSetup()
  if (!health.up && configured(setup)) startSidecar()
  const available = setup.backend !== "off" && (health.up || configured(setup))
  return { ...health, port: voicePort(), available, setup }
}

function httpUrl(raw: string): string {
  try {
    const url = new URL(raw)
    if (url.protocol === "https:" || url.protocol === "http:") return url.toString().replace(/\/$/, "")
  } catch {}
  throw new BridgeError("BAD_ARGS", "baseURL must be an http(s) URL")
}

const text = (a: Args, name: string): string | undefined => {
  const value = a[name]
  if (value === undefined || value === "") return undefined
  if (typeof value !== "string" || value.length > TEXT_MAX) throw new BridgeError("BAD_ARGS", `${name} must be text`)
  return value.trim()
}

export function configuredAs(now: VoiceConfig, a: Args): VoiceConfig {
  const backend = (["off", "local", "cloud"] as const).find((name) => name === a.backend)
  if (!backend) throw new BridgeError("BAD_ARGS", "backend must be off, local or cloud")
  const saved = cloudEndpoint(now)
  const { baseURL: _b, model: _m, cloudSaved: _c, ...rest } = now
  let next: VoiceConfig
  if (backend === "cloud") {
    const baseURL = httpUrl(text(a, "baseURL") ?? saved.baseURL)
    const model = text(a, "model") ?? saved.model
    if (!model) throw new BridgeError("BAD_ARGS", "model is required")
    const apiKey = text(a, "apiKey") ?? now.apiKey
    if (!apiKey && !now.apiKeyEnv) throw new BridgeError("BAD_ARGS", "apiKey is required")
    next = { ...rest, backend, baseURL, model, ...(apiKey ? { apiKey } : {}) }
  } else {
    next = { ...rest, backend, ...(saved.baseURL ? { cloudSaved: saved } : {}) }
  }
  return next
}

export function withoutCloud(now: VoiceConfig): VoiceConfig {
  const { apiKey: _k, cloudSaved: _c, ...rest } = now
  if (rest.backend !== "cloud") return rest
  const { baseURL: _b, model: _m, ...kept } = rest
  return { ...kept, backend: "off" }
}

export const voiceSetupOps: OpTable = {
  "voice.status": {
    kind: "read",
    destructive: false,
    wraps: "GET :8791/health of scripts/voice/asr_server.py, plus what this host can set up (starts a set-up sidecar)",
    run: status,
  },
  "voice.install": {
    kind: "write",
    destructive: false,
    wraps: "uv sync --extra local + fetch_model.py in scripts/voice, as a detached job (voice.status reports it)",
    async run() {
      const setup = voiceSetup()
      if (setup.blocked) throw new BridgeError("VOICE_SETUP", setup.blocked)
      startInstall(true)
      return status()
    },
  },
  "voice.configure": {
    kind: "write",
    destructive: false,
    wraps: "write <ROVE_HOME>/.rove/voice/config.json (0600) and restart the sidecar on it",
    async run(a: Args) {
      const now = readConfig()
      const next = configuredAs(now, a)
      const backend = next.backend
      writeConfig(next)
      if (backend === "cloud" && !existsSync(venvDir())) startInstall(false)
      else await restartSidecar()
      return status()
    },
  },
  "voice.uninstall": {
    kind: "write",
    destructive: true,
    wraps: "remove the local model's Hugging Face repo and, unless a cloud endpoint is in use, the sidecar environment",
    async run() {
      if (installState().phase === "running") throw new BridgeError("VOICE_SETUP", "an install is still running")
      const now = readConfig()
      const cloud = voiceSetup().backend === "cloud"
      if (!cloud) {
        writeConfig({ ...now, backend: "off" })
        await stopSidecar()
        rmSync(venvDir(), { recursive: true, force: true })
      }
      const repo = modelRepoDir(readJson<{ path?: unknown }>(join(voiceDir(), "installed.json"))?.path)
      if (repo) rmSync(repo, { recursive: true, force: true })
      for (const file of ["installed.json", "install.json", "install.log"])
        rmSync(join(voiceDir(), file), { force: true })
      return status()
    },
  },
  "voice.forgetCloud": {
    kind: "write",
    destructive: true,
    wraps: "drop the cloud endpoint and its API key from <ROVE_HOME>/.rove/voice/config.json",
    async run() {
      const now = readConfig()
      writeConfig(withoutCloud(now))
      if (now.backend === "cloud") await stopSidecar()
      return status()
    },
  },
}

import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { roveStateDir } from "../env.ts"
import { roveCliInvocation } from "../lib/node/process/invocation.ts"
import { quoteShellArgv } from "../lib/pure/shell-command.ts"
import { discoverMachine, learnedFrom } from "./discover.ts"
import {
  type MachineConfig,
  type MachineEntry,
  addMachine,
  getMachine,
  listMachines,
  removeMachine,
  updateMachine,
} from "./registry.ts"
import { daytonaDriver } from "./sandboxes/daytona.ts"
import { e2bDriver } from "./sandboxes/e2b.ts"
import {
  SANDBOX_PROVIDERS,
  SANDBOX_SIZES,
  type SandboxDriver,
  type SandboxKeySource,
  type SandboxProvider,
  type SandboxSize,
  isSandboxProvider,
  isSandboxSize,
} from "./sandboxes/types.ts"
import { NO_WAKE, sandboxExecShim } from "./ssh-args.ts"

export { SANDBOX_PROVIDERS, SANDBOX_SIZES, isSandboxProvider, isSandboxSize }
export type { SandboxKeySource, SandboxProvider, SandboxSize }
export type E2bKeySource = SandboxKeySource

export const SANDBOX_TIMEOUT_MS = 60 * 60_000
const INSTALL_TIMEOUT_MS = 5 * 60_000

const DRIVERS: Readonly<Record<SandboxProvider, SandboxDriver>> = {
  e2b: e2bDriver,
  daytona: daytonaDriver,
}

interface SandboxSettings {
  readonly apiKey?: string
  readonly github?: boolean
  readonly size?: SandboxSize
}

export interface SandboxStatus {
  readonly key: SandboxKeySource | null
  readonly github: boolean | null
  readonly size?: SandboxSize
}

const settingsFile = (provider: SandboxProvider): string => join(roveStateDir(), `${provider}.json`)

function readSettings(provider: SandboxProvider): SandboxSettings {
  try {
    const raw = JSON.parse(readFileSync(settingsFile(provider), "utf8")) as {
      apiKey?: unknown
      github?: unknown
      size?: unknown
    }
    return {
      ...(typeof raw.apiKey === "string" && raw.apiKey ? { apiKey: raw.apiKey } : {}),
      ...(typeof raw.github === "boolean" ? { github: raw.github } : {}),
      ...(isSandboxSize(raw.size) ? { size: raw.size } : {}),
    }
  } catch {
    return {}
  }
}

function writeSettings(
  provider: SandboxProvider,
  patch: SandboxSettings,
  base: SandboxSettings = readSettings(provider),
): void {
  const file = settingsFile(provider)
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  writeFileSync(file, `${JSON.stringify({ ...base, ...patch }, null, 2)}\n`, { mode: 0o600 })
  chmodSync(file, 0o600)
}

function envLine(provider: SandboxProvider): string | undefined {
  const file = join(homedir(), ".env")
  if (!existsSync(file)) return undefined
  const name = DRIVERS[provider].keyEnv
  const match = new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=\\s*["']?([^"'\\s#]+)`, "m").exec(
    readFileSync(file, "utf8"),
  )
  return match?.[1]
}

function keyOf(provider: SandboxProvider): { readonly key: string; readonly source: SandboxKeySource } | undefined {
  const driver = DRIVERS[provider]
  const fromEnv = process.env[driver.keyEnv]?.trim()
  if (fromEnv) return { key: fromEnv, source: "env" }
  const saved = readSettings(provider).apiKey
  if (saved) return { key: saved, source: "saved" }
  const fromFile = envLine(provider)
  return fromFile ? { key: fromFile, source: "dotenv" } : undefined
}

export function sandboxLabel(provider: SandboxProvider): string {
  return DRIVERS[provider].label
}

export function sandboxKeyEnv(provider: SandboxProvider): string {
  return DRIVERS[provider].keyEnv
}

export function sandboxKeyHint(provider: SandboxProvider): string {
  return DRIVERS[provider].keyHint
}

export function sandboxMissingKey(provider: SandboxProvider): string {
  const driver = DRIVERS[provider]
  return `no ${driver.label} key: run \`rove machine sandbox login ${provider}\` or set ${driver.keyEnv}`
}

export const sandboxApiKey = (provider: SandboxProvider): string | undefined => keyOf(provider)?.key

export function sandboxStatus(provider: SandboxProvider): SandboxStatus {
  const base = { key: keyOf(provider)?.source ?? null, github: readSettings(provider).github ?? null }
  if (provider === "e2b") return base
  return { ...base, size: readSettings(provider).size ?? "medium" }
}

export const e2bApiKey = (): string | undefined => sandboxApiKey("e2b")

export function e2bStatus(): { readonly key: SandboxKeySource | null; readonly github: boolean | null } {
  const status = sandboxStatus("e2b")
  return { key: status.key, github: status.github }
}

export async function saveSandboxKey(provider: SandboxProvider, raw: string): Promise<void> {
  const apiKey = raw.trim()
  if (!apiKey) throw new Error(`the ${DRIVERS[provider].label} key is empty`)
  await DRIVERS[provider].verifyKey(apiKey)
  writeSettings(provider, { apiKey })
}

export async function saveE2bKey(raw: string): Promise<void> {
  await saveSandboxKey("e2b", raw)
}

export function forgetSandboxKey(provider: SandboxProvider): void {
  const open = listMachines().filter((m) => m.sandbox?.provider === provider).length
  if (open > 0) {
    throw new Error(
      `${open} sandbox${open === 1 ? " is" : "es are"} still open, and without the key Rove cannot reach or close ${open === 1 ? "it" : "them"}: close ${open === 1 ? "it" : "them"} first`,
    )
  }
  const { apiKey: _, ...rest } = readSettings(provider)
  writeSettings(provider, {}, rest)
}

export function forgetE2bKey(): void {
  forgetSandboxKey("e2b")
}

export function setSandboxGithub(provider: SandboxProvider, allow: boolean): void {
  writeSettings(provider, { github: allow })
}

export function setE2bGithub(allow: boolean): void {
  setSandboxGithub("e2b", allow)
}

export function setSandboxSize(size: SandboxSize): void {
  writeSettings("daytona", { size })
}

export function sandboxGithubAllowed(provider: SandboxProvider): boolean {
  return readSettings(provider).github === true
}

export function noGithubInSandbox(provider: SandboxProvider): string {
  const label = DRIVERS[provider].label
  return `this machine's GitHub login is not passed into ${label} sandboxes, so a private repo cannot clone there and a branch cannot be pushed from it. Allow it with \`rove machine sandbox github allow\` or in Connectors → ${label}; it applies to sandboxes opened after that`
}

export const NO_GITHUB_IN_SANDBOX = noGithubInSandbox("e2b")

function hubGithubToken(): string | undefined {
  const res = spawnSync("gh", ["auth", "token"], { encoding: "utf8", timeout: 10_000 })
  return res.status === 0 ? res.stdout.trim() || undefined : undefined
}

export async function createSandboxMachine(
  opts: {
    readonly provider?: SandboxProvider
    readonly size?: SandboxSize
    readonly home?: string
    readonly onProgress?: (line: string) => void
  } = {},
): Promise<MachineEntry> {
  const provider = opts.provider ?? "e2b"
  const driver = DRIVERS[provider]
  const apiKey = sandboxApiKey(provider)
  if (!apiKey) throw new Error(sandboxMissingKey(provider))
  const settings = readSettings(provider)
  const token = settings.github === true ? hubGithubToken() : undefined
  const size = provider === "daytona" ? (opts.size ?? settings.size ?? "medium") : undefined
  const created = await driver.create(apiKey, {
    ...(token ? { githubToken: token } : {}),
    ...(size ? { size } : {}),
    ...(opts.onProgress ? { onProgress: opts.onProgress } : {}),
  })
  const alias = `${driver.aliasPrefix}-${created.id.slice(0, 8)}`
  try {
    opts.onProgress?.(`installing Rove in sandbox ${alias}`)
    const setup = driver.setupCommand(token ? { githubToken: token } : {})
    const result = await created.session.run(setup, { timeoutMs: INSTALL_TIMEOUT_MS })
    if (result.exitCode !== 0) {
      const tail = result.output.trim().split("\n").slice(-4).join("\n")
      throw new Error(`installing Rove in sandbox ${alias} failed (exit ${result.exitCode})${tail ? `: ${tail}` : ""}`)
    }
    const shim = sandboxExecShim(alias, opts.home)
    mkdirSync(dirname(shim), { recursive: true, mode: 0o700 })
    writeFileSync(shim, shimScript(provider), { mode: 0o700 })
    const config: MachineConfig = {
      host: created.id,
      auth: { kind: "key" },
      sandbox: { provider, id: created.id },
    }
    const found = await discoverMachine(alias, config, opts)
    if (!found.ok) throw new Error(`sandbox ${alias} did not start Rove: ${found.message}`)
    const full: MachineConfig = { ...config, ...learnedFrom(found) }
    addMachine(alias, full)
    return { alias, ...full }
  } catch (err) {
    await created.close().catch(() => undefined)
    throw err
  }
}

function shimScript(provider: SandboxProvider): string {
  return [
    "#!/bin/sh",
    `exec ${quoteShellArgv([
      ...roveCliInvocation({ sameInstall: true }),
      "machine",
      "sandbox-exec",
      "--provider",
      provider,
    ])} "$@"`,
    "",
  ].join("\n")
}

export function ownSandbox(alias: string, added: unknown): void {
  const { taskId, remoteTaskId } = (added ?? {}) as { taskId?: unknown; remoteTaskId?: unknown }
  const sandbox = getMachine(alias)?.sandbox
  if (!sandbox || typeof taskId !== "string") return
  updateMachine(alias, {
    sandbox: { ...sandbox, owner: taskId, ...(typeof remoteTaskId === "string" ? { ownerRemote: remoteTaskId } : {}) },
  })
}

export async function disposeSandboxMachine(alias: string): Promise<void> {
  const config = getMachine(alias)
  if (!config?.sandbox) return
  try {
    const provider = config.sandbox.provider
    if (!isSandboxProvider(provider)) throw new Error(`unknown sandbox provider "${String(provider)}"`)
    const apiKey = sandboxApiKey(provider)
    if (!apiKey) throw new Error(sandboxMissingKey(provider))
    await DRIVERS[provider].kill(apiKey, config.sandbox.id)
  } catch (err) {
    const closeFailed = err instanceof Error ? err.message : String(err)
    updateMachine(alias, { sandbox: { ...config.sandbox, closeFailed } })
    throw err
  }
  removeMachine(alias)
}

export function sandboxesRoveStops(): string[] {
  return listMachines().flatMap(({ alias, sandbox }) =>
    isSandboxProvider(sandbox?.provider) && DRIVERS[sandbox.provider].idle ? [alias] : [],
  )
}

type Idle = NonNullable<SandboxDriver["idle"]>

async function onIdle<T>(alias: string, act: (idle: Idle, apiKey: string, id: string) => Promise<T>) {
  const sandbox = getMachine(alias)?.sandbox
  if (!sandbox || !isSandboxProvider(sandbox.provider)) return undefined
  const { idle } = DRIVERS[sandbox.provider]
  const apiKey = sandboxApiKey(sandbox.provider)
  return idle && apiKey ? act(idle, apiKey, sandbox.id) : undefined
}

export const keepSandboxAwake = (alias: string): Promise<void> =>
  onIdle(alias, (idle, apiKey, id) => idle.renew(apiKey, id))

export const stopSandbox = (alias: string): Promise<void> => onIdle(alias, (idle, apiKey, id) => idle.stop(apiKey, id))

export const sandboxKeptUntil = async (alias: string): Promise<string | null> =>
  (await onIdle(alias, (idle, apiKey, id) => idle.keptUntil(apiKey, id))) ?? null

async function runningSandboxIds(provider: SandboxProvider): Promise<Set<string>> {
  const apiKey = sandboxApiKey(provider)
  if (!apiKey) throw new Error(sandboxMissingKey(provider))
  return DRIVERS[provider].running(apiKey)
}

export async function sandboxRunning(alias: string): Promise<boolean> {
  const sandbox = getMachine(alias)?.sandbox
  if (!sandbox || !isSandboxProvider(sandbox.provider)) return false
  return (await runningSandboxIds(sandbox.provider)).has(sandbox.id)
}

export async function pruneSandboxMachines(): Promise<MachineEntry[]> {
  const boxes = listMachines().filter((m) => m.sandbox)
  if (boxes.length === 0) return boxes
  const live = new Map<SandboxProvider, Set<string>>()
  for (const provider of new Set(boxes.map((m) => m.sandbox?.provider))) {
    if (!provider || !isSandboxProvider(provider) || !sandboxApiKey(provider)) continue
    live.set(provider, await runningSandboxIds(provider))
  }
  const kept = (m: MachineEntry): boolean => {
    const sandbox = m.sandbox
    if (!sandbox || !isSandboxProvider(sandbox.provider)) return true
    const ids = live.get(sandbox.provider)
    return !ids || ids.has(sandbox.id)
  }
  for (const m of boxes) if (!kept(m)) removeMachine(m.alias)
  return boxes.filter(kept)
}

export const SANDBOX_EXEC_USAGE =
  "usage: rove machine sandbox-exec [-t] [--no-wake] [--provider e2b|daytona] <sandbox-id> <command>\n"

export function parseSandboxExecArgs(argv: readonly string[]):
  | {
      readonly tty: boolean
      readonly id: string
      readonly command: string
      readonly provider?: SandboxProvider
      readonly wake?: false
    }
  | { readonly help: true }
  | string {
  const rest = [...argv]
  let tty = false
  let provider: SandboxProvider | undefined
  let wake = true
  while (rest[0]?.startsWith("-")) {
    const flag = rest.shift() as string
    if (flag === "--") break
    if (flag === "-h" || flag === "--help") return { help: true }
    if (flag === "-t") {
      tty = true
      continue
    }
    if (flag === NO_WAKE) {
      wake = false
      continue
    }
    const eq = flag.indexOf("=")
    const name = eq === -1 ? flag : flag.slice(0, eq)
    if (name === "--provider") {
      const value = eq === -1 ? rest.shift() : flag.slice(eq + 1)
      if (!isSandboxProvider(value)) return `unknown provider "${value ?? ""}"`
      provider = value
      continue
    }
    return `unknown flag "${flag}"`
  }
  const [id, ...words] = rest
  if (!id || words.length === 0) return "needs a sandbox id and a command"
  return { tty, id, command: words.join(" "), ...(provider ? { provider } : {}), ...(wake ? {} : { wake }) }
}

export async function sandboxExec(argv: readonly string[]): Promise<number> {
  const args = parseSandboxExecArgs(argv)
  if (typeof args === "string") {
    process.stderr.write(`rove machine sandbox-exec: ${args}\n${SANDBOX_EXEC_USAGE}`)
    return 255
  }
  if ("help" in args) {
    process.stdout.write(SANDBOX_EXEC_USAGE)
    return 0
  }
  const { tty, id, command, provider = "e2b", wake } = args
  try {
    const driver = DRIVERS[provider]
    const apiKey = sandboxApiKey(provider)
    if (!apiKey) throw new Error(sandboxMissingKey(provider))
    const session = await driver.connect(apiKey, id, { wake })
    return tty ? await session.tty(command) : await session.piped(command)
  } catch (err) {
    process.stderr.write(`rove: sandbox ${id}: ${err instanceof Error ? err.message : String(err)}\n`)
    return 255
  }
}

import { spawnSync } from "node:child_process"
import { statSync } from "node:fs"
import path from "node:path"
import { probe } from "@sma1lboy/rove-core/lib/node/process/probe.ts"
import { whichNow } from "@sma1lboy/rove-core/lib/node/process/which.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { resolveSessionShell } from "@sma1lboy/rove-daemon/daemon/infra/platform-shell.js"
import { listPresetIds } from "../core/engine-presets"
import { engineEntry } from "../core/registry"
import { interactiveEngineCommand } from "../session/interactive-command"
import type {
  BinaryStatus,
  BobAccount,
  ClaudeAccount,
  CodexAccount,
  CopilotAccount,
  DetectDeps,
  KimiAccount,
} from "./account-detect"
import { installedEngineIds } from "./account-detect"

export type EngineAccount = BobAccount | ClaudeAccount | CodexAccount | CopilotAccount | KimiAccount

export interface EngineStatus {
  readonly vendor: VendorId
  readonly binary: BinaryStatus
  readonly account: EngineAccount | null
  readonly accountError?: string
  readonly version?: string
}

export interface EngineStatusDeps {
  which(bin: string): string | null | Promise<string | null>
  command(vendor: VendorId): readonly string[]
  accountDeps?: DetectDeps
}

function whichOnPath(bin: string): string | null {
  const found = whichNow(bin)
  if (found !== undefined) return found
  const out = spawnSync(process.platform === "win32" ? "where" : "which", [bin], { encoding: "utf8" })
  if (out.status !== 0) return null
  return (
    out.stdout
      .split("\n")
      .map((l) => l.trim())
      .find(Boolean) ?? null
  )
}

const LOGIN_PROBE_MS = 5000
const MARK = "__rove_which__"

async function whichInLoginShell(bin: string): Promise<string | null> {
  const quoted = `'${bin.replaceAll("'", `'\\''`)}'`
  const script = `printf '\\n${MARK}%s\\n' "$(command -v ${quoted})"`
  const { stdout } = await probe(resolveSessionShell(), ["-ilc", script], LOGIN_PROBE_MS).catch(() => ({ stdout: "" }))
  const line = stdout.split("\n").find((l) => l.startsWith(MARK))
  return line?.slice(MARK.length).trim() || null
}

export const findProgram = (bin: string): string | null | Promise<string | null> =>
  whichOnPath(bin) ?? (process.platform === "win32" ? null : whichInLoginShell(bin))

const defaultDeps: EngineStatusDeps = {
  which: findProgram,
  command: (vendor) => interactiveEngineCommand(vendor),
}

export async function probeLaunchBinary(
  argv: readonly string[],
  which: EngineStatusDeps["which"],
): Promise<BinaryStatus> {
  const bin = argv[0]?.trim()
  if (!bin) return { found: false, error: "no launch command" }
  if (bin.includes(path.sep) || bin.startsWith(".")) {
    try {
      if (statSync(bin).isFile()) return { found: true, path: bin }
    } catch {}
    return { found: false, error: `not found at ${bin}` }
  }
  const found = await which(bin)
  return found ? { found: true, path: found } : { found: false, error: "not found on PATH" }
}

export async function detectEngineStatus(
  vendor: VendorId,
  over: Partial<EngineStatusDeps> = {},
): Promise<EngineStatus> {
  const deps = { ...defaultDeps, ...over }
  const detector = engineEntry(vendor).detectAccount
  if (!detector) {
    return { vendor, binary: await probeLaunchBinary(deps.command(vendor), deps.which), account: null }
  }
  const status = await detector(deps.accountDeps)
  const binary = status.binary.found ? status.binary : await probeLaunchBinary(deps.command(vendor), deps.which)
  return { vendor, binary, account: status.account, accountError: status.accountError }
}

export function detectEngineStatuses(
  vendors: readonly VendorId[],
  over: Partial<EngineStatusDeps> = {},
): Promise<EngineStatus[]> {
  return Promise.all(vendors.map((v) => detectEngineStatus(v, over)))
}

export function describeAccount(account: EngineAccount | null): string {
  if (account === null) return "login not detectable"
  switch (account.kind) {
    case "oauth":
      return "email" in account
        ? `logged in (${account.email}${account.organization ? `, ${account.organization}` : ""})`
        : "logged in"
    case "chatgpt":
      return `logged in (${account.email}${account.plan ? `, ${account.plan}` : ""})`
    case "apikey":
      return "API key"
    case "token":
      return `token (${account.source})`
    default:
      return "no account"
  }
}

function engineUsable(status: EngineStatus): boolean {
  return status.binary.found && status.account?.kind !== "none"
}

export async function probeableEngineIds(): Promise<readonly VendorId[]> {
  return [...new Set<VendorId>([...listPresetIds(), ...(await installedEngineIds())])]
}

export interface EngineReadiness {
  readonly usable: readonly VendorId[]
  readonly signedOut: readonly VendorId[]
}

export function summarizeEngines(statuses: readonly EngineStatus[]): EngineReadiness {
  const usable: VendorId[] = []
  const signedOut: VendorId[] = []
  for (const status of statuses) {
    if (engineUsable(status)) usable.push(status.vendor)
    else if (status.binary.found) signedOut.push(status.vendor)
  }
  return { usable, signedOut }
}

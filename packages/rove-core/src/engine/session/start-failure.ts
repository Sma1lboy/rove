import type { EngineFailureKind, EngineStartFailure } from "@sma1lboy/rove-core/types/start-failure.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import {
  ENGINE_EXIT_BANNER,
  ENGINE_STOP_CODES,
  engineExitCodeFromTail,
} from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
import type { TabExit } from "../../tabs/tab-snapshot.ts"
import { engineSpec } from "../core/engine-spec.ts"
import { engineDisplayName, engineInstallWay } from "./interactive-command.ts"

const COMMAND_NOT_FOUND = 127
const LOOKED_AT_LINES = 20
const LAUNCH_SCRIPT = /[0-9a-f]{4}\.sh'$/
const LAUNCH_SCRIPT_AT = /^\S*rove-launch-\S+?:\d+: /
const OUTPUT_LINES = 3
const OUTPUT_CHARS = 300
const MISSING =
  /(?:command not found|unknown command|no such file or directory): (\S+)$|([^\s:]+): (?:command not found|no such file or directory)$/i

function lastOutput(tail: readonly string[]): readonly string[] {
  const end = tail.findLastIndex((line) => ENGINE_EXIT_BANNER.test(line))
  const before = end < 0 ? tail : tail.slice(0, end)
  const start = before.findLastIndex((line) => ENGINE_EXIT_BANNER.test(line) || LAUNCH_SCRIPT.test(line.trim())) + 1
  return before
    .slice(start)
    .map((line) => line.replace(LAUNCH_SCRIPT_AT, "").trim())
    .filter((line) => line.length > 0)
    .slice(-LOOKED_AT_LINES)
}

export function engineStartFailure(
  vendor: VendorId,
  code: number | null,
  tail: readonly string[] = [],
): EngineStartFailure {
  const spec = engineSpec(vendor)
  const engine = engineDisplayName(vendor)
  const lines = lastOutput(tail)
  const output = lines.slice(-OUTPUT_LINES).join("\n").slice(-OUTPUT_CHARS)
  const said = output ? { output } : {}
  if (code === COMMAND_NOT_FOUND) {
    const missing = lines.map((line) => MISSING.exec(line)).findLast((match) => match !== null)
    const bin = missing?.[1] ?? missing?.[2]
    const install = engineInstallWay(vendor)?.command
    if (bin !== undefined && bin === spec.defaultCommand[0])
      return { cause: "notInstalled", engine, vendor, ...(install ? { fix: install } : {}) }
    if (bin !== undefined) return { cause: "badCommand", engine, ...said }
  }
  const kinds = Object.entries(spec.startFailures ?? {}) as [EngineFailureKind, RegExp][]
  const cause = kinds.find(([, pattern]) => lines.some((line) => pattern.test(line)))?.[0]
  if (cause === "signIn") return { cause, engine, ...(spec.loginCommand ? { fix: spec.loginCommand } : {}) }
  if (cause === "outdated") {
    const fix = spec.updateCommand ?? engineInstallWay(vendor)?.command
    return { cause, engine, ...(fix ? { fix } : {}) }
  }
  return { cause: cause ?? "unknown", engine, ...said }
}

export function engineExitFailure(
  vendor: VendorId,
  { code, signal, tail, layer, atStart }: Omit<TabExit, "at">,
): EngineStartFailure | undefined {
  const own = layer === "pty" ? engineExitCodeFromTail(tail ?? []) : code
  const ended = own ?? code
  if (own === null ? signal : ENGINE_STOP_CODES.includes(own)) {
    if (!atStart) return { cause: "stopped", engine: engineDisplayName(vendor) }
    const failure = engineStartFailure(vendor, ended, tail)
    return failure.cause === "unknown" ? { ...failure, cause: "stopped" } : failure
  }
  return ended ? engineStartFailure(vendor, ended, tail) : undefined
}

export function knownFailure(vendor: VendorId, error: string): EngineStartFailure | null {
  const failure = engineStartFailure(vendor, 1, error.split("\n"))
  return failure.cause === "unknown" ? null : failure
}

export function startFailureText({ cause, engine, output }: EngineStartFailure): string {
  const last = output?.split("\n").at(-1)
  switch (cause) {
    case "notInstalled":
      return `${engine} is not installed on this machine`
    case "badCommand":
      return `the launch command for ${engine} does not work${last ? `: ${last}` : ""}`
    case "signIn":
      return `${engine} is not signed in`
    case "outdated":
      return `this version of ${engine} is too old to start`
    case "usageLimit":
      return `${engine} reached its usage limit${last ? `: ${last}` : ""}`
    case "stopped":
      return `${engine} was stopped from outside; it did not fail on its own`
    case "unknown":
      return `${engine} exited as it started${last ? `: ${last}` : ""}`
  }
}

export function startFailureHint({ cause, engine, fix }: EngineStartFailure): string {
  const run = fix ? ` with \`${fix}\`` : ""
  switch (cause) {
    case "notInstalled":
      return `install ${engine}${run}, then retry`
    case "signIn":
      return `sign in to ${engine}${run}, then retry`
    case "outdated":
      return `update ${engine}${run}, then retry`
    case "usageLimit":
      return "wait for the limit to reset and retry, or run the prompt in another engine (`add --no-worktree --command <engine>`)"
    case "stopped":
      return "nothing is wrong with the engine; retry"
    case "badCommand":
      return "fix the task's launch command (`api update --command`), then retry"
    case "unknown":
      return "the engine's last lines say why; if its launch command is wrong, fix it with `api update --command`, then retry"
  }
}

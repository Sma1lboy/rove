import type { ApiParams } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { readBatchSource } from "../handlers/batch-helpers.ts"
import { REPEAT_SEP, VerbArgs } from "../verbs/flags.ts"
import { ApiError, type Flags, type VerbSpec } from "../verbs/types.ts"

export function takeMachineFlag(argv: readonly string[]): { machine?: string; rest: string[] } {
  const rest: string[] = []
  let machine: string | undefined
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === "--machine") {
      const next = argv[i + 1]
      if (next === undefined || next.length === 0 || next.startsWith("--")) {
        throw new ApiError("flag --machine requires a value", "BAD_FLAG")
      }
      machine = next
      i += 1
    } else if (arg.startsWith("--machine=")) {
      const value = arg.slice("--machine=".length)
      if (value.length === 0) {
        throw new ApiError("flag --machine requires a value", "BAD_FLAG")
      }
      machine = value
    } else {
      rest.push(arg)
    }
  }
  return { machine, rest }
}

export function flagsToApiParams(verb: VerbSpec, flags: Flags, omit?: string): ApiParams {
  const repeatable = new Set(verb.flags.filter((f) => f.repeatable).map((f) => f.name))
  const out: Record<string, string | string[]> = {}
  for (const [name, value] of flags) {
    if (name === omit) continue
    if (repeatable.has(name) && value.includes(REPEAT_SEP)) {
      out[name] = value.split(REPEAT_SEP).filter((v) => v.length > 0)
    } else {
      out[name] = value
    }
  }
  return out
}

export function forwardParams(verb: VerbSpec, flags: Flags): ApiParams {
  if (verb.name === "batch" && !flags.has("ops")) {
    const ops = readBatchSource(flags.get("file"), process.cwd(), true)
    const params = flagsToApiParams(verb, flags, "file")
    return { ...params, ops }
  }
  if (!flags.has("prompt-file") || !verb.flags.some((f) => f.name === "prompt")) {
    return flagsToApiParams(verb, flags)
  }
  const text = new VerbArgs(verb, flags).promptText()
  const params = flagsToApiParams(verb, flags, "prompt-file")
  return text === undefined ? params : { ...params, prompt: text }
}

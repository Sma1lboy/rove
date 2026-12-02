import type { ApiParams } from "@sma1lboy/rove-daemon/daemon/protocol"
import { readBatchSource } from "./batch-helpers.ts"
import { VerbArgs } from "./flags.ts"
import type { Flags, VerbSpec } from "./types.ts"

export function takeMachineFlag(argv: readonly string[]): { machine?: string; rest: string[] } {
  const rest: string[] = []
  let machine: string | undefined
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === "--machine") {
      machine = argv[i + 1]
      i += 1
    } else if (arg.startsWith("--machine=")) {
      machine = arg.slice("--machine=".length)
    } else {
      rest.push(arg)
    }
  }
  return { machine: machine || undefined, rest }
}

export function forwardParams(verb: VerbSpec, flags: Flags): ApiParams {
  if (verb.name === "batch" && !flags.has("ops")) {
    const ops = readBatchSource(flags.get("file"), process.cwd(), true)
    const params = Object.fromEntries([...flags].filter(([name]) => name !== "file"))
    return { ...params, ops }
  }
  if (!flags.has("prompt-file") || !verb.flags.some((f) => f.name === "prompt")) return Object.fromEntries(flags)
  const text = new VerbArgs(verb, flags).promptText()
  const params = Object.fromEntries([...flags].filter(([name]) => name !== "prompt-file"))
  return text === undefined ? params : { ...params, prompt: text }
}

import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { expandTilde } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import type { ApiParams } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { parseBatchEntries, readBatchSource } from "../handlers/batch-helpers.ts"
import { readReportBody } from "../handlers/session/report-body.ts"
import { REPEAT_SEP } from "../verbs/flags.ts"
import { ApiError, type Flags, type VerbSpec, helpStep } from "../verbs/types.ts"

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

export function retryOnMachine(data: Record<string, unknown>, alias: string): Record<string, unknown> {
  const next = data.nextCommandArgs
  return Array.isArray(next) && next[0] === "api" ? { ...data, nextCommandArgs: [...next, "--machine", alias] } : data
}

export function flagsToApiParams(verb: VerbSpec, flags: Flags): ApiParams {
  const repeatable = new Set(verb.flags.filter((f) => f.repeatable).map((f) => f.name))
  const out: Record<string, string | string[]> = {}
  for (const [name, value] of flags) {
    if (repeatable.has(name) && value.includes(REPEAT_SEP)) {
      out[name] = value.split(REPEAT_SEP).filter((v) => v.length > 0)
    } else {
      out[name] = value
    }
  }
  return out
}

const TEXT_FLAG: Readonly<Record<string, string>> = {
  "prompt-file": "prompt",
  "text-file": "text",
  "steps-file": "steps",
  "old-file": "old",
  "new-file": "new",
}

function textFlag(verb: string, name: string): string | undefined {
  return verb === "routine-respond" && name === "prompt-file" ? "text" : TEXT_FLAG[name]
}

function readHere(name: string, file: string): string {
  let text: string
  try {
    text = readFileSync(file === "-" ? 0 : resolve(expandTilde(file)), "utf8")
  } catch (err) {
    throw new ApiError(`cannot read --${name} ${file}: ${errorMessage(err)}`, "BAD_FLAG")
  }
  if (!text.trim()) throw new ApiError(`--${name} ${file} is empty`, "BAD_FLAG")
  return text
}

function opWithText(raw: unknown): unknown {
  if (!isObject(raw) || typeof raw.verb !== "string") return raw
  const { verb, params, argv } = raw
  if (isObject(params)) {
    const read = Object.entries(params).map(([name, value]) => {
      const text = textFlag(verb, name)
      return text && !(text in params) && typeof value === "string" ? [text, readHere(name, value)] : [name, value]
    })
    return { ...raw, params: Object.fromEntries(read) }
  }
  if (!Array.isArray(argv)) return raw
  const read: unknown[] = []
  for (let i = 0; i < argv.length; i++) {
    const [, name = "", attached] = /^--([a-z-]+)(?:=(.*))?$/s.exec(String(argv[i])) ?? []
    const text = textFlag(verb, name)
    const file = attached ?? argv[i + 1]
    if (!text || typeof file !== "string") {
      read.push(argv[i])
      continue
    }
    read.push(`--${text}=${readHere(name, file)}`)
    if (attached === undefined) i++
  }
  return { ...raw, argv: read }
}

function readFilesHere(verb: VerbSpec, flags: Flags): void {
  const put = (from: string, to: string, value: string) => {
    if (flags.has(to)) throw new ApiError(`pass --${to} or --${from}, not both`, "BAD_FLAG", helpStep(verb.name))
    flags.set(to, value)
  }
  if (verb.name === "batch") {
    if (!flags.has("ops") || flags.has("file"))
      put("file", "ops", readBatchSource(flags.get("file"), process.cwd(), true))
    flags.delete("file")
    flags.set("ops", JSON.stringify(parseBatchEntries(flags.get("ops") ?? "").map(opWithText)))
    return
  }
  const report = verb.name === "report" ? flags.get("json") : undefined
  if (report !== undefined) {
    const { delivery, outcome, summary, next, evidence } = readReportBody(report)
    const fields = { delivery, outcome, summary, next, evidence: evidence?.join(REPEAT_SEP) }
    for (const [name, value] of Object.entries(fields)) if (value) put("json", name, value)
    flags.delete("json")
  }
  for (const [name, file] of [...flags]) {
    const text = textFlag(verb.name, name)
    if (!text) continue
    put(name, text, readHere(name, file))
    flags.delete(name)
  }
}

export function forwardParams(verb: VerbSpec, flags: Flags): ApiParams {
  readFilesHere(verb, flags)
  return flagsToApiParams(verb, flags)
}

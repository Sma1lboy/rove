import { type DaemonSession, openDaemonSession } from "@sma1lboy/rove-core/client/daemon-session.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { ensurePluginEnginesLoaded } from "@sma1lboy/rove-core/engine/plugin-engines.ts"
import { parseBoolLiteral, switchFlag } from "@sma1lboy/rove-core/lib/argv.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/error-message.ts"
import {
  AUTO_MACHINE,
  HUB_VERBS,
  LOCAL_MACHINE,
  addStaysHere,
  forwardVerb,
  pickMachine,
  repoHosts,
  requireMachine,
  routeTarget,
} from "@sma1lboy/rove-core/machines/forward.ts"
import type { MachineEntry } from "@sma1lboy/rove-core/machines/registry.ts"
import { type ApiEnvelope, ROVE_API_VERSION } from "@sma1lboy/rove-daemon/daemon/protocol"
import { takeIdentityWarning } from "./api/dispatcher.ts"
import { VerbArgs, buildCountPlan, parseAgentsSpec, parseFlags, validateAgainstSpec } from "./api/flags.ts"
import { forwardParams, takeMachineFlag } from "./api/forward-cli.ts"
import { normalizeWebArgv } from "./api/handlers-web.ts"
import {
  booleanFlagsOf,
  callVerb,
  errorBody,
  errorEnvelope,
  executeVerb,
  knownFlagsOf,
  repeatableFlagsOf,
  runVerb,
  successEnvelope,
  toApiError,
} from "./api/invoke.ts"
import { defaultApiRuntime, deliverPrompt } from "./api/runtime.ts"
import { API_SCHEMA_VERSION, apiUsage, fullSchema, schemaIndex, verbHelp, verbSchema } from "./api/schema.ts"
import { ApiError, requireVerbInstalled, verbInstalled } from "./api/types.ts"
import type { ApiRuntime, DeliveredPrompt, ParsedArgs, PromptDeliveryOps, PromptTarget, VerbSpec } from "./api/types.ts"
import { API_VERBS, VERBS, VERB_GROUPS, findVerb, unknownVerbError } from "./api/verbs.ts"

interface OutputOpts {
  readonly envelope: boolean
  readonly pretty: boolean
}

function writeJson(value: unknown, pretty: boolean, stream: NodeJS.WriteStream = process.stdout): void {
  stream.write(`${pretty ? JSON.stringify(value, null, 2) : JSON.stringify(value)}\n`)
}

function emit(value: unknown, opts: OutputOpts): void {
  const warning = takeIdentityWarning()
  const mergeable = warning && value && typeof value === "object" && !Array.isArray(value)
  const payload = mergeable ? { ...value, identityWarning: warning } : value
  writeJson(opts.envelope ? successEnvelope(payload) : payload, opts.pretty)
}

function fail(message: string, code: string, opts: OutputOpts, exitCode = 1, data?: Record<string, unknown>): never {
  const error = errorBody(new ApiError(message, code, data))
  if (opts.envelope) writeJson({ apiVersion: ROVE_API_VERSION, ok: false, error }, opts.pretty)
  else writeJson({ error }, opts.pretty, process.stderr)
  process.exit(exitCode)
}

function parseEnvelopeFlag(argv: readonly string[]): boolean {
  let enabled = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === "--envelope") {
      const next = argv[i + 1]
      const literal = next !== undefined ? parseBoolLiteral(next) : undefined
      if (literal !== undefined) {
        enabled = literal
        i += 1
      } else {
        enabled = true
      }
    } else if (arg.startsWith("--envelope=")) {
      const literal = switchFlag([arg], "--envelope")
      if (literal === undefined) throw new ApiError("--envelope must be a boolean (true/false)", "BAD_FLAG")
      enabled = literal
    }
  }
  return enabled
}

const USAGE_ERROR_CODES: ReadonlySet<string> = new Set([
  "BAD_VERB",
  "UNKNOWN_VERB",
  "BAD_FLAG",
  "MISSING_FLAG",
  "MISSING_VERB",
  "BAD_DAEMON",
  "UNKNOWN_MACHINE",
])

export async function invokeVerb(
  verbName: string,
  argv: readonly string[],
  deps: { client: DaemonRpc | null; runtime?: ApiRuntime },
): Promise<unknown> {
  return runVerb(verbName, { argv }, deps)
}

function splitLeadingGlobalFlags(argv: readonly string[]): {
  verbName: string | undefined
  args: string[]
} {
  const leading: string[] = []
  let i = 0
  while (i < argv.length) {
    const arg = argv[i]
    if (arg === undefined) break
    if (arg === "--pretty" || arg === "--envelope") {
      leading.push(arg)
      const next = argv[i + 1]
      if (next !== undefined && parseBoolLiteral(next) !== undefined) {
        leading.push(next)
        i += 2
      } else {
        i += 1
      }
      continue
    }
    if (arg.startsWith("--pretty=") || arg.startsWith("--envelope=") || arg.startsWith("--machine=")) {
      leading.push(arg)
      i += 1
      continue
    }
    if (arg === "--machine") {
      leading.push(arg)
      if (argv[i + 1] !== undefined) {
        leading.push(argv[i + 1] as string)
        i += 2
      } else {
        i += 1
      }
      continue
    }
    break
  }
  const verbName = argv[i]
  return { verbName, args: [...leading, ...argv.slice(i + 1)] }
}

export async function runApiSubcommand(argv: readonly string[]): Promise<void> {
  const { verbName, args: withMachine } = splitLeadingGlobalFlags(argv)
  let out: OutputOpts = { envelope: false, pretty: false }
  let machine: string | undefined
  let rest: string[]
  try {
    out = { envelope: parseEnvelopeFlag(withMachine), pretty: false }
    ;({ machine, rest } = takeMachineFlag(withMachine))
  } catch (err) {
    if (err instanceof ApiError) fail(err.message, err.code, out, 2, err.data)
    fail(errorMessage(err), "BAD_FLAG", out, 2)
  }
  if (!verbName || verbName === "--help" || verbName === "-h" || verbName === "help") {
    if (!verbName) {
      fail(
        "missing verb — run `rove api schema` or `rove api --help` to list available verbs",
        "MISSING_VERB",
        out,
        2,
        {
          hint: "list every valid verb + summary as JSON, then retry with a verb",
          nextCommandArgs: ["api", "schema"],
        },
      )
    }
    process.stdout.write(`${apiUsage()}\n`)
    return
  }
  ensurePluginEnginesLoaded()
  const verb = findVerb(verbName)
  if (!verb) {
    const err = unknownVerbError(verbName)
    fail(err.message, err.code, out, 2, err.data)
  }

  let parsed: ParsedArgs
  try {
    const verbArgv = verb.name === "web" ? normalizeWebArgv(rest) : rest
    parsed = parseFlags(verbArgv, booleanFlagsOf(verb), repeatableFlagsOf(verb), knownFlagsOf(verb))
  } catch (err) {
    if (err instanceof ApiError) fail(err.message, err.code, out, 2, err.data)
    fail(errorMessage(err), "BAD_FLAG", out, 2)
  }
  out = { envelope: out.envelope, pretty: parsed.pretty }

  if (parsed.help) {
    if (!verbInstalled(verb)) {
      try {
        requireVerbInstalled(verb)
      } catch (err) {
        if (err instanceof ApiError) fail(err.message, err.code, out, 2, err.data)
      }
    }
    process.stdout.write(`${verbHelp(verb)}\n`)
    return
  }

  try {
    validateAgainstSpec(verb, parsed.flags)
  } catch (err) {
    if (err instanceof ApiError) fail(err.message, err.code, out, 2, err.data)
    fail(errorMessage(err), "BAD_FLAG", out, 2)
  }

  if (machine === AUTO_MACHINE) {
    const picked = await pickMachine(undefined, undefined, repoHosts(forwardParams(verb, parsed.flags)))
    const skipped = picked.skipped?.length ? `; not candidates: ${picked.skipped.join(", ")}` : ""
    process.stderr.write(
      `rove api: --machine auto → ${picked.entry?.alias ?? LOCAL_MACHINE} (load per core: ${Object.entries(picked.loads)
        .map(([name, n]) => `${name} ${n}`)
        .join(", ")}${skipped})\n`,
    )
    const entry = picked.entry
    if (entry && !keepAddHere(verb, parsed, entry)) {
      await runForwarded(verb, parsed, out, async () => entry)
      return
    }
  } else if (machine !== undefined && machine !== LOCAL_MACHINE) {
    let entry: MachineEntry
    try {
      entry = requireMachine(machine)
    } catch (err) {
      const apiErr = toApiError(err)
      fail(apiErr.message, apiErr.code, out, 2, apiErr.data)
    }
    if (!keepAddHere(verb, parsed, entry)) {
      await runForwarded(verb, parsed, out, async () => entry)
      return
    }
  }

  let session: DaemonSession | null = null
  if (!verb.offline) {
    try {
      session = await openDaemonSession()
    } catch (err) {
      fail(`could not reach or start the Rove daemon: ${errorMessage(err)}`, "BAD_DAEMON", out, 2, {
        hint: "check whether the daemon is up (and why it is not), then retry the same command",
        nextCommandArgs: ["daemon", "status"],
      })
    }
  }

  const taskId = machine === LOCAL_MACHINE || HUB_VERBS.has(verb.name) ? undefined : parsed.flags.get("task-id")
  const client = session?.client ?? null
  const target = taskId && client ? await machineHolding(taskId, client, out) : null
  if (target) {
    session?.close()
    await runForwarded(verb, parsed, out, async () => target)
    return
  }

  try {
    const result = await callVerb(verb, parsed.flags, { client: session?.client ?? null })
    emit(result, out)
  } catch (err) {
    if (err instanceof ApiError && (err.code === "PARTIAL_FANOUT" || err.code === "SKIPPED")) {
      if (out.envelope) writeJson(errorEnvelope(err), out.pretty)
      else emit(err.data, out)
      session?.close()
      process.exit(3)
    }
    const apiErr = toApiError(err)
    fail(apiErr.message, apiErr.code, out, USAGE_ERROR_CODES.has(apiErr.code) ? 2 : 1, apiErr.data)
  } finally {
    session?.close()
  }
}

function keepAddHere(verb: VerbSpec, parsed: ParsedArgs, entry: MachineEntry): boolean {
  const stays = addStaysHere(verb.name, forwardParams(verb, parsed.flags))
  if (stays) parsed.flags.set("workspace-on", entry.alias)
  parsed.flags.delete("engine-there")
  return stays
}

async function machineHolding(taskId: string, client: DaemonRpc, out: OutputOpts): Promise<MachineEntry | null> {
  try {
    return await routeTarget({
      taskId,
      isLocalTask: async (id) => {
        try {
          await client.request("task.get", { taskId: id })
          return true
        } catch {
          return false
        }
      },
    })
  } catch (err) {
    const apiErr = toApiError(err)
    fail(apiErr.message, apiErr.code, out, 1, apiErr.data)
  }
}

async function runForwarded(
  verb: VerbSpec,
  parsed: ParsedArgs,
  out: OutputOpts,
  resolve: () => Promise<MachineEntry>,
): Promise<void> {
  let envelope: ApiEnvelope
  try {
    const entry = await resolve()
    envelope = await forwardVerb(entry, verb.name, forwardParams(verb, parsed.flags))
  } catch (err) {
    const apiErr = toApiError(err)
    fail(apiErr.message, apiErr.code, out, USAGE_ERROR_CODES.has(apiErr.code) ? 2 : 1, apiErr.data)
  }
  if (envelope.ok) {
    emit(envelope.result, out)
    return
  }
  const { message, code, ...data } = envelope.error
  if (code === "PARTIAL_FANOUT" || code === "SKIPPED") {
    if (out.envelope) writeJson(envelope, out.pretty)
    else emit(data, out)
    process.exit(3)
  }
  fail(message, code, out, USAGE_ERROR_CODES.has(code) ? 2 : 1, data)
}

export {
  API_SCHEMA_VERSION,
  API_VERBS,
  ApiError,
  executeVerb,
  toApiError,
  VERBS,
  VERB_GROUPS,
  VerbArgs,
  apiUsage,
  buildCountPlan,
  deliverPrompt,
  defaultApiRuntime,
  findVerb,
  parseAgentsSpec,
  parseFlags,
  validateAgainstSpec,
  verbHelp,
  schemaIndex,
  verbSchema,
  fullSchema,
}
export type { ApiRuntime, PromptDeliveryOps, PromptTarget, DeliveredPrompt }

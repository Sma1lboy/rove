import { type DaemonSession, openDaemonSession } from "@sma1lboy/rove-core/client/daemon-session.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { ensurePluginEnginesLoaded } from "@sma1lboy/rove-core/engine/plugin-engines.ts"
import { argvHasFlag } from "@sma1lboy/rove-core/lib/argv.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/error-message.ts"
import {
  AUTO_MACHINE,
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

let envelopeMode = false

function writeJson(value: unknown, pretty: boolean, stream: NodeJS.WriteStream = process.stdout): void {
  stream.write(`${pretty ? JSON.stringify(value, null, 2) : JSON.stringify(value)}\n`)
}

function emit(value: unknown, pretty: boolean): void {
  const warning = takeIdentityWarning()
  const mergeable = warning && value && typeof value === "object" && !Array.isArray(value)
  const payload = mergeable ? { ...value, identityWarning: warning } : value
  writeJson(envelopeMode ? successEnvelope(payload) : payload, pretty)
}

function fail(message: string, code: string, exitCode = 1, data?: Record<string, unknown>): never {
  const error = errorBody(new ApiError(message, code, data))
  if (envelopeMode) writeJson({ apiVersion: ROVE_API_VERSION, ok: false, error }, false)
  else writeJson({ error }, false, process.stderr)
  process.exit(exitCode)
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

export async function runApiSubcommand(argv: readonly string[]): Promise<void> {
  const [verbName, ...withMachine] = argv
  const { machine, rest } = takeMachineFlag(withMachine)
  envelopeMode = argvHasFlag(rest, "--envelope")
  if (!verbName || verbName === "--help" || verbName === "-h" || verbName === "help") {
    if (!verbName) fail(apiUsage(), "MISSING_VERB", 2)
    process.stdout.write(`${apiUsage()}\n`)
    return
  }
  ensurePluginEnginesLoaded()
  const verb = findVerb(verbName)
  if (!verb) {
    const err = unknownVerbError(verbName)
    fail(`${err.message}\n${apiUsage()}`, err.code, 2, err.data)
  }

  let parsed: ParsedArgs
  try {
    const verbArgv = verb.name === "web" ? normalizeWebArgv(rest) : rest
    parsed = parseFlags(verbArgv, booleanFlagsOf(verb), repeatableFlagsOf(verb))
  } catch (err) {
    if (err instanceof ApiError) fail(err.message, err.code, 2, err.data)
    fail(errorMessage(err), "BAD_FLAG", 2)
  }

  if (parsed.help) {
    if (!verbInstalled(verb)) {
      try {
        requireVerbInstalled(verb)
      } catch (err) {
        if (err instanceof ApiError) fail(err.message, err.code, 2, err.data)
      }
    }
    process.stdout.write(`${verbHelp(verb)}\n`)
    return
  }

  try {
    validateAgainstSpec(verb, parsed.flags)
  } catch (err) {
    if (err instanceof ApiError) fail(err.message, err.code, 2, err.data)
    fail(errorMessage(err), "BAD_FLAG", 2)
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
      await runForwarded(verb, parsed, async () => entry)
      return
    }
  } else if (machine !== undefined && machine !== LOCAL_MACHINE) {
    let entry: MachineEntry
    try {
      entry = requireMachine(machine)
    } catch (err) {
      const apiErr = toApiError(err)
      fail(apiErr.message, apiErr.code, 2, apiErr.data)
    }
    if (!keepAddHere(verb, parsed, entry)) {
      await runForwarded(verb, parsed, async () => entry)
      return
    }
  }

  let session: DaemonSession | null = null
  if (!verb.offline) {
    try {
      session = await openDaemonSession()
    } catch (err) {
      fail(`could not reach or start the Rove daemon: ${errorMessage(err)}`, "BAD_DAEMON", 2, {
        hint: "check whether the daemon is up (and why it is not), then retry the same command",
        nextCommandArgs: ["daemon", "status"],
      })
    }
  }

  const taskId = machine === LOCAL_MACHINE ? undefined : parsed.flags.get("task-id")
  const client = session?.client ?? null
  const target = taskId && client ? await machineHolding(taskId, client) : null
  if (target) {
    session?.close()
    await runForwarded(verb, parsed, async () => target)
    return
  }

  try {
    const result = await callVerb(verb, parsed.flags, { client: session?.client ?? null })
    emit(result, parsed.pretty)
  } catch (err) {
    if (err instanceof ApiError && (err.code === "PARTIAL_FANOUT" || err.code === "SKIPPED")) {
      if (envelopeMode) writeJson(errorEnvelope(err), parsed.pretty)
      else emit(err.data, parsed.pretty)
      session?.close()
      process.exit(3)
    }
    const apiErr = toApiError(err)
    fail(apiErr.message, apiErr.code, USAGE_ERROR_CODES.has(apiErr.code) ? 2 : 1, apiErr.data)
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

async function machineHolding(taskId: string, client: DaemonRpc): Promise<MachineEntry | null> {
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
    fail(apiErr.message, apiErr.code, 1, apiErr.data)
  }
}

async function runForwarded(verb: VerbSpec, parsed: ParsedArgs, resolve: () => Promise<MachineEntry>): Promise<void> {
  let envelope: ApiEnvelope
  try {
    const entry = await resolve()
    envelope = await forwardVerb(entry, verb.name, forwardParams(verb, parsed.flags))
  } catch (err) {
    const apiErr = toApiError(err)
    fail(apiErr.message, apiErr.code, USAGE_ERROR_CODES.has(apiErr.code) ? 2 : 1, apiErr.data)
  }
  if (envelope.ok) {
    emit(envelope.result, parsed.pretty)
    return
  }
  const { message, code, ...data } = envelope.error
  if (code === "PARTIAL_FANOUT" || code === "SKIPPED") {
    if (envelopeMode) writeJson(envelope, parsed.pretty)
    else emit(data, parsed.pretty)
    process.exit(3)
  }
  fail(message, code, USAGE_ERROR_CODES.has(code) ? 2 : 1, data)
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

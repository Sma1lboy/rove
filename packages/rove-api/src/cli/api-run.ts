import { type DaemonRpc, type DaemonSession, openDaemonSession } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { takeIdentityWarning } from "@sma1lboy/rove-core/client/dispatch-provenance.ts"
import { parseBoolLiteral, switchFlag } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { type MachineEntry, listMachines } from "@sma1lboy/rove-core/machines/registry.ts"
import { type ApiEnvelope, type ApiParams, ROVE_API_VERSION } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { loadModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { forwardParams, takeMachineFlag } from "./api/runtime/forward-cli.ts"
import {
  booleanFlagsOf,
  callVerb,
  errorBody,
  errorEnvelope,
  knownFlagsOf,
  repeatableFlagsOf,
  successEnvelope,
  toApiError,
} from "./api/runtime/invoke-core.ts"
import { parseFlags, validateAgainstSpec } from "./api/verbs/flags.ts"
import { ApiError, type ParsedArgs, type VerbSpec, requireVerbInstalled, verbInstalled } from "./api/verbs/types.ts"
import { loadVerb } from "./api/verbs/verb-loader.ts"

const LOCAL_MACHINE = "local"
const AUTO_MACHINE = "auto"
const HUB_VERBS: ReadonlySet<string> = new Set(["session-move"])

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

async function maybeLoadModEngines(): Promise<void> {
  if (!loadModRegistry().mods.some((entry) => entry.enabled)) return
  const { ensureModEnginesLoaded } = await import("@sma1lboy/rove-core/engine/routing/mod-engines.ts")
  ensureModEnginesLoaded()
}

async function parseVerbArguments(
  verb: VerbSpec,
  rest: readonly string[],
  out: OutputOpts,
): Promise<{ parsed: ParsedArgs; out: OutputOpts } | null> {
  let parsed: ParsedArgs
  try {
    const verbArgv =
      verb.name === "web" ? (await import("./api/handlers/session/handlers-web.ts")).normalizeWebArgv(rest) : rest
    parsed = parseFlags(verbArgv, booleanFlagsOf(verb), repeatableFlagsOf(verb), knownFlagsOf(verb))
  } catch (err) {
    if (err instanceof ApiError) fail(err.message, err.code, out, 2, err.data)
    fail(errorMessage(err), "BAD_FLAG", out, 2)
  }
  const nextOut: OutputOpts = { envelope: out.envelope, pretty: parsed.pretty }
  if (parsed.help) {
    if (!verbInstalled(verb)) {
      try {
        requireVerbInstalled(verb)
      } catch (err) {
        if (err instanceof ApiError) fail(err.message, err.code, nextOut, 2, err.data)
      }
    }
    const { verbHelp } = await import("./api/verbs/schema.ts")
    process.stdout.write(`${verbHelp(verb)}\n`)
    return null
  }
  try {
    validateAgainstSpec(verb, parsed.flags)
  } catch (err) {
    if (err instanceof ApiError) fail(err.message, err.code, nextOut, 2, err.data)
    fail(errorMessage(err), "BAD_FLAG", nextOut, 2)
  }
  return { parsed, out: nextOut }
}

async function maybeForwardExplicitMachine(
  machine: string | undefined,
  verb: VerbSpec,
  parsed: ParsedArgs,
  out: OutputOpts,
): Promise<boolean> {
  if (machine === AUTO_MACHINE) {
    const fwd = await import("@sma1lboy/rove-core/machines/forward.ts")
    const picked = await fwd.pickMachine(undefined, undefined, fwd.repoHosts(forwardParams(verb, parsed.flags)))
    const skipped = picked.skipped?.length ? `; not candidates: ${picked.skipped.join(", ")}` : ""
    process.stderr.write(
      `rove api: --machine auto → ${picked.entry?.alias ?? LOCAL_MACHINE} (load per core: ${Object.entries(picked.loads)
        .map(([name, n]) => `${name} ${n}`)
        .join(", ")}${skipped})\n`,
    )
    const entry = picked.entry
    if (entry && !keepAddHere(fwd.addStaysHere, verb, parsed, entry)) {
      await runForwarded(fwd.forwardVerb, verb, parsed, out, async () => entry)
      return true
    }
    return false
  }
  if (machine === undefined || machine === LOCAL_MACHINE) return false
  const fwd = await import("@sma1lboy/rove-core/machines/forward.ts")
  let entry: MachineEntry
  try {
    entry = fwd.requireMachine(machine)
  } catch (err) {
    const apiErr = toApiError(err)
    fail(apiErr.message, apiErr.code, out, 2, apiErr.data)
  }
  if (!keepAddHere(fwd.addStaysHere, verb, parsed, entry)) {
    await runForwarded(fwd.forwardVerb, verb, parsed, out, async () => entry)
    return true
  }
  return false
}

async function openApiSession(verb: VerbSpec, out: OutputOpts): Promise<DaemonSession | null> {
  if (verb.offline) return null
  try {
    return await openDaemonSession()
  } catch (err) {
    fail(`could not reach or start the Rove daemon: ${errorMessage(err)}`, "BAD_DAEMON", out, 2, {
      hint: "check whether the daemon is up (and why it is not), then retry the same command",
      nextCommandArgs: ["daemon", "status"],
    })
  }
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
    const { apiUsage } = await import("./api/verbs/schema.ts")
    process.stdout.write(`${apiUsage()}\n`)
    return
  }

  await maybeLoadModEngines()
  const verb = await loadVerb(verbName)
  if (!verb) {
    const { unknownVerbError } = await import("./api/verbs/verbs.ts")
    const err = unknownVerbError(verbName)
    const { spotlightLeftover } = await import("./api/handlers/worktree/spotlight-leftover.ts")
    const leftover = verbName === "spotlight" ? spotlightLeftover(rest, process.cwd()) : null
    fail(err.message, err.code, out, 2, leftover ? { ...err.data, hint: leftover } : err.data)
  }

  const checked = await parseVerbArguments(verb, rest, out)
  if (!checked) return
  const { parsed } = checked
  out = checked.out

  if (await maybeForwardExplicitMachine(machine, verb, parsed, out)) return

  const session = await openApiSession(verb, out)
  const taskId = machine === LOCAL_MACHINE || HUB_VERBS.has(verb.name) ? undefined : parsed.flags.get("task-id")
  const client = session?.client ?? null
  const target = taskId && client && listMachines().length > 0 ? await machineHolding(taskId, client, out) : null
  if (target) {
    const { forwardVerb } = await import("@sma1lboy/rove-core/machines/forward.ts")
    session?.close()
    await runForwarded(forwardVerb, verb, parsed, out, async () => target)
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

function keepAddHere(
  addStaysHere: (verbName: string, params: ApiParams) => boolean,
  verb: VerbSpec,
  parsed: ParsedArgs,
  entry: MachineEntry,
): boolean {
  const stays = addStaysHere(verb.name, forwardParams(verb, parsed.flags))
  if (stays) parsed.flags.set("workspace-on", entry.alias)
  parsed.flags.delete("engine-there")
  return stays
}

async function machineHolding(taskId: string, client: DaemonRpc, out: OutputOpts): Promise<MachineEntry | null> {
  const { routeTarget } = await import("@sma1lboy/rove-core/machines/forward.ts")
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
  forwardVerb: (entry: MachineEntry, verb: string, params: ApiParams) => Promise<ApiEnvelope>,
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

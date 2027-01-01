import { type DaemonRpc, type DaemonSession, openDaemonSession } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { takeIdentityWarning } from "@sma1lboy/rove-core/client/dispatch-provenance.ts"
import { parseBoolLiteral, switchFlag } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { type MachineEntry, listMachines } from "@sma1lboy/rove-core/machines/registry.ts"
import { type ApiEnvelope, type ApiParams, ROVE_API_VERSION } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { loadModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { apiHelp, parseVerbFlags, splitLeadingGlobalFlags } from "./api-help.ts"
import { forwardParams, retryOnMachine, takeMachineFlag } from "./api/runtime/forward-cli.ts"
import { callVerb, errorBody, errorEnvelope, successEnvelope, toApiError } from "./api/runtime/invoke-core.ts"
import { rideOverRestart } from "./api/runtime/over-restart.ts"
import { validateAgainstSpec } from "./api/verbs/flags.ts"
import { ApiError, type ParsedArgs, type VerbSpec } from "./api/verbs/types.ts"
import { loadVerb } from "./api/verbs/verb-loader.ts"

const LOCAL_MACHINE = "local"
const AUTO_MACHINE = "auto"
const HUB_VERBS: ReadonlySet<string> = new Set(["session-move"])

interface OutputOpts {
  readonly envelope: boolean
  readonly pretty: boolean
}

let written = Promise.resolve()

function writeJson(value: unknown, pretty: boolean, stream: NodeJS.WriteStream = process.stdout): void {
  const text = `${pretty ? JSON.stringify(value, null, 2) : JSON.stringify(value)}\n`
  written = new Promise((resolve) => stream.write(text, () => resolve()))
}

function emit(value: unknown, opts: OutputOpts): void {
  const warning = takeIdentityWarning()
  const mergeable = warning && value && typeof value === "object" && !Array.isArray(value)
  const payload = mergeable ? { ...value, identityWarning: warning } : value
  writeJson(opts.envelope ? successEnvelope(payload) : payload, opts.pretty)
}

function finish(verb: string, result: unknown, opts: OutputOpts): void {
  emit(result, opts)
  const { failures, status } = (result ?? {}) as { failures?: unknown; status?: unknown }
  if (typeof failures === "number" && failures > 0) throw new Exit(3)
  if (verb === "delete" && status === "failed") throw new Exit(3)
}

class Exit {
  constructor(readonly code: number) {}
}

function fail(message: string, code: string, opts: OutputOpts, exitCode = 1, data?: Record<string, unknown>): never {
  const error = errorBody(new ApiError(message, code, data))
  if (opts.envelope) writeJson({ apiVersion: ROVE_API_VERSION, ok: false, error }, opts.pretty)
  else writeJson({ error }, opts.pretty, process.stderr)
  throw new Exit(exitCode)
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

async function maybeLoadModEngines(): Promise<void> {
  if (!loadModRegistry().mods.some((entry) => entry.enabled)) return
  const { ensureModEnginesLoaded } = await import("@sma1lboy/rove-core/engine/routing/mod-engines.ts")
  ensureModEnginesLoaded()
}

async function parseVerbArguments(
  verb: VerbSpec,
  rest: readonly string[],
  out: OutputOpts,
): Promise<{ parsed: ParsedArgs; out: OutputOpts }> {
  let parsed: ParsedArgs
  try {
    parsed = await parseVerbFlags(verb, rest)
  } catch (err) {
    if (err instanceof ApiError) fail(err.message, err.code, out, 2, err.data)
    fail(errorMessage(err), "BAD_FLAG", out, 2)
  }
  const nextOut: OutputOpts = { envelope: out.envelope, pretty: parsed.pretty }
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
    const session = await openDaemonSession()
    rideOverRestart(session.client)
    return session
  } catch (err) {
    fail(`could not reach or start the Rove daemon: ${errorMessage(err)}`, "BAD_DAEMON", out, 2, {
      hint: "check whether the daemon is up (and why it is not), then retry the same command",
      nextCommandArgs: ["daemon", "status"],
    })
  }
}

export async function runApiSubcommand(argv: readonly string[]): Promise<void> {
  try {
    await runApi(argv)
  } catch (err) {
    if (!(err instanceof Exit)) throw err
    await written
    process.exit(err.code)
  }
}

async function runApi(argv: readonly string[]): Promise<void> {
  const help = await apiHelp(argv)
  if (help !== null) {
    process.stdout.write(`${help}\n`)
    return
  }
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
  if (!verbName) {
    fail("missing verb — run `rove api schema` or `rove api --help` to list available verbs", "MISSING_VERB", out, 2, {
      hint: "list every valid verb + summary as JSON, then retry with a verb",
      nextCommandArgs: ["api", "schema"],
    })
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
  const { parsed } = checked
  out = checked.out

  if (await maybeForwardExplicitMachine(machine, verb, parsed, out)) return

  const session = await openApiSession(verb, out)
  const taskId = machine === LOCAL_MACHINE || HUB_VERBS.has(verb.name) ? undefined : parsed.flags.get("task-id")
  const client = session?.client ?? null
  const target =
    taskId && client && listMachines().length > 0 ? await machineHolding(taskId, verb.name, client, out) : null
  if (target) {
    const { forwardVerb } = await import("@sma1lboy/rove-core/machines/forward.ts")
    session?.close()
    await runForwarded(forwardVerb, verb, parsed, out, async () => target)
    return
  }

  try {
    const result = await callVerb(verb, parsed.flags, { client: session?.client ?? null })
    finish(verb.name, result, out)
  } catch (err) {
    if (err instanceof Exit) throw err
    if (err instanceof ApiError && (err.code === "PARTIAL_FANOUT" || err.code === "SKIPPED")) {
      if (out.envelope) writeJson(errorEnvelope(err), out.pretty)
      else emit(err.data, out)
      session?.close()
      throw new Exit(3)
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

async function machineHolding(
  taskId: string,
  verb: string,
  client: DaemonRpc,
  out: OutputOpts,
): Promise<MachineEntry | null> {
  const [{ routeTarget }, { holdsTask }] = await Promise.all([
    import("@sma1lboy/rove-core/machines/forward.ts"),
    import("@sma1lboy/rove-core/machines/ask-machine.ts"),
  ])
  try {
    return await routeTarget({ taskId, verb, isLocalTask: holdsTask(client) })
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
  let entry: MachineEntry
  try {
    entry = await resolve()
    envelope = await forwardVerb(entry, verb.name, forwardParams(verb, parsed.flags))
  } catch (err) {
    const apiErr = toApiError(err)
    fail(apiErr.message, apiErr.code, out, USAGE_ERROR_CODES.has(apiErr.code) ? 2 : 1, apiErr.data)
  }
  if (envelope.ok) {
    finish(verb.name, envelope.result, out)
    return
  }
  const { message, code, ...data } = envelope.error
  if (code === "PARTIAL_FANOUT" || code === "SKIPPED") {
    if (out.envelope) writeJson(envelope, out.pretty)
    else emit(data, out)
    throw new Exit(3)
  }
  fail(message, code, out, USAGE_ERROR_CODES.has(code) ? 2 : 1, retryOnMachine(data, entry.alias))
}

import { ensureModEnginesLoaded } from "@sma1lboy/rove-core/engine/routing/mod-engines.ts"
import type { ApiEnvelope, ApiParams } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { normalizeWebArgv } from "../handlers/session/handlers-web.ts"
import { takeFileLimit } from "../verbs/file-limit.ts"
import { parseFlags, validateAgainstSpec } from "../verbs/flags.ts"
import { ApiError, cliCaller } from "../verbs/types.ts"
import { findVerb, unknownVerbError } from "../verbs/verbs.ts"
import { flagsToApiParams } from "./forward-cli.ts"
import {
  DAEMON_UNREACHABLE_MESSAGE,
  type VerbDeps,
  type VerbInput,
  booleanFlagsOf,
  callVerb,
  errorBody,
  errorEnvelope,
  isDaemonUnreachable,
  knownFlagsOf,
  paramsToFlags,
  repeatableFlagsOf,
  successEnvelope,
  toApiError,
} from "./invoke-core.ts"

export {
  DAEMON_UNREACHABLE_MESSAGE,
  booleanFlagsOf,
  callVerb,
  errorBody,
  errorEnvelope,
  findVerb,
  isDaemonUnreachable,
  knownFlagsOf,
  paramsToFlags,
  repeatableFlagsOf,
  successEnvelope,
  toApiError,
}
export type { VerbDeps, VerbInput }

export async function runVerb(verbName: string, input: VerbInput, deps: VerbDeps): Promise<unknown> {
  ensureModEnginesLoaded()
  const verb = findVerb(verbName)
  if (!verb) throw unknownVerbError(verbName)
  if (verb.cliOnly && !(deps.caller ?? cliCaller()).cli) {
    throw new ApiError(`"${verbName}" streams over stdout/stdin, so only \`rove api\` can run it`, "CLI_ONLY_VERB", {
      hint: "run it as a CLI command on the machine whose daemon you are talking to",
    })
  }
  const { params, limit } = takeFileLimit("params" in input ? input.params : {})
  const flags =
    "argv" in input
      ? parseFlags(
          verb.name === "web" ? normalizeWebArgv(input.argv) : input.argv,
          booleanFlagsOf(verb),
          repeatableFlagsOf(verb),
          knownFlagsOf(verb),
        ).flags
      : paramsToFlags(verb, params)
  validateAgainstSpec(verb, flags)
  if (limit === undefined) return callVerb(verb, flags, deps)
  return callVerb(verb, flags, { ...deps, caller: { insideWorktree: limit, ...(deps.caller ?? cliCaller()) } })
}

export async function executeVerb(verbName: string, input: VerbInput, deps: VerbDeps): Promise<ApiEnvelope> {
  try {
    return successEnvelope(await runVerb(verbName, input, deps))
  } catch (err) {
    return errorEnvelope(err)
  }
}

export function argvToParams(verbName: string, argv: readonly string[]): ApiParams {
  const verb = findVerb(verbName)
  if (!verb) throw unknownVerbError(verbName)
  const normalized = verb.name === "web" ? normalizeWebArgv(argv) : argv
  const { flags } = parseFlags(normalized, booleanFlagsOf(verb), repeatableFlagsOf(verb), knownFlagsOf(verb))
  return flagsToApiParams(verb, flags)
}

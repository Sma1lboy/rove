import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { runApiSubcommand } from "./api-run.ts"
import { executeVerb, runVerb, toApiError } from "./api/runtime/invoke.ts"
import { defaultApiRuntime, deliverPrompt } from "./api/runtime/runtime.ts"
import { VerbArgs, buildCountPlan, parseAgentsSpec, parseFlags, validateAgainstSpec } from "./api/verbs/flags.ts"
import { API_SCHEMA_VERSION, apiUsage, fullSchema, schemaIndex, verbHelp, verbSchema } from "./api/verbs/schema.ts"
import { ApiError } from "./api/verbs/types.ts"
import type { ApiRuntime, DeliveredPrompt, PromptDeliveryOps, PromptTarget, VerbContext } from "./api/verbs/types.ts"
import { API_VERBS, VERBS, VERB_GROUPS, findVerb } from "./api/verbs/verbs.ts"

export async function invokeVerb(
  verbName: string,
  argv: readonly string[],
  deps: { client: DaemonRpc | null; runtime?: ApiRuntime; signal?: AbortSignal; progress?: VerbContext["progress"] },
): Promise<unknown> {
  return runVerb(verbName, { argv }, deps)
}

export {
  API_SCHEMA_VERSION,
  API_VERBS,
  ApiError,
  executeVerb,
  runApiSubcommand,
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

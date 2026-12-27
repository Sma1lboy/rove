import { ApiError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { deletedHere } from "@sma1lboy/rove-core/machines/reachability.ts"
import { type MachineEntry, isRelayMachine } from "@sma1lboy/rove-core/machines/registry.ts"
import { RpcTimeoutError } from "@sma1lboy/rove-daemon/client/index.ts"
import { type ApiEnvelope, ROVE_API_VERSION } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"

export function offline(entry: MachineEntry): ApiEnvelope {
  const alias = entry.alias
  return failure("MACHINE_UNREACHABLE", `machine "${alias}" did not answer`, {
    machine: alias,
    hint: isRelayMachine(entry)
      ? `${alias} is paired through the relay: check its Rove daemon is running there and online, and that it did not revoke this pairing (\`rove machine pairs\` there)`
      : entry.sandbox
        ? `it may have stopped after an hour without use: \`rove machine exec ${alias} true\` starts it again, or says why it cannot`
        : `check \`ssh ${alias} true\` works without a prompt, then retry`,
    nextCommandArgs: ["machine", "list"],
  })
}

export async function unseen(silent: readonly MachineEntry[], taskId: string): Promise<ApiError | null> {
  const [first] = silent
  if (!first || (await deletedHere(taskId))) return null
  const { message, code, data } = thrown(offline(first))
  const names = silent.map((entry) => entry.alias).join(" or ")
  const hint = `${data?.hint}. No computer that answered has session ${taskId}; if ${names} does, it is still there`
  return new ApiError(message, code, { ...data, hint })
}

const DROPPED = new Set(["daemon connection closed", "daemon connection is not open"])

export function machineFailure(entry: MachineEntry, err: unknown): ApiEnvelope | null {
  const { alias } = entry
  const message = errorMessage(err)
  if (/unknown daemon request:|is not available to machines paired through the relay/i.test(message))
    return tooOld(alias)
  if (err instanceof Error && err.name === "RelayDenied")
    return failure("MACHINE_INBOUND_DENIED", `machine "${alias}": ${message}`, { machine: alias })
  if (err instanceof Error && err.name === "INBOUND_DENIED")
    return failure("INBOUND_DENIED", message, { machine: alias })
  if (err instanceof RpcTimeoutError || DROPPED.has(message))
    return failure(
      "MACHINE_NO_ANSWER",
      `lost machine "${alias}" before it answered: this may or may not have happened`,
      {
        machine: alias,
        hint: `look at the session on ${alias} before trying again`,
      },
    )
  return null
}

export function thrown(envelope: ApiEnvelope): ApiError {
  if (envelope.ok) return new ApiError("the request succeeded", "RPC_ERROR")
  const { code, message, ...data } = envelope.error
  return new ApiError(message, code, data)
}

export function tooOld(alias: string): ApiEnvelope {
  return failure("MACHINE_VERSION_SKEW", `machine "${alias}" runs a Rove too old for this`, {
    machine: alias,
    hint: `upgrade Rove on ${alias} (\`rove update\` there), then retry`,
  })
}

export function failure(code: string, message: string, data: Record<string, unknown>): ApiEnvelope {
  return { apiVersion: ROVE_API_VERSION, ok: false, error: { message, code, ...data } }
}

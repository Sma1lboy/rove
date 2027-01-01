import { spawnSync } from "node:child_process"
import type { ApiEnvelope, DaemonRequestName } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { DaemonRpc } from "../client/daemon-session.ts"
import { ApiError } from "../lib/pure/api-error.ts"
import { quoteShellArgv } from "../lib/pure/shell-command.ts"
import { LOCAL_MACHINE, forwardVerb, machineRequest, withRepoThere } from "./forward.ts"
import type { MachineEntry } from "./registry.ts"
import type { HostRun, MoveHost } from "./session-move.ts"
import { machineSshArgs } from "./ssh-args.ts"

const MAX_TRANSFER = 4 * 1024 * 1024 * 1024

function spawnRun(argv: readonly string[], input?: Buffer): HostRun {
  const [cmd = "", ...args] = argv
  const res = spawnSync(cmd, args, { input, maxBuffer: MAX_TRANSFER })
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? Buffer.alloc(0),
    stderr: res.error ? res.error.message : (res.stderr?.toString("utf8") ?? ""),
  }
}

function unwrap<T>(envelope: ApiEnvelope): T {
  if (envelope.ok) return envelope.result as T
  const { message, code, ...data } = envelope.error
  throw new ApiError(message, code, data)
}

export function localMoveHost(rpc: Pick<DaemonRpc, "request">): MoveHost {
  return {
    name: LOCAL_MACHINE,
    run: spawnRun,
    api: async (verb, params) => unwrap(await rpc.request<ApiEnvelope>("api.invoke", { verb, params })),
    rpc: (method, payload) => rpc.request(method as DaemonRequestName, payload),
  }
}

export function machineMoveHost(entry: MachineEntry): MoveHost {
  const ssh = machineSshArgs(entry.alias, entry)
  const env = entry.loginPath ? ["env", `PATH=${entry.loginPath}:/usr/bin:/bin`] : []
  return {
    name: entry.alias,
    run: (argv, input) => spawnRun([...ssh, quoteShellArgv([...env, ...argv])], input),
    api: async (verb, params) => unwrap(await withRepoThere(() => forwardVerb(entry, verb, params as never))),
    rpc: (method, payload) => machineRequest(entry, method as DaemonRequestName, payload),
  }
}

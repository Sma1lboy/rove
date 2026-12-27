import { AsyncLocalStorage } from "node:async_hooks"
import { ApiError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import { parseBoolLiteral } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import {
  type MachineEntry,
  dedupeMachines,
  isRelayMachine,
  listMachines,
  updateMachine,
} from "@sma1lboy/rove-core/machines/registry.ts"
import {
  type RepoIdentity,
  isLocalCheckout,
  repoIdentity,
  unpushedCommits,
} from "@sma1lboy/rove-core/machines/repo-identity.ts"
import { findCheckouts, parseRepoRef } from "@sma1lboy/rove-core/machines/repo-ref.ts"
import { localDaemonSocketPath, localPtySocketPath, useStdioTransport } from "@sma1lboy/rove-core/machines/ssh-args.ts"
import { getSavedRepos } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { connectIfRunning } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { Published, PublishedRepo } from "@sma1lboy/rove-daemon/daemon/contracts/land-contracts.ts"
import type {
  ApiEnvelope,
  ApiParams,
  DaemonRequestName,
  SerializedTask,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { type MachineLoad, readMachineLoad } from "@sma1lboy/rove-daemon/machine-load.ts"
import { taskRepos } from "@sma1lboy/rove-daemon/task-tree.ts"
import { recordSend } from "../client/dispatch-provenance.ts"
import { type AskOptions, answers, farClient, invokeThere, requestWhileAlive } from "./ask-machine.ts"
import { withinDeadline } from "./deadline.ts"
import { discoverMachine, learnedFrom } from "./discover.ts"
import { failure, machineFailure, offline, thrown, unseen } from "./failure.ts"
import { clearUnreachable, knownUnreachable, markUnreachable } from "./reachability.ts"
import { wakeSandbox } from "./sandboxes/wake.ts"
import { ensureForwards } from "./tunnel.ts"

export const LOCAL_MACHINE = "local"
export const AUTO_MACHINE = "auto"
const LOCAL_HEAD_START = 0.25

export const HUB_VERBS: ReadonlySet<string> = new Set(["session-move"])

export async function machineDaemonSocket(entry: MachineEntry, signal?: AbortSignal): Promise<string | null> {
  const socketPath = await openDaemonSocket(entry, signal)
  if (socketPath) clearUnreachable(entry.alias)
  else markUnreachable(entry)
  return socketPath
}

async function openDaemonSocket(entry: MachineEntry, signal?: AbortSignal): Promise<string | null> {
  const socketPath = localDaemonSocketPath(entry.alias, undefined, entry)
  if (isRelayMachine(entry))
    return (await ensureForwards({
      alias: entry.alias,
      config: entry,
      remoteDaemonSocket: "",
      remotePtySocket: "",
      signal,
    }))
      ? socketPath
      : null
  const stdio = useStdioTransport(undefined, entry)
  if (!stdio && (await answers(socketPath))) return socketPath
  if (!entry.sockets || !(await forward(entry, entry.sockets, signal))) return null
  if (stdio || (await answers(socketPath))) return socketPath
  if (signal?.aborted) return null
  const found = await discoverMachine(entry.alias, entry, { signal })
  if (!found.ok) return null
  const learned = learnedFrom(found)
  updateMachine(entry.alias, learned)
  const known = { ...entry, ...learned }
  if (!(await forward(known, learned.sockets, signal))) return null
  const learnedPath = localDaemonSocketPath(entry.alias, undefined, known)
  return useStdioTransport(undefined, known) || (await answers(learnedPath)) ? learnedPath : null
}

function forward(
  entry: MachineEntry,
  sockets: { readonly daemon: string; readonly pty: string },
  signal?: AbortSignal,
): Promise<boolean> {
  return ensureForwards({
    alias: entry.alias,
    config: { ...entry, sockets },
    remoteDaemonSocket: sockets.daemon,
    remotePtySocket: sockets.pty,
    signal,
  })
}

export async function machineRequest<T>(
  entry: MachineEntry,
  method: DaemonRequestName,
  payload: Record<string, unknown>,
): Promise<T> {
  const socketPath = await machineDaemonSocket(entry)
  if (!socketPath) throw thrown(offline(entry))
  const client = farClient(socketPath)
  try {
    await client.connect().catch(() => {
      throw thrown(offline(entry))
    })
    return await requestWhileAlive<T>(client, method, payload)
  } catch (err) {
    const known = err instanceof ApiError ? null : machineFailure(entry, err)
    throw known ? thrown(known) : err
  } finally {
    client.close()
  }
}

type Tasks = { readonly tasks?: SerializedTask[] }

export async function machineTasks(
  entry: MachineEntry,
  signal?: AbortSignal,
  fields?: readonly string[],
): Promise<SerializedTask[] | null> {
  if (knownUnreachable(entry)) return null
  const res = await askOnce<Tasks>(entry, signal, "task.list", fields && { fields })
  return res && (res.tasks ?? [])
}

async function askOnce<T>(
  entry: MachineEntry,
  signal: AbortSignal | undefined,
  name: DaemonRequestName,
  payload?: unknown,
): Promise<T | null> {
  const socketPath = await machineDaemonSocket(entry, signal)
  if (!socketPath || signal?.aborted) return null
  const client = farClient(socketPath)
  signal?.addEventListener("abort", () => client.close(), { once: true })
  try {
    return await client.request<T>(name, payload)
  } catch {
    return null
  } finally {
    client.close()
  }
}

export async function autoMachineFor(params: ApiParams): Promise<string | undefined> {
  return (await pickMachine(machineLoad, undefined, repoHosts(params))).entry?.alias
}

export function requireMachine(alias: string): MachineEntry {
  const entry = listMachines().find((m) => m.alias === alias)
  if (entry) return entry
  throw new ApiError(`no machine named "${alias}"`, "UNKNOWN_MACHINE", {
    hint: "list the registered machines and retry with one of their aliases, or register it first",
    nextCommandArgs: ["machine", "list"],
  })
}

export async function machineLoad(entry: MachineEntry, signal?: AbortSignal): Promise<number | null> {
  if (knownUnreachable(entry)) return null
  const res = await askOnce<{ load?: MachineLoad }>(entry, signal, "daemon.status")
  return res?.load?.load ?? null
}

export async function pickMachine(
  readLoad: (entry: MachineEntry, signal: AbortSignal) => Promise<number | null> = machineLoad,
  machines: readonly MachineEntry[] = dedupeMachines(listMachines()),
  hosts?: (entry: MachineEntry | null) => Promise<boolean>,
  localLoad: number = readMachineLoad().load ?? 0,
): Promise<{
  readonly entry: MachineEntry | null
  readonly loads: Readonly<Record<string, number>>
  readonly skipped?: readonly string[]
}> {
  const remote = await Promise.all(machines.map((entry) => withinDeadline((signal) => readLoad(entry, signal))))
  const loads: Record<string, number> = { [LOCAL_MACHINE]: localLoad }
  machines.forEach((entry, i) => {
    const load = remote[i]
    if (load !== null && load !== undefined) loads[entry.alias] = load
  })
  let pool: (MachineEntry | null)[] = [null, ...machines.filter((entry) => loads[entry.alias] !== undefined)]
  let skipped: string[] | undefined
  if (hosts) {
    const ok = await Promise.all(pool.map((entry) => hosts(entry).catch(() => false)))
    if (ok.some(Boolean)) {
      skipped = pool.filter((_, i) => !ok[i]).map((entry) => entry?.alias ?? LOCAL_MACHINE)
      pool = pool.filter((_, i) => ok[i])
    }
  }
  let best: MachineEntry | null = null
  let bestScore = Number.POSITIVE_INFINITY
  for (const entry of pool) {
    const score = entry ? (loads[entry.alias] ?? 0) : localLoad - LOCAL_HEAD_START
    if (score < bestScore) {
      best = entry
      bestScore = score
    }
  }
  return { entry: best, loads, ...(skipped ? { skipped } : {}) }
}

export function repoWanted(repo: unknown): RepoIdentity | null {
  if (typeof repo !== "string") return null
  const ref = parseRepoRef(repo)
  if (ref.kind === "id") return { origin: ref.id }
  return isLocalCheckout(ref.path) ? repoIdentity(ref.path) : null
}

export function repoHosts(params: ApiParams): ((entry: MachineEntry | null) => Promise<boolean>) | undefined {
  if (flagOn(params.clone)) return undefined
  const want = repoWanted(params.repo)
  if (!want || (!want.origin && !want.root)) return undefined
  const here = typeof params.repo === "string" && parseRepoRef(params.repo).kind === "path" ? params.repo : null
  const base = typeof params["base-branch"] === "string" ? params["base-branch"] : "HEAD"
  const ahead = here !== null && isLocalCheckout(here) && (unpushedCommits(here, base) ?? 0) > 0
  return async (entry) => {
    if (entry === null) {
      if (here !== null) return true
      return getSavedRepos().some((path) => findCheckouts(want, [{ path, identity: repoIdentity(path) ?? {} }]).length)
    }
    if (ahead) return false
    const socket = await machineDaemonSocket(entry)
    if (!socket) return false
    const client = farClient(socket)
    try {
      const res = await invokeThere(client, entry.alias, "repo-match", {
        ...(want.origin ? { origin: want.origin } : {}),
        ...(want.root ? { root: want.root } : {}),
      })
      return res.ok && Boolean((res.result as { repo?: string | null }).repo)
    } finally {
      client.close()
    }
  }
}

export async function routeTarget(args: {
  readonly machine?: string
  readonly taskId?: string
  readonly isLocalTask: (taskId: string) => Promise<boolean>
  readonly params?: ApiParams
  readonly verb?: string
}): Promise<MachineEntry | null> {
  if (args.machine === AUTO_MACHINE) {
    const hosts = args.params ? repoHosts(args.params) : undefined
    return (await pickMachine(machineLoad, undefined, hosts)).entry
  }
  if (args.machine !== undefined && args.machine !== LOCAL_MACHINE) return requireMachine(args.machine)
  if (args.machine === LOCAL_MACHINE || !args.taskId) return null
  const machines = dedupeMachines(listMachines())
  if (machines.length === 0 || (await args.isLocalTask(args.taskId))) return null
  const listed = (entry: MachineEntry, signal?: AbortSignal) =>
    askOnce<Tasks>(entry, signal, "task.list", { fields: ["id"] })
  const holds = (answer: Tasks | null | undefined) => answer?.tasks?.some((task) => task.id === args.taskId) === true
  const asleep = machines.filter((entry) => knownUnreachable(entry))
  const silent: MachineEntry[] = []
  for (const group of [machines.filter((entry) => !asleep.includes(entry)), asleep]) {
    const answers = await Promise.all(group.map((entry) => withinDeadline((signal) => listed(entry, signal))))
    const holder = group.find((_, i) => holds(answers[i]))
    if (holder) return holder
    silent.push(...group.filter((_, i) => !answers[i]))
  }
  const away = await unseen(silent, args.taskId)
  if (!away) return null
  const mine = (entry: MachineEntry) => Number(entry.sandbox?.ownerRemote === args.taskId)
  for (const entry of silent.toSorted((a, b) => mine(b) - mine(a))) {
    const up = await wakeSandbox(args.verb, entry, () => machineDaemonSocket(entry))
    if (up && holds(await listed(entry))) return entry
  }
  throw away
}

export async function forwardVerb(
  entry: MachineEntry,
  verb: string,
  params: ApiParams,
  socketPath?: string,
  opts: AskOptions = {},
): Promise<ApiEnvelope> {
  if (
    verb === "land" &&
    params.verify !== undefined &&
    parseBoolLiteral(String(params.verify)) !== false &&
    !parseBoolLiteral(String(params["dry-run"]))
  ) {
    return failure(
      "VERIFY_UNSUPPORTED",
      "Remote land cannot review before publishing. Run verify separately on the target machine.",
      { machine: entry.alias },
    )
  }
  let target = socketPath ?? (await machineDaemonSocket(entry))
  target ??= await wakeSandbox(verb, entry, () => machineDaemonSocket(entry, opts.signal), opts.signal)
  if (!target) return offline(entry)
  if (opts.signal?.aborted) return failure("STOPPED", "stopped before it was asked", { machine: entry.alias })
  const client = farClient(target)
  const hangUp = () => client.close()
  opts.signal?.addEventListener("abort", hangUp, { once: true })
  try {
    if (
      await client.connect().then(
        () => false,
        () => true,
      )
    )
      return offline(entry)
    const repo = await translateRepo(client, entry.alias, params)
    if (repo.failure) return repo.failure
    if (verb === "land" && params["dry-run"] === undefined) {
      const published = await invokeThere(client, entry.alias, "publish", {
        "task-id": params["task-id"],
      } as ApiParams)
      return published.ok ? await nameUnpushed(client, entry.alias, params["task-id"], published) : published
    }
    const envelope = await invokeThere(client, entry.alias, verb, repo.params, opts)
    await recordHere(verb, params, envelope)
    if (verb === "publish" && envelope.ok) return await nameUnpushed(client, entry.alias, params["task-id"], envelope)
    return envelope
  } catch (err) {
    return (
      machineFailure(entry, err) ??
      failure("RPC_ERROR", `machine "${entry.alias}": ${errorMessage(err)}`, { machine: entry.alias })
    )
  } finally {
    opts.signal?.removeEventListener("abort", hangUp)
    client.close()
  }
}

async function nameUnpushed(
  client: RoveDaemonClient,
  machine: string,
  taskId: unknown,
  published: ApiEnvelope & { readonly ok: true },
): Promise<ApiEnvelope> {
  const result = published.result as Published | undefined
  if (!result || result.repos) return published
  const read = await client.request<{ task: SerializedTask }>("task.get", { taskId }).catch(() => null)
  if (!read) return { ...published, result: { ...result, othersUnread: true } }
  const [primary, ...rest] = taskRepos(read.task)
  if (!primary || rest.length === 0) return published
  const { branch, pushed, pr, prError } = result
  const repos: PublishedRepo[] = [
    { name: primary.name, branch, pushed, pr, ...(prError ? { prError } : {}) },
    ...rest.map((repo) => ({
      name: repo.name,
      branch: repo.branch,
      pushed: false,
      pr: null,
      error: `the Rove on ${machine} is too old to push more than the first repository; update it there and push again`,
    })),
  ]
  return { ...published, result: { ...result, repos } }
}

async function recordHere(verb: string, params: ApiParams, envelope: ApiEnvelope): Promise<void> {
  if ((verb !== "send" && verb !== "dispatch") || !envelope.ok || typeof params.prompt !== "string") return
  const sent = envelope.result as {
    taskId?: unknown
    childTaskId?: unknown
    session?: unknown
    tabId?: unknown
    delivered?: unknown
  }
  const taskId = typeof sent.childTaskId === "string" ? sent.childTaskId : sent.taskId
  if (typeof taskId !== "string") return
  const tabId =
    typeof sent.tabId === "string"
      ? sent.tabId
      : typeof sent.session === "string"
        ? sent.session.split("::")[1]
        : undefined
  const local = await connectIfRunning().catch(() => null)
  if (!local) return
  try {
    await recordSend(local, {
      taskId,
      ...(tabId ? { tabId } : {}),
      prompt: params.prompt,
      delivered: sent.delivered === true,
    })
  } finally {
    local.close()
  }
}

const repoThere = new AsyncLocalStorage<boolean>()

export function withRepoThere<T>(run: () => T): T {
  return repoThere.run(true, run)
}

async function translateRepo(
  client: RoveDaemonClient,
  alias: string,
  params: ApiParams,
): Promise<{ params: ApiParams; failure?: undefined } | { failure: ApiEnvelope }> {
  const repo = params.repo
  if (typeof repo !== "string") return { params }
  const ref = parseRepoRef(repo)
  const local = ref.kind === "path" && !repoThere.getStore() && isLocalCheckout(ref.path)
  if (ref.kind === "path" && !local) return { params }
  const identity: RepoIdentity | null = ref.kind === "id" ? { origin: ref.id } : repoIdentity(repo)
  if (!identity?.origin && !identity?.root) return { params }
  const allowFork = flagOn(params["allow-fork"])
  const ask = await invokeThere(client, alias, "repo-match", {
    ...(identity.origin ? { origin: identity.origin } : {}),
    ...(identity.root ? { root: identity.root } : {}),
    ...(allowFork ? { "allow-fork": true } : {}),
  })
  if (!ask.ok) return ask.error.code === "MACHINE_VERSION_SKEW" ? { params } : { failure: ask }
  const answer = ask.result as { repo?: string | null; fork?: string }
  const found = answer.repo
  if (found) {
    const base = params["base-branch"]
    const unpushed = local && typeof base === "string" ? unpushedCommits(repo, base) : null
    if (typeof base === "string" && unpushed) {
      const named = parseRepoRef(identity.origin ?? "")
      const id = named.kind === "id" && named.id === identity.origin ? identity.origin : undefined
      const theirs = isLocalCheckout(found) ? id : found
      return {
        failure: failure(
          "UNPUSHED_BASE",
          `${base} in ${repo} on this computer has ${unpushed} commit${unpushed === 1 ? "" : "s"} no remote has, so ${alias} cannot base a task on it`,
          {
            hint: `push it first (\`git -C ${repo} push -u origin ${base}\`), then dispatch again${theirs ? `. If you mean the ${base} ${alias} already has, pass --repo ${theirs}` : ""}`,
          },
        ),
      }
    }
    return { params: { ...params, repo: found } }
  }
  if (answer.fork) {
    return {
      failure: failure(
        "FORK_MATCH",
        `machine "${alias}" only has ${answer.fork}, a fork of ${identity.origin ?? repo} (same history, other origin)`,
        { hint: "pass --allow-fork to use it, or --clone with the repo id to fetch the repo itself there" },
      ),
    }
  }
  if (flagOn(params.clone) && identity.origin) {
    return { params: { ...params, repo: ref.kind === "id" ? repo : identity.origin } }
  }
  return {
    failure: failure("NO_REMOTE_CHECKOUT", `machine "${alias}" has no checkout of ${identity.origin ?? repo}`, {
      hint: identity.origin
        ? `pass --clone to clone it on ${alias}, or --repo with ${alias}'s own path`
        : `clone it on ${alias} (and open it there once so Rove knows it), or pass --repo with ${alias}'s own path`,
    }),
  }
}

const flagOn = (value: unknown): boolean => value === true || value === "true"

const NEEDS_ENGINE_THERE = ["count", "agents", "fork", "worktree-only", "workspace", "isolate-in"]

export function addStaysHere(verb: string, params: ApiParams): boolean {
  if (verb !== "add" || flagOn(params["engine-there"])) return false
  if (NEEDS_ENGINE_THERE.some((name) => params[name] !== undefined)) return false
  return !Array.isArray(params.repo) || params.repo.length <= 1
}

export async function invokeRouted(args: {
  readonly verb: string
  readonly params: ApiParams
  readonly machine?: string
  readonly forwarded?: boolean
  readonly isLocalTask: (taskId: string) => Promise<boolean>
  readonly runHere: (params: ApiParams) => Promise<ApiEnvelope>
}): Promise<ApiEnvelope> {
  if (args.forwarded || HUB_VERBS.has(args.verb)) return args.runHere(args.params)
  const taskId = args.params["task-id"]
  let target: MachineEntry | null
  try {
    target = await routeTarget({
      machine: args.machine,
      taskId: typeof taskId === "string" ? taskId : undefined,
      isLocalTask: args.isLocalTask,
      params: args.params,
      verb: args.verb,
    })
  } catch (err) {
    if (!(err instanceof ApiError)) throw err
    return failure(err.code, err.message, err.data ?? {})
  }
  if (!target) return args.runHere(args.params)
  if (addStaysHere(args.verb, args.params)) return args.runHere({ ...args.params, "workspace-on": target.alias })
  const { "engine-there": _, ...params } = args.params
  return forwardVerb(target, args.verb, params)
}

export async function machinePtySocket(alias: string): Promise<string> {
  const entry = requireMachine(alias)
  if (!(await machineDaemonSocket(entry))) throw thrown(offline(entry))
  return localPtySocketPath(alias, undefined, requireMachine(alias))
}

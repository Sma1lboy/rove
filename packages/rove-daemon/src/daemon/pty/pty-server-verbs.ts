import { readFileSync, statSync } from "node:fs"
import type { Socket } from "node:net"
import { spawnDetachedDaemon } from "../../client/detached-spawn.ts"
import { parseAutomationEnvPolicy } from "../automations/automation-env.ts"
import {
  DAEMON_PROTOCOL_VERSION,
  type DaemonFrame,
  HANDOFF_IN_PROGRESS,
  HANDOFF_UNSUPPORTED,
  PTY_STOP_REFUSED,
  type PtyCheckedOpenResult,
  type PtyWriteResult,
} from "../contracts/protocol.ts"
import { objectPayload, optionalBoolean, requireString } from "../handlers/handler-validators.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { defaultTasksIndexPath } from "../infra/paths.ts"
import type { ClientWriter } from "../runtime/client-writer.ts"
import { parseTerminalDefaultColors } from "../tasks/terminal-colors.ts"
import type { PtyHost, PtySessionInfo } from "./pty-host.ts"
import type { RestoreGate } from "./pty-restore-gate.ts"
import { withoutPtyJob } from "./win-pty-job.ts"

export interface PtyClientState {
  watchProgramStatus?: boolean
  socket: Socket
  writer: ClientWriter
}

export type PtyRequest = Extract<DaemonFrame, { type: "request" }>

export interface PtyVerbDeps {
  readonly ptys: PtyHost
  readonly writeFrame: (client: Pick<PtyClientState, "writer">, frame: DaemonFrame) => void
  readonly requestStop: () => void
  readonly prepareSpawn?: () => Promise<void> | undefined
  readonly version?: string
  readonly restoreGate?: RestoreGate
  readonly handingOff?: () => boolean
  readonly handoff?: () => Promise<unknown>
}

const ADMISSION_VERBS = new Set(["pty.open", "pty.openChecked", "pty.warm"])

type PtyVerbHandler = (req: PtyRequest, client: PtyClientState, deps: PtyVerbDeps) => unknown

function handlePtyOpenRequest(req: PtyRequest, client: PtyClientState, deps: PtyVerbDeps): unknown {
  const payload = objectPayload(req.payload)
  const key = requireString(payload, "key")
  const run = (): unknown => {
    const session = deps.ptys.get(key)
    if (req.name === "pty.open" && !session?.alive && session?.restored && deps.restoreGate) {
      return deps.restoreGate.admit(key, payload.answersQueries === true).then(() => openPty(req, client, deps))
    }
    return openPty(req, client, deps)
  }
  const ending = deps.ptys.evictionEnded(key)
  const pending = ending ? ending.then(() => deps.prepareSpawn?.()) : deps.prepareSpawn?.()
  return pending ? pending.then(run) : run()
}

function handlePtyKill(req: PtyRequest, _client: PtyClientState, deps: PtyVerbDeps): unknown {
  const payload = objectPayload(req.payload)
  const key = requireString(payload, "key")
  const reason = payload.reason === "rove-update" || payload.reason === "rove-replace" ? payload.reason : "owner-stop"
  if ("expectedGeneration" in payload) {
    const expected = requireString(payload, "expectedGeneration")
    if (payload.wait !== true) return deps.ptys.killIfGeneration(key, expected)
    const session = deps.ptys.get(key)
    if (!session || session.generation !== expected)
      return { accepted: false, reason: session ? "generation-mismatch" : "missing-session" }
  }
  if (optionalBoolean(payload, "wait") === true) {
    return deps.ptys.kill(key, reason).then(
      () => ({ accepted: true, ended: true, ...(payload.reason !== undefined && { reason }) }),
      (err) => {
        logDaemonError("pty-kill", err)
        return { accepted: true, ended: false }
      },
    )
  }
  void deps.ptys.kill(key, reason).catch((err) => logDaemonError("pty-kill", err))
  return { accepted: true }
}

function handleSpawnDetached(req: PtyRequest): unknown {
  if (process.platform !== "win32") throw new Error("spawn.detached is Windows-only")
  const payload = objectPayload(req.payload)
  const env = objectPayload(payload.env)
  spawnDetachedDaemon(
    requireString(payload, "command"),
    Array.isArray(payload.args) ? payload.args.filter((a): a is string => typeof a === "string") : [],
    withoutPtyJob(
      Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => typeof e[1] === "string")),
    ),
    requireString(payload, "logPath"),
  )
  return {}
}

function handleDaemonStop(req: PtyRequest, _client: PtyClientState, deps: PtyVerbDeps): unknown {
  const live = deps.ptys.liveCount()
  if (live > 0 && optionalBoolean(objectPayload(req.payload), "force") !== true) {
    throw Object.assign(new Error(`pty host holds ${live} live session(s); daemon.stop needs force to end them`), {
      name: PTY_STOP_REFUSED,
    })
  }
  deps.requestStop()
  return {}
}

const PTY_VERB_HANDLERS: Record<string, PtyVerbHandler> = {
  hello: () => ({ protocolVersion: DAEMON_PROTOCOL_VERSION, ptyHost: true, pid: process.pid }),
  "pty.openChecked": handlePtyOpenRequest,
  "pty.open": handlePtyOpenRequest,
  "pty.evict": (req, _client, deps) => {
    if (deps.handingOff?.()) return { evicted: false, reason: "handing-off" }
    const payload = objectPayload(req.payload)
    return deps.ptys.evict(
      requireString(payload, "key"),
      requireString(payload, "expectedGeneration"),
      typeof payload.expectedOffset === "number" ? payload.expectedOffset : undefined,
    )
  },
  "pty.write": (req, _client, deps) => {
    const payload = objectPayload(req.payload)
    const data = typeof payload.data === "string" ? payload.data : ""
    return { written: deps.ptys.write(requireString(payload, "key"), data) } satisfies PtyWriteResult
  },
  "pty.writeIf": (req, _client, deps) => {
    const payload = objectPayload(req.payload)
    const key = requireString(payload, "key")
    const seen = deps.ptys.peek(key, payload.offset as number)
    if (seen.offset !== payload.offset || seen.inputAt !== payload.inputAt) return { written: false }
    const written = deps.ptys.write(key, requireString(payload, "data"))
    const { inputAt, handAt } = deps.ptys.peek(key, seen.offset)
    return { written, inputAt, handAt } satisfies PtyWriteResult
  },
  "pty.resize": (req, _client, deps) => {
    const payload = objectPayload(req.payload)
    deps.ptys.resize(
      requireString(payload, "key"),
      typeof payload.cols === "number" ? payload.cols : 80,
      typeof payload.rows === "number" ? payload.rows : 24,
    )
    return {}
  },
  "pty.colors": (req, _client, deps) => {
    const payload = objectPayload(req.payload)
    const colors = parseTerminalDefaultColors(payload.defaultColors)
    if (colors) deps.ptys.setColors(requireString(payload, "key"), colors)
    return {}
  },
  "pty.kill": handlePtyKill,
  "pty.rename": (req, _client, deps) => {
    const payload = objectPayload(req.payload)
    return { renamed: deps.ptys.rename(requireString(payload, "from"), requireString(payload, "to")) }
  },
  "pty.detach": (req, client, deps) => {
    const payload = objectPayload(req.payload)
    deps.ptys.detach(
      requireString(payload, "key"),
      client,
      payload.parked === true,
      typeof payload.parkedScreenBytes === "number" ? payload.parkedScreenBytes : 0,
    )
    return {}
  },
  "pty.watchStatus": (_req, client, deps) => {
    client.watchProgramStatus = true
    for (const session of deps.ptys.list()) {
      if (session.programStatusEvent) {
        deps.writeFrame(client, { type: "event", name: "pty.programStatus", payload: session.programStatusEvent })
      }
    }
    return { supported: true }
  },
  "pty.list": (_req, _client, deps) => {
    const sessions = deps.ptys.list()
    return {
      pid: process.pid,
      rssBytes: process.memoryUsage().rss,
      sessions,
      emptyIsFinal: true,
      admissionToken: admissionTokenFrom(sessions),
      stats: deps.ptys.statsWithoutFlush(),
      ...(deps.version ? { version: deps.version } : {}),
    }
  },
  "pty.peek": (req, _client, deps) => {
    const payload = objectPayload(req.payload)
    return deps.ptys.peek(
      requireString(payload, "key"),
      typeof payload.sinceOffset === "number" ? payload.sinceOffset : undefined,
      payload.preamble === true,
    )
  },
  "pty.warm": (req, _client, deps) => {
    const payload = objectPayload(req.payload)
    const run = () => {
      deps.ptys.warm(
        requireString(payload, "cwd"),
        typeof payload.shell === "string" ? payload.shell : undefined,
        typeof payload.cols === "number" ? payload.cols : undefined,
        typeof payload.rows === "number" ? payload.rows : undefined,
      )
      return {}
    }
    const pending = deps.prepareSpawn?.()
    return pending ? pending.then(run) : run()
  },
  "pty.handoff": (_req, _client, deps) => {
    if (!deps.handoff) {
      throw Object.assign(new Error(`${HANDOFF_UNSUPPORTED}: this pty host cannot hand off live sessions`), {
        name: HANDOFF_UNSUPPORTED,
      })
    }
    return deps.handoff()
  },
  "spawn.detached": handleSpawnDetached,
  "daemon.stop": handleDaemonStop,
}

const handingOffError = (): Error =>
  Object.assign(new Error(`${HANDOFF_IN_PROGRESS}: pty host is handing off; retry on the new host`), {
    name: HANDOFF_IN_PROGRESS,
  })

export function dispatchPtyRequest(req: PtyRequest, client: PtyClientState, deps: PtyVerbDeps): unknown {
  if ((ADMISSION_VERBS.has(req.name) && deps.handingOff?.()) || (req.name === "pty.list" && deps.ptys.handedOver)) {
    throw handingOffError()
  }
  const handler = Object.hasOwn(PTY_VERB_HANDLERS, req.name) ? PTY_VERB_HANDLERS[req.name] : undefined
  if (!handler) throw new Error(`unknown pty-host request: ${req.name}`)
  return handler(req, client, deps)
}

function openPty(req: PtyRequest, client: PtyClientState, deps: PtyVerbDeps): unknown {
  if (deps.handingOff?.()) throw handingOffError()
  const { ptys } = deps
  const payload = objectPayload(req.payload)
  if (req.name === "pty.openChecked" && requireString(payload, "admissionToken") !== admissionToken(ptys)) {
    return { kind: "changed" } satisfies PtyCheckedOpenResult
  }
  const key = requireString(payload, "key")
  const session = ptys.get(key)
  if ((!session || (!session.alive && session.restored)) && archivedTask(key)) {
    throw new Error(`TASK_ARCHIVED: task ${key.split("::")[0]} is archived; unarchive it to open a session`)
  }
  const envPolicy = parseAutomationEnvPolicy(payload.envPolicy)
  const open = ptys.open(
    key,
    {
      cwd: requireString(payload, "cwd"),
      command: Array.isArray(payload.command)
        ? payload.command.filter((c): c is string => typeof c === "string")
        : undefined,
      shell: typeof payload.shell === "string" ? payload.shell : undefined,
      cols: typeof payload.cols === "number" ? payload.cols : undefined,
      rows: typeof payload.rows === "number" ? payload.rows : undefined,
      defaultColors: parseTerminalDefaultColors(payload.defaultColors) ?? undefined,
      ...(envPolicy ? { envPolicy } : {}),
    },
    client,
    (frame) => deps.writeFrame(client, frame),
    typeof payload.sinceOffset === "number" ? payload.sinceOffset : undefined,
    typeof payload.sincePid === "number" ? payload.sincePid : undefined,
    payload.answersQueries === true,
  )
  return req.name === "pty.openChecked" ? ({ kind: "opened", open } satisfies PtyCheckedOpenResult) : open
}

function admissionTokenFrom(sessions: readonly PtySessionInfo[]): string {
  return JSON.stringify(sessions.map((s) => [s.key, s.generation, s.pid, s.alive]))
}

function admissionToken(ptys: PtyHost): string {
  return admissionTokenFrom(ptys.list())
}

let archivedCache: {
  readonly path: string
  readonly ino: bigint
  readonly mtimeNs: bigint
  readonly size: bigint
  readonly ids: ReadonlySet<string>
} | null = null

function archivedTask(key: string): boolean {
  const sep = key.indexOf("::")
  const taskId = sep === -1 ? key : key.slice(0, sep)
  const path = defaultTasksIndexPath()
  try {
    const st = statSync(path, { bigint: true })
    if (
      archivedCache &&
      archivedCache.path === path &&
      archivedCache.ino === st.ino &&
      archivedCache.mtimeNs === st.mtimeNs &&
      archivedCache.size === st.size
    ) {
      return archivedCache.ids.has(taskId)
    }
    const index = JSON.parse(readFileSync(path, "utf8")) as {
      tasks?: { id?: string; archived?: boolean }[]
    }
    const ids = new Set<string>()
    if (Array.isArray(index.tasks)) {
      for (const task of index.tasks) {
        if (task.archived === true && typeof task.id === "string") ids.add(task.id)
      }
    }
    archivedCache = { path, ino: st.ino, mtimeNs: st.mtimeNs, size: st.size, ids }
    return ids.has(taskId)
  } catch {
    archivedCache = null
    return false
  }
}

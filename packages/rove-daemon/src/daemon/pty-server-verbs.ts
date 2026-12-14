import { readFileSync } from "node:fs"
import type { Socket } from "node:net"
import { spawnDetachedDaemon } from "../client/detached-spawn.ts"
import { parseAutomationEnvPolicy } from "./automation-env.ts"
import type { ClientWriter } from "./client-writer.ts"
import { logDaemonError } from "./crash-log.ts"
import { objectPayload, optionalBoolean, requireString } from "./handler-validators.ts"
import { defaultTasksIndexPath } from "./paths.ts"
import {
  DAEMON_PROTOCOL_VERSION,
  type DaemonFrame,
  HANDOFF_IN_PROGRESS,
  HANDOFF_UNSUPPORTED,
  PTY_STOP_REFUSED,
  PTY_WRITE_FAILED,
  type PtyCheckedOpenResult,
} from "./protocol.ts"
import type { PtyHost } from "./pty-host.ts"
import type { RestoreGate } from "./pty-restore-gate.ts"
import { parseTerminalDefaultColors } from "./terminal-colors.ts"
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
  readonly version?: string
  readonly restoreGate?: RestoreGate
  readonly handingOff?: () => boolean
  readonly handoff?: () => Promise<unknown>
}

const ADMISSION_VERBS = new Set(["pty.open", "pty.openChecked", "pty.warm"])

export function dispatchPtyRequest(req: PtyRequest, client: PtyClientState, deps: PtyVerbDeps): unknown {
  const { ptys } = deps
  if (ADMISSION_VERBS.has(req.name) && deps.handingOff?.()) {
    throw Object.assign(new Error(`${HANDOFF_IN_PROGRESS}: pty host is handing off; retry on the new host`), {
      name: HANDOFF_IN_PROGRESS,
    })
  }
  switch (req.name) {
    case "hello":
      return { protocolVersion: DAEMON_PROTOCOL_VERSION, ptyHost: true, pid: process.pid }
    case "pty.openChecked":
    case "pty.open": {
      const payload = objectPayload(req.payload)
      const key = requireString(payload, "key")
      const session = ptys.list().find((s) => s.key === key)
      if (req.name === "pty.open" && !session?.alive && session?.restored && deps.restoreGate) {
        return deps.restoreGate.admit(key, payload.answersQueries === true).then(() => openPty(req, client, deps))
      }
      return openPty(req, client, deps)
    }
    case "pty.evict": {
      const payload = objectPayload(req.payload)
      return ptys.evict(requireString(payload, "key"), requireString(payload, "expectedGeneration"))
    }
    case "pty.write": {
      const payload = objectPayload(req.payload)
      const key = requireString(payload, "key")
      if (!ptys.write(key, typeof payload.data === "string" ? payload.data : "")) {
        throw Object.assign(new Error(`pty write failed on ${key}`), { name: PTY_WRITE_FAILED })
      }
      return {}
    }
    case "pty.resize": {
      const payload = objectPayload(req.payload)
      ptys.resize(
        requireString(payload, "key"),
        typeof payload.cols === "number" ? payload.cols : 80,
        typeof payload.rows === "number" ? payload.rows : 24,
      )
      return {}
    }
    case "pty.colors": {
      const payload = objectPayload(req.payload)
      const colors = parseTerminalDefaultColors(payload.defaultColors)
      if (colors) ptys.setColors(requireString(payload, "key"), colors)
      return {}
    }
    case "pty.kill": {
      const payload = objectPayload(req.payload)
      const key = requireString(payload, "key")
      if ("expectedGeneration" in payload)
        return ptys.killIfGeneration(key, requireString(payload, "expectedGeneration"))
      if (optionalBoolean(payload, "wait") === true) {
        return ptys.kill(key).then(
          () => ({ accepted: true, ended: true }),
          (err) => {
            logDaemonError("pty-kill", err)
            return { accepted: true, ended: false }
          },
        )
      }
      void ptys.kill(key).catch((err) => logDaemonError("pty-kill", err))
      return { accepted: true }
    }
    case "pty.rename": {
      const payload = objectPayload(req.payload)
      return { renamed: ptys.rename(requireString(payload, "from"), requireString(payload, "to")) }
    }
    case "pty.detach":
      {
        const payload = objectPayload(req.payload)
        ptys.detach(
          requireString(payload, "key"),
          client,
          payload.parked === true,
          typeof payload.parkedScreenBytes === "number" ? payload.parkedScreenBytes : 0,
        )
      }
      return {}
    case "pty.watchStatus":
      client.watchProgramStatus = true
      for (const session of ptys.list()) {
        if (session.programStatusEvent)
          deps.writeFrame(client, { type: "event", name: "pty.programStatus", payload: session.programStatusEvent })
      }
      return { supported: true }
    case "pty.list":
      return {
        pid: process.pid,
        rssBytes: process.memoryUsage().rss,
        sessions: ptys.list(),
        admissionToken: admissionToken(ptys),
        stats: ptys.stats(),
        ...(deps.version ? { version: deps.version } : {}),
      }
    case "pty.peek": {
      const payload = objectPayload(req.payload)
      return ptys.peek(
        requireString(payload, "key"),
        typeof payload.sinceOffset === "number" ? payload.sinceOffset : undefined,
        payload.preamble === true,
      )
    }
    case "pty.warm": {
      const payload = objectPayload(req.payload)
      ptys.warm(
        requireString(payload, "cwd"),
        typeof payload.shell === "string" ? payload.shell : undefined,
        typeof payload.cols === "number" ? payload.cols : undefined,
        typeof payload.rows === "number" ? payload.rows : undefined,
      )
      return {}
    }
    case "pty.handoff":
      if (!deps.handoff) {
        throw Object.assign(new Error(`${HANDOFF_UNSUPPORTED}: this pty host cannot hand off live sessions`), {
          name: HANDOFF_UNSUPPORTED,
        })
      }
      return deps.handoff()
    case "spawn.detached": {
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
    case "daemon.stop": {
      const live = ptys.liveCount()
      if (live > 0 && optionalBoolean(objectPayload(req.payload), "force") !== true) {
        throw Object.assign(new Error(`pty host holds ${live} live session(s); daemon.stop needs force to end them`), {
          name: PTY_STOP_REFUSED,
        })
      }
      deps.requestStop()
      return {}
    }
    default:
      throw new Error(`unknown pty-host request: ${req.name}`)
  }
}

function openPty(req: PtyRequest, client: PtyClientState, deps: PtyVerbDeps): unknown {
  const { ptys } = deps
  const payload = objectPayload(req.payload)
  if (req.name === "pty.openChecked" && requireString(payload, "admissionToken") !== admissionToken(ptys)) {
    return { kind: "changed" } satisfies PtyCheckedOpenResult
  }
  const key = requireString(payload, "key")
  const session = ptys.list().find((s) => s.key === key)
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

function admissionToken(ptys: PtyHost): string {
  return JSON.stringify(ptys.list().map((s) => [s.key, s.generation, s.pid, s.alive]))
}

function archivedTask(key: string): boolean {
  const taskId = key.split("::")[0]
  try {
    const index = JSON.parse(readFileSync(defaultTasksIndexPath(), "utf8")) as {
      tasks?: { id?: string; archived?: boolean }[]
    }
    return index.tasks?.some((task) => task.id === taskId && task.archived === true) === true
  } catch {
    return false
  }
}

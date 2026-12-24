import { closeSync } from "node:fs"
import { createRequire } from "node:module"
import { HANDOFF_UNSUPPORTED } from "../../contracts/protocol.ts"
import type { PtyChild, PtyExit } from "../pty-driver.ts"
import { settledWithin } from "../pty-termination.ts"
import {
  type HandoffCandidate,
  type HeldSessions,
  handoffError,
  pidAlive,
  terminalWriter,
  toHandoffSession,
} from "./handoff.ts"

const WRITE_LIMIT_MS = 5000

let dup: ((fd: number) => number) | undefined

function duplicate(fd: number): number {
  if (!dup) {
    const { dlopen } = createRequire(import.meta.url)("bun:ffi") as typeof import("bun:ffi")
    const libc = process.platform === "darwin" ? "libSystem.B.dylib" : "libc.so.6"
    dup = dlopen(libc, { dup: { args: ["i32"], returns: "i32" } }).symbols.dup
  }
  const copy = dup(fd)
  if (copy < 0) throw new Error(`cannot keep a copy of terminal fd ${fd}`)
  return copy
}

function keepCopies(candidates: readonly HandoffCandidate[], copy: (fd: number) => number): number[] {
  const copies: number[] = []
  try {
    for (const { fd } of candidates) copies.push(copy(fd))
    return copies
  } catch (err) {
    for (const taken of copies) closeSync(taken)
    throw handoffError(HANDOFF_UNSUPPORTED, err instanceof Error ? err.message : String(err))
  }
}

function waitingChild(pid: number, typed: string[]): PtyChild {
  return {
    pid,
    get exited() {
      return new Promise<PtyExit>((resolve) => {
        const poll = setInterval(() => {
          if (pidAlive(pid)) return
          clearInterval(poll)
          resolve({ code: null, signal: null })
        }, 20)
        poll.unref?.()
      })
    },
    write: (data) => void typed.push(data),
    resize: () => {},
    close: () => {},
    kill: (signal) => void process.kill(pid, signal),
  }
}

interface HoldDeps {
  resume(session: HandoffCandidate["session"], terminal: { fd: number; pid: number; slavePath: string }): void
  forget(session: HandoffCandidate["session"]): void
  isOpen(session: HandoffCandidate["session"]): boolean
  readonly copy?: (fd: number) => number
}

export function holdSessions(candidates: readonly HandoffCandidate[], deps: HoldDeps): HeldSessions {
  const copies = keepCopies(candidates, deps.copy ?? duplicate)
  const held = candidates.map((candidate, i) => {
    const { session, source, slavePath } = candidate
    const record = toHandoffSession(candidate)
    const typed: string[] = []
    source.release()
    session.handedOff = true
    session.proc = waitingChild(record.pid, typed)
    return { session, record, slavePath, typed, copy: copies[i] as number }
  })
  return {
    sessions: held.map((entry) => entry.record),
    async handedOver(takesRest) {
      const closed = held.filter(({ session }) => !deps.isOpen(session)).map(({ record }) => record.key)
      for (const { session } of held) {
        session.closedByRequest = true
        deps.forget(session)
      }
      await Promise.all(
        held.map(async ({ typed, copy }) => {
          if (!takesRest && typed.length > 0) {
            const input = terminalWriter(copy)
            try {
              for (const data of typed) input.write(data)
              await settledWithin(input.settled(), WRITE_LIMIT_MS)
            } catch {}
          }
          closeSync(copy)
        }),
      )
      return { typed: Object.fromEntries(held.map(({ record, typed }) => [record.key, typed])), closed }
    },
    takeBack() {
      for (const { session, record, slavePath, typed, copy } of held) {
        session.handedOff = false
        if (!deps.isOpen(session)) {
          closeSync(copy)
          continue
        }
        deps.resume(session, { fd: copy, pid: record.pid, slavePath })
        session.proc?.resize(session.cols, session.rows)
        for (const data of typed) session.proc?.write(data)
      }
    },
  }
}

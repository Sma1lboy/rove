import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type GuestDeps, GuestLinks } from "../src/auth/guest.ts"
import type { BridgeError } from "../src/transport/protocol.ts"
import { fakeApi } from "./task-ops-harness.ts"

const dirs: string[] = []
const made: GuestLinks[] = []

export function cleanUp(): void {
  for (const guests of made.splice(0)) guests.close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
}

export function setup(titles: Record<string, string | undefined> = { t1: "Fix login" }, over: Partial<GuestDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "rove-guest-"))
  dirs.push(dir)
  const ports = new Map<string, number>()
  const { api, calls } = fakeApi({
    "gate.list": { gates: [] },
    "gate.raise": { gate: { id: "g-1" } },
    "read-output": { source: "terminal", terminal: { tail: ["hello"] } },
  })
  const state: { away: BridgeError | null } = { away: null }
  const path = join(dir, "guests.json")
  const make = () => {
    const guests = new GuestLinks({
      path,
      server: () => "https://relay.example",
      web: { root: dir },
      api,
      transcripts: { subscribe: () => () => {}, poke: () => {} },
      roveVersion: "0.0.0",
      titleOf: async (id) => {
        if (state.away) throw state.away
        return titles[id] ?? null
      },
      tunnel: (code, port) => {
        ports.set(code, port)
        return { stop: () => ports.delete(code) }
      },
      ...over,
    })
    made.push(guests)
    return guests
  }
  return { dir, path, make, api, calls, ports, titles, state }
}

export function connect(port: number, token: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`)
  let next = 0
  const events: string[] = []
  const waiting = new Map<number, (frame: { ok?: boolean; result?: unknown; error?: { code: string } }) => void>()
  ws.onmessage = (ev) => {
    const frame = JSON.parse(String(ev.data))
    if (frame.event) events.push(frame.event)
    waiting.get(frame.id)?.(frame)
  }
  const opened = new Promise<boolean>((resolve) => {
    ws.onopen = () => resolve(true)
    ws.onerror = () => resolve(false)
  })
  const closed = new Promise<number>((resolve) => {
    ws.onclose = (ev) => resolve(ev.code)
  })
  const request = (op: string, args: Record<string, unknown> = {}) =>
    new Promise<{ ok?: boolean; result?: unknown; error?: { code: string } }>((resolve) => {
      const id = ++next
      waiting.set(id, resolve)
      ws.send(JSON.stringify({ id, op, args }))
    })
  return { opened, closed, request, ws, events }
}

export const parts = (link: string) => new URLSearchParams(new URL(link).hash.slice(1))

import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  MemorySpace,
  type SpaceActor,
  SpaceError,
  type SpaceInfo,
  type SpaceLinkRole,
} from "@sma1lboy/rove-mod-sdk/contract"
import { type LiveLinks, SpaceLinks, type SpaceLinksDeps } from "../src/auth/spaces/space-links.ts"
import { connect, parts } from "./guest-harness.ts"

export const SPACE = "local.board/board"
const dirs: string[] = []
const made: SpaceLinks[] = []

export function cleanUpSpaces(): void {
  for (const links of made.splice(0)) links.close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
}

type Asked = Record<string, unknown> & { space?: string; actor: SpaceActor }

export function spaceSetup(over: Partial<SpaceLinksDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "rove-space-links-"))
  dirs.push(dir)
  const clock = { now: 1_700_000_000_000 }
  const store = new MemorySpace(() => clock.now)
  const info: SpaceInfo = { space: SPACE, title: "Board", version: 5, good: 4, shared: false, error: "/Users/me/web" }
  const calls: [string, Asked][] = []
  const told: LiveLinks[] = []
  const ports = new Map<string, number>()
  const run = { id: "r1", job: "cut", by: { kind: "owner", id: "mac", name: "Mac" }, state: "failed", at: 1 }
  const answers: Record<string, (asked: Asked) => unknown> = {
    "space.list": () => ({ spaces: [info] }),
    "space.open": ({ since }) => ({
      info,
      data: store.open(since as number | undefined),
      sessions: [{ id: "t1", title: "Ship", status: "active", working: false }],
      runs: [{ ...run, error: "no such folder /Users/me/app" }],
      jobs: [],
    }),
    "space.write": ({ writes, actor }) => {
      const written = store.write(writes, actor)
      links().hear({ channel: "space.data", said: { space: SPACE, ...written } })
      return written
    },
    "space.file": () => ({ size: 0, base64: "" }),
    "space.report": () => ({}),
    "space.run": () => ({ state: "waiting", run: { ...run, state: "waiting" } }),
  }
  const request = (async (name: string, payload: Asked) => {
    calls.push([name, payload])
    const answer = answers[name]
    if (!answer) throw new Error(`unknown request ${name} at /Users/me/.rove`)
    return answer(payload)
  }) as SpaceLinksDeps["daemon"]["request"]
  const path = join(dir, "space-links.json")
  const make = () => {
    const links = new SpaceLinks({
      path,
      server: () => "https://relay.example",
      web: { root: dir },
      roveVersion: "0.0.0",
      daemon: { request },
      tell: async () => void told.push(made.at(-1)?.live() ?? []),
      now: () => clock.now,
      log: () => {},
      tunnel: (code, port) => {
        ports.set(code, port)
        return { stop: () => ports.delete(code) }
      },
      ...over,
    })
    made.push(links)
    return links
  }
  const links = () => made.at(-1) as SpaceLinks
  const share = async (role: SpaceLinkRole) => parts((await links().share(SPACE, role)).url)
  const enter = async (link: URLSearchParams, name?: string, receipts = true) => {
    const guest = connect(ports.get(link.get("code") ?? "") ?? 0, link.get("token") ?? "")
    await guest.opened
    const pushed: { event: string; data: unknown }[] = []
    guest.ws.addEventListener("message", (ev) => {
      const frame = JSON.parse(String(ev.data))
      if (frame.event) pushed.push(frame)
      else if (receipts && frame.ok && (frame.result.data || "base64" in frame.result))
        guest.ws.send(JSON.stringify({ id: 0, op: "space.got", args: { id: frame.id } }))
    })
    if (name !== undefined) await guest.request("space.join", { name })
    return { ...guest, pushed }
  }
  return { path, make, share, enter, calls, told, ports, clock, store, answers, info }
}

export const conflict = (rows: unknown[]) => new SpaceError("SPACE_CONFLICT", "changed by somebody else", { rows })

export async function until(done: () => boolean): Promise<void> {
  while (!done()) await Bun.sleep(5)
}

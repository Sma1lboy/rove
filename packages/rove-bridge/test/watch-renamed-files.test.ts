import { afterEach, describe, expect, spyOn, test } from "bun:test"
import * as fs from "node:fs"
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { headlessLivePath } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { HookSpool, hookSpoolDir, writeHookRecord } from "@sma1lboy/rove-daemon/daemon/activity/hook-spool.ts"
import { PANEL_HANDLERS } from "@sma1lboy/rove-daemon/daemon/handlers/session/handlers-panel.ts"
import { liveSub } from "../src/feeds/live-subs.ts"

const undo: (() => unknown)[] = []
afterEach(async () => {
  for (const step of undo.splice(0).reverse()) await step()
})

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-watch-"))
  undo.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function swap(path: string, text: string): void {
  writeFileSync(`${path}.tmp`, text)
  renameSync(`${path}.tmp`, path)
}

function heard<T>() {
  const got: T[] = []
  let wake = () => {}
  return {
    got,
    tell: (one: T) => {
      got.push(one)
      wake()
    },
    async count(n: number): Promise<void> {
      const { promise, reject } = Promise.withResolvers<never>()
      const late = setTimeout(() => reject(new Error(`heard ${got.length} of ${n}`)), 3000)
      while (got.length < n) {
        const next = new Promise<void>((resolve) => {
          wake = resolve
        })
        await Promise.race([next, promise])
      }
      clearTimeout(late)
    },
  }
}

function delayListener() {
  const watch = fs.watch
  let start: () => void
  const delayed = (dir: string, options: fs.WatchOptionsWithStringEncoding, changed: () => void) => {
    const watcher = watch(dir, options)
    start = () => watcher.on("change", changed)
    return watcher
  }
  const spy = spyOn(fs, "watch").mockImplementationOnce(delayed as typeof watch)
  undo.push(() => spy.mockRestore())
  return () => start()
}

function withoutRecheck(): void {
  const spy = spyOn(globalThis, "setInterval").mockImplementation((() => 0) as unknown as typeof setInterval)
  undo.push(() => spy.mockRestore())
}

describe("a file replaced by writing a temporary one and renaming it", () => {
  async function followReply(listen?: () => void) {
    const home = folder()
    const was = process.env.ROVE_HOME_DIR
    process.env.ROVE_HOME_DIR = home
    undo.push(() => {
      if (was === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
      else process.env.ROVE_HOME_DIR = was
    })
    withoutRecheck()
    const path = headlessLivePath("t1", "tab-1")
    const say = (text: string) => swap(path, JSON.stringify({ pid: process.pid, engine: "claude", text }))
    mkdirSync(dirname(path), { recursive: true })
    say("one")
    const { got, tell, count } = heard<string>()
    const ws = {
      data: { transcriptSubs: new Map<string, () => void>(), peer: { local: true } },
      send: (frame: string) => tell(JSON.parse(frame).data.live.text),
    } as unknown as Parameters<typeof liveSub>[0]
    const args = { taskId: "t1", tabId: "tab-1" }
    liveSub(ws, "live.subscribe", args)
    undo.push(() => liveSub(ws, "live.unsubscribe", args))
    say("two")
    await count(1)
    say("six")
    await count(2)
    if (listen) {
      listen()
      say("ten")
      await count(3)
      expect(got).toEqual(["two", "six", "ten"])
      return
    }
    expect(got).toEqual(["two", "six"])
  }

  test("reaches a page that follows a live reply without waiting for the recheck", () => followReply())

  test("reaches a page even when the live reply changes before the listener is ready", () =>
    followReply(delayListener()))

  test("is loaded again in the side panel, and so is one deleted, brought back, relinked or in a replaced folder", async () => {
    const dir = folder()
    const sub = join(dir, "out")
    const path = join(sub, "report.html")
    mkdirSync(sub)
    writeFileSync(join(dir, "other.html"), "another")
    writeFileSync(path, "1")
    const { got, tell, count } = heard<{ reload?: true; path?: string }>()
    const ctx = {
      daemon: { homeDir: folder() },
      orch: { getTask: () => ({ id: "t1", repo: "/repo", worktreePath: dir }) },
      bus: { publish: (_channel: string, payload: { reload?: true }) => payload.reload && tell(payload) },
    } as never
    const show = PANEL_HANDLERS.find((handler) => handler.name === "panel.show")
    await show?.handle({ taskId: "t1", view: "files", path: "out/report.html" }, ctx)
    undo.push(() => show?.handle({ taskId: "t1", view: "diff" }, ctx))
    const changes = [
      () => swap(path, "22"),
      () => rmSync(path),
      () => swap(path, "333"),
      () => {
        renameSync(sub, `${sub}.old`)
        mkdirSync(sub)
        writeFileSync(path, "4444")
      },
      () => {
        symlinkSync("../other.html", `${path}.tmp`)
        renameSync(`${path}.tmp`, path)
      },
    ]
    for (const [n, change] of changes.entries()) {
      change()
      await count(n + 1)
    }
    expect(got.map((one) => one.path)).toEqual(changes.map(() => "out/report.html"))
  })

  test("is delivered as an engine event without waiting for the poll", async () => {
    const home = folder()
    withoutRecheck()
    const { got, tell, count } = heard<string | undefined>()
    const spool = new HookSpool(home)
    await spool.start(async (record) => tell(record.args[0]), "/d.sock")
    undo.push(() => spool.stop())
    for (const [n, name] of ["first", "second"].entries()) {
      await writeHookRecord({ args: [name], cwd: "/w", env: {}, stdin: "" }, Date.now(), hookSpoolDir(home))
      await count(n + 1)
    }
    expect(got).toEqual(["first", "second"])
  })
})

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { modStateDir } from "@sma1lboy/rove-daemon/mods/mod-paths.ts"
import { saveModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { addDevice, deviceOf, listDevices, revokeDevice } from "../src/auth/auth.ts"
import type { WidgetRow } from "../src/transport/protocol.ts"
import { WidgetGrants } from "../src/widgets/grants.ts"
import { WidgetHub } from "../src/widgets/hub.ts"
import { AUTH, connect, start, stopServers } from "./server-harness.ts"

const WIDGET = "examples.todo.today"
const EXAMPLE = join(dirname(fileURLToPath(import.meta.resolve("@sma1lboy/rove-mod-sdk/contract"))), "../examples/todo")

let home = ""
let modRoot = ""
let todo = ""
let devices = ""
let runs = ""

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-widgets-"))
  modRoot = join(home, "todo")
  devices = join(home, "devices.json")
  runs = join(home, "runs")
  cpSync(EXAMPLE, modRoot, { recursive: true })
  const script = join(modRoot, "read-todo.mjs")
  writeFileSync(
    script,
    `import { appendFileSync } from "node:fs"\nappendFileSync(${JSON.stringify(runs)}, "x")\n${readFileSync(script, "utf8")}`,
  )
  enable(true)
  mkdirSync(modStateDir("examples.todo", home), { recursive: true })
  todo = join(modStateDir("examples.todo", home), "todo.md")
  writeFileSync(todo, "- [x] Post the letter\n- [ ] Water the mint\n- [ ] Return the book\n")
})

afterEach(() => {
  stopServers()
  rmSync(home, { recursive: true, force: true })
})

function enable(enabled: boolean): void {
  mkdirSync(join(home, ".rove"), { recursive: true })
  saveModRegistry(
    {
      mods: [
        { id: "examples.todo", source: { kind: "link" }, root: modRoot, enabled, version: "0.1.0", installedAt: 1 },
      ],
    },
    home,
  )
}

const runCount = () => (existsSync(runs) ? readFileSync(runs, "utf8").length : 0)

function serve() {
  const hub = new WidgetHub(new WidgetGrants(join(home, "widgets.json"), () => listDevices(devices)), {
    homeDir: home,
    socketPath: join(home, "none.sock"),
    binPath: "rove",
  })
  return start({ widgets: hub, deviceOf: (presented) => deviceOf(devices, presented) })
}

async function phone(url: string, token: string) {
  const c = await connect(url, { Authorization: `Bearer ${token}` })
  const pushed = () =>
    c.pushes.filter((p) => p.event === "widgets").map((p) => (p.data as { widgets: WidgetRow[] }).widgets)
  let rows: readonly WidgetRow[] = []
  const subscribe = async (preview: boolean) => {
    const reply = await c.call("widgets.subscribe", { app: true, preview })
    rows = (reply.result as { widgets: WidgetRow[] }).widgets
    return rows
  }
  const until = async (want: (row: WidgetRow | undefined) => boolean): Promise<WidgetRow | undefined> => {
    const deadline = Date.now() + 8_000
    for (;;) {
      const row = (pushed().at(-1) ?? rows)[0]
      if (want(row)) return row
      if (Date.now() > deadline) throw new Error(`never came; last ${JSON.stringify(row)}`)
      await Bun.sleep(20)
    }
  }
  const allow = (scope: string, ask: string[], lock = false) =>
    c.call("widgets.allow", { widget: WIDGET, scope, ask, lock })
  return { ...c, subscribe, until, allow, pushed }
}

describe("widgets", () => {
  test("two phones see the same run, each with only the fields it was allowed", async () => {
    const h = serve()
    const a = await phone(h.url, addDevice(devices, "phone-a"))
    const b = await phone(h.url, addDevice(devices, "phone-b"))
    const scope = (await a.subscribe(true))[0]?.scope ?? ""
    await b.subscribe(true)
    expect((await a.until((r) => r?.home !== undefined))?.state).toBe("off")
    expect((await a.allow(scope, ["items"], true)).ok).toBe(true)
    expect((await b.allow(scope, [])).ok).toBe(true)

    const mine = await a.until((r) => r?.state === "on")
    expect(mine?.home?.values.items).toEqual(["Water the mint", "Return the book"])
    expect(mine?.lockOn).toBe(true)
    expect(Object.keys(mine?.lock?.values ?? {})).toEqual(["remaining"])
    const theirs = await b.until((r) => r?.state === "on")
    expect(theirs?.home?.values.remaining).toBe(2)
    expect(JSON.stringify(b.pushed())).not.toContain("Water the mint")
    expect(runCount()).toBe(1)
  })

  test("a burst of saves is one run, and a failed read keeps the last good result with its time", async () => {
    const h = serve()
    const a = await phone(h.url, addDevice(devices, "phone-a"))
    const scope = (await a.subscribe(true))[0]?.scope ?? ""
    const first = await a.until((r) => r?.home?.values.remaining === 2)
    await a.allow(scope, [])
    for (let i = 0; i < 5; i++) {
      writeFileSync(todo, `- [x] a\n${"- [ ] more\n".repeat(i)}- [x] b\n`)
      await Bun.sleep(30)
    }
    const next = await a.until((r) => r?.home?.values.remaining === 4)
    expect(runCount()).toBe(2)
    expect(next?.at ?? 0).toBeGreaterThan(first?.at ?? 0)

    rmSync(todo)
    const failed = await a.until((r) => r?.error !== undefined)
    expect(failed?.home?.values.remaining).toBe(4)
    expect(failed?.at).toBe(next?.at)
  }, 20_000)

  test("nothing runs without a phone that keeps a widget, and an unknown sender cannot keep one", async () => {
    const h = serve()
    const a = await phone(h.url, addDevice(devices, "phone-a"))
    expect(await a.subscribe(false)).toEqual([])
    expect(runCount()).toBe(0)
    const scope = (await a.subscribe(true))[0]?.scope ?? ""
    const shared = await connect(h.url, AUTH)
    const refused = await shared.call("widgets.allow", { widget: WIDGET, scope, ask: [], lock: false })
    expect(refused.error?.code).toBe("NOT_PAIRED")
  })

  test("a mod that changes what it runs waits for a new yes; a stopped or disabled one is gone", async () => {
    const h = serve()
    const a = await phone(h.url, addDevice(devices, "phone-a"))
    const scope = (await a.subscribe(true))[0]?.scope ?? ""
    await a.allow(scope, ["items"])
    const on = await a.until((r) => r?.state === "on" && r.home !== undefined)

    const manifest = join(modRoot, "rove-mod.toml")
    writeFileSync(manifest, readFileSync(manifest, "utf8").replace('"read-todo.mjs"]', '"read-todo.mjs", "--all"]'))
    const paused = await a.until((r) => r?.state === "paused")
    expect(paused?.id).toBe(on?.id as string)
    expect(paused?.allowed).toEqual([])
    expect((await a.allow(scope, ["items"])).error?.code).toBe("WIDGET_CHANGED")
    await a.allow(paused?.scope ?? "", ["items"])
    await a.until((r) => r?.state === "on")

    await a.subscribe(false)
    enable(false)
    await a.until((r) => r === undefined)
    enable(true)
    expect((await a.until((r) => r !== undefined))?.id).toBe(on?.id as string)
    await a.call("widgets.stop", { widget: WIDGET })
    await a.until((r) => r === undefined)
  }, 20_000)

  test("forgetting a phone forgets what it was allowed, even when the name is used again", async () => {
    const h = serve()
    const a = await phone(h.url, addDevice(devices, "phone-a", new Date(1)))
    await a.allow((await a.subscribe(true))[0]?.scope ?? "", ["items"])
    revokeDevice(devices, "phone-a")
    const again = await phone(h.url, addDevice(devices, "phone-a", new Date(2)))
    expect(await again.subscribe(false)).toEqual([])
  })
})

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { daemonCaller } from "@sma1lboy/rove-api/cli/api/verbs/types.ts"
import type { SpaceChannels } from "@sma1lboy/rove-daemon/daemon/spaces/contract.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { type DaemonHarness, bootDaemonHarness, fakeOrchestrator } from "./harness.ts"

const WEB = "http://127.0.0.1:7890"
let home: string
let hub: DaemonHarness

type Reply = Record<string, unknown> & { dir: string; page: string; space: string }
const run = (verb: string, ...argv: string[]) => invokeVerb(verb, argv, { client: hub.client() }) as Promise<Reply>
const refused = (asked: Promise<unknown>) =>
  asked.then(
    () => "allowed",
    (err: { code: string }) => err.code,
  )

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "rove-space-verbs-"))
  mkdirSync(join(home, ".rove"))
  vi.stubEnv("ROVE_HOME_DIR", home)
  vi.stubEnv("ROVE_TASK_ID", "")
  vi.stubEnv("ROVE_MOD_ID", "")
  hub = await bootDaemonHarness({
    home,
    server: { mods: { binPath: "rove" } },
    orchestrator: fakeOrchestrator({ listTasks: () => [] }),
  })
})
afterEach(async () => {
  await hub.close()
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

describe("rove api space-*", () => {
  it("makes a space that is served at once, and never writes over one that is there", async () => {
    const made = await run("space-create", "--title", "Release <board>", "--icon", "rocket")
    expect(made).toMatchObject({ space: "local.release-board/board", listed: true })
    expect(made.dir.startsWith(home)).toBe(true)
    expect(readFileSync(made.page, "utf8")).toContain("<title>Release &lt;board&gt;</title>")
    expect(readFileSync(join(made.dir, "rove-mod.toml"), "utf8")).toContain('min_rove_version = "0.9.347"')
    expect(await run("space-list")).toMatchObject({
      spaces: [{ space: made.space, title: "Release <board>", icon: { name: "rocket" }, version: 1, shared: false }],
    })
    writeFileSync(made.page, "mine")
    expect(await refused(run("space-create", "--title", "Release board"))).toBe("SPACE_EXISTS")
    expect(readFileSync(made.page, "utf8")).toBe("mine")
    expect(await run("space-create", "--title", "发版看板")).toMatchObject({ space: "local.space/board" })
    expect(await run("space-create", "--title", "周报")).toMatchObject({ space: "local.space-2/board" })
    expect(await refused(run("space-create", "--title", "x", "--id", "../out"))).toBe("BAD_FLAG")
    expect(await refused(run("space-create", "--title", "x", "--icon", "../a.svg"))).toBe("BAD_FLAG")
    expect(existsSync(join(made.dir, "..", "x"))).toBe(false)
  }, 30_000)

  it("writes as whoever runs it, guards with a rev, and takes a key out", async () => {
    const { space } = await run("space-create", "--title", "Board")
    const set = (...argv: string[]) => run("space-set", "--space", space, "--key", ...argv)
    await set("card/1", "--value", '{"text":"a"}')
    vi.stubEnv("ROVE_MOD_ID", "local.board")
    await set("ext/npm", "--value", '"1.0"')
    const row = (key: string) => run("space-get", "--space", space, "--key", key)
    expect(await row("card/1")).toMatchObject({ row: { value: { text: "a" }, rev: 1, by: { kind: "owner" } } })
    expect(await row("ext/npm")).toMatchObject({ row: { by: { kind: "mod", id: "local.board" } } })
    expect(await refused(set("card/1", "--value", "2", "--if-rev", "0"))).toBe("SPACE_CONFLICT")
    expect(await refused(set("card/1", "--value", "plain"))).toBe("BAD_FLAG")
    expect(await refused(set("card/1"))).toBe("BAD_FLAG")
    await set("card/1", "--remove")
    expect(await row("card/1")).toMatchObject({ rev: 3, row: null })
  }, 30_000)

  it("goes through the open web page to share, and says when there is none", async () => {
    const { space } = await run("space-create", "--title", "Board")
    const share = () => run("space-share", "--space", space, "--role", "operate")
    expect(await refused(share())).toBe("SPACE_NO_WEB")
    expect(await run("space-check", "--space", space)).toMatchObject({ clients: 0, hint: expect.any(String) })
    const bridge = hub.client()
    const links = [{ id: "l1", space, role: "operate" }]
    const link = { id: "l1", space, role: "operate", createdAt: 1, openedAt: null }
    const announce = (now: unknown[]) =>
      bridge.request("space.links", { bridge: "b1", web: WEB, sharing: true, links: now })
    bridge.onChannel("space.ask", ({ id }: SpaceChannels["space.ask"]) => {
      const out = { link, url: "https://example.test/s/1" }
      void announce(links).then(() => bridge.request("space.answer", { bridge: "b1", id, out }))
    })
    await bridge.subscribe({ channels: ["spaces"], role: "pane" })
    await announce([])
    expect((await run("space-list")).spaces).toMatchObject([{ url: `${WEB}/?space=local.board%2Fboard` }])
    expect(await run("space-get", "--space", space)).not.toHaveProperty("warning")
    expect(await share()).toEqual({ link, url: "https://example.test/s/1" })
    expect(await run("space-get", "--space", space)).toHaveProperty("warning")
    expect(await run("space-get", "--space", space, "--key", "none")).toHaveProperty("warning")
  }, 30_000)

  it("puts an earlier page back, and refuses a call from another machine before it writes", async () => {
    const { space, page } = await run("space-create", "--title", "Board")
    const first = readFileSync(page, "utf8")
    writeFileSync(page, "two")
    await expect
      .poll(async () => (await run("space-versions", "--space", space)).versions, { timeout: 8000 })
      .toMatchObject([{ version: 2 }, { version: 1 }])
    expect(await run("space-restore", "--space", space, "--version", "1")).toMatchObject({ version: 3 })
    expect(readFileSync(page, "utf8")).toBe(first)
    const far = { client: hub.client(), caller: daemonCaller(true, "laptop") }
    expect(await refused(invokeVerb("space-create", ["--title", "Far"], far))).toBe("SPACE_FORBIDDEN")
    expect(await refused(invokeVerb("space-get", ["--space", space], far))).toBe("SPACE_FORBIDDEN")
    expect((await run("space-list")).spaces).toHaveLength(1)
  }, 30_000)
})

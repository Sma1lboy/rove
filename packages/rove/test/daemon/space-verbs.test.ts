import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { daemonCaller } from "@sma1lboy/rove-api/cli/api/verbs/types.ts"
import { kvStatePath } from "@sma1lboy/rove-core/env.ts"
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
    expect((await run("space-list")).spaces).toMatchObject([{ page: made.page, manifest: made.manifest }])
    writeFileSync(made.page, "mine")
    expect(await refused(run("space-create", "--title", "Release board"))).toBe("SPACE_EXISTS")
    expect(readFileSync(made.page, "utf8")).toBe("mine")
    expect(await run("space-create", "--title", "发版看板")).toMatchObject({ space: "local.space/board" })
    expect(await run("space-create", "--title", "周报")).toMatchObject({ space: "local.space-2/board" })
    expect(await refused(run("space-create", "--title", "x", "--id", "../out"))).toBe("BAD_FLAG")
    expect(await refused(run("space-create", "--title", "x", "--icon", "../a.svg"))).toBe("BAD_FLAG")
    expect(existsSync(join(made.dir, "..", "x"))).toBe(false)
  }, 30_000)

  it("writes the sample pages in the language Rove is set to", async () => {
    mkdirSync(dirname(kvStatePath()), { recursive: true })
    writeFileSync(kvStatePath(), JSON.stringify({ locale: "zh" }))
    const list = readFileSync((await run("space-create", "--title", "One")).page, "utf8")
    const made = await run("space-create", "--title", "Two", "--sample", "release-board")
    const board = readFileSync(made.page, "utf8")
    for (const page of [list, board]) {
      expect(page).toContain('<html lang="zh-CN">')
      expect(page).toContain("<button>添加</button>")
      expect(page).not.toMatch(/"(Remove|Open|Column|To do|Released)"|New (item|card)|>Add</)
    }
    expect(board).toContain("待办")
  }, 30_000)

  it("makes a release board whose own process brings npm's version and CI in", async () => {
    const bin = join(home, "bin")
    mkdirSync(bin)
    const script = (name: string, body: string) =>
      writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 })
    script("gh", `echo '[{"status":"completed","conclusion":"success","url":"https://example.test/1"}]'`)
    script("rove", `printf '%s\\n' "$@" >> "${home}/said"`)
    const npm = `globalThis.fetch = async (url) => Response.json({ version: "1.3.0 of " + url })`
    vi.stubEnv("PATH", `${bin}:${process.env.PATH}`)
    vi.stubEnv("NODE_OPTIONS", `--import=data:text/javascript,${encodeURIComponent(npm)}`)
    const board = ["--title", "Releases", "--sample", "release-board"]
    const made = await run("space-create", ...board, "--npm", "@me/app", "--github", "me/app")
    expect(made).toMatchObject({ space: "local.releases/board", listed: true })
    const said = () => (existsSync(join(home, "said")) ? readFileSync(join(home, "said"), "utf8") : "")
    await expect.poll(said, { timeout: 8000 }).toContain('ext/ci\n--value\n{"status":"completed"')
    const version = JSON.stringify({ version: "1.3.0 of https://registry.npmjs.org/@me/app/latest" })
    expect(said()).toContain(`space-set\n--space\nlocal.releases/board\n--key\next/npm\n--value\n${version}\n`)
    expect(await refused(run("space-create", "--title", "x", "--npm", "left-pad"))).toBe("BAD_FLAG")
    const other = ["--title", "x", "--sample", "release-board"]
    expect(await refused(run("space-create", ...other, "--github", "--web"))).toBe("BAD_FLAG")
    expect(await refused(run("space-create", ...other, "--npm", "../x"))).toBe("BAD_FLAG")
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
    let relay: unknown
    const announce = (now: unknown[]) =>
      bridge.request("space.links", { bridge: "b1", web: WEB, relay, sharing: true, links: now })
    bridge.onChannel("space.ask", ({ id }: SpaceChannels["space.ask"]) => {
      const out = { link, url: "https://example.test/s/1" }
      void announce(links).then(() => bridge.request("space.answer", { bridge: "b1", id, out }))
    })
    await bridge.subscribe({ channels: ["spaces"], role: "pane" })
    await announce([])
    const url = `${WEB}/?space=local.board%2Fboard`
    const first = async () => ((await run("space-list")).spaces as { relayUrl?: string }[])[0]
    const near = await first()
    expect(near).toMatchObject({ url })
    expect(near).not.toHaveProperty("relayUrl")
    const relayUrl = async (said: unknown) => {
      relay = said
      await announce([])
      return (await first())?.relayUrl
    }
    const id = "0123456789ab"
    const origin = "https://relay.example"
    const paired = `${origin}/?space=local.board%2Fboard&on=${id}`
    expect(await relayUrl({ origin, id })).toBe(paired)
    expect(await relayUrl({ origin: `${origin}/path?a=1#code=secret`, id })).toBe(paired)
    for (const bad of ["https://me:secret@relay.example", "ftp://relay.example", "relay", undefined])
      expect(await relayUrl({ origin: bad, id })).toBeUndefined()
    for (const bad of ["0123456789AB", `${id}c`, "secret", undefined])
      expect(await relayUrl({ origin, id: bad })).toBeUndefined()
    for (const bad of [origin, null, undefined]) expect(await relayUrl(bad)).toBeUndefined()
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

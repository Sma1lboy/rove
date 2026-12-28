import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { isConfirmed } from "@sma1lboy/rove-daemon/daemon/handlers/service/handlers-spaces.ts"
import { SpaceBridges } from "@sma1lboy/rove-daemon/daemon/spaces/bridges.ts"
import type { SpaceChannels, SpaceRequestName, SpaceRequests } from "@sma1lboy/rove-daemon/daemon/spaces/contract.ts"
import type { Spaces } from "@sma1lboy/rove-daemon/daemon/spaces/spaces.ts"
import { saveModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { type DaemonHarness, bootDaemonHarness, fakeOrchestrator, waitFor } from "./harness.ts"

const space = "local.board/board"
const owner = { role: "owner", by: { kind: "owner", id: "mac", name: "Mac" } } as const
const guest = { role: "operate", by: { kind: "guest", id: "g1", name: "Ann" } } as const
const viewer = { role: "view", by: { kind: "guest", id: "g2", name: "Bo" } } as const
const WEB = "http://127.0.0.1:7890"

let home: string
let root: string
let hub: DaemonHarness
const page = (text: string) => writeFileSync(join(root, "web", "index.html"), text)
const boot = () =>
  bootDaemonHarness({
    home,
    server: { mods: { binPath: "rove" } },
    orchestrator: fakeOrchestrator({
      listTasks: () => [
        {
          id: "t1",
          title: "Ship it",
          repo: "/app",
          branch: "secret-branch",
          worktreePath: "/app/wt",
          status: "active",
        },
        { id: "t2", title: "Other", repo: "/other", branch: "b", worktreePath: "/other/wt", status: "active" },
      ],
    }),
  })

const ask = <Name extends SpaceRequestName>(
  name: Name,
  input: SpaceRequests[Name]["in"],
  client = hub.client(),
): Promise<SpaceRequests[Name]["out"]> => client.request(name, input)
const refused = (asked: Promise<unknown>): Promise<unknown> =>
  asked.then(
    () => "allowed",
    (err: { data?: { code?: string }; message: string }) => err.data?.code ?? err.message,
  )
const versionIs = (n: number) =>
  expect.poll(async () => (await ask("space.list", {})).spaces[0]?.version, { timeout: 8000 }).toBe(n)

async function bridge(links: SpaceRequests["space.links"]["in"]["links"] = []) {
  const client = hub.client()
  const asks: SpaceChannels["space.ask"][] = []
  const checks: SpaceChannels["space.check"][] = []
  client.onChannel("space.ask", (payload) => asks.push(payload))
  client.onChannel("space.check", (payload) => checks.push(payload))
  await client.subscribe({ channels: ["space.check"], role: "pane" })
  const announce = (now = links) => ask("space.links", { bridge: "b1", web: WEB, sharing: true, links: now }, client)
  await announce()
  return { client, asks, checks, announce }
}

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "rove-spaces-"))
  root = join(home, "mod")
  mkdirSync(join(root, "web"), { recursive: true })
  mkdirSync(join(home, ".rove"))
  page("one")
  writeFileSync(
    join(root, "rove-mod.toml"),
    `id = "local.board"\nname = "Board"\nversion = "0.1.0"\nmin_rove_version = "0.1.0"\n[[spaces]]\nid = "board"\ntitle = "Board"\nsessions = "repo:/app"\n`,
  )
  const mod = { id: "local.board", source: { kind: "link" }, root, enabled: true, version: "0.1.0", installedAt: 1 }
  saveModRegistry({ mods: [mod] } as Parameters<typeof saveModRegistry>[0], home)
  hub = await boot()
  await versionIs(1)
})
afterEach(async () => {
  await hub.close()
  rmSync(home, { recursive: true, force: true })
})

describe("a space in a running daemon", () => {
  it("says where it may be shown only when its manifest does", async () => {
    const said = async () => (await ask("space.list", {})).spaces[0]
    expect(await said()).not.toHaveProperty("placement")
    await hub.close()
    appendFileSync(join(root, "rove-mod.toml"), 'placement = ["chat"]\n')
    hub = await boot()
    await expect.poll(said, { timeout: 8000 }).toMatchObject({ space, placement: ["chat"] })
  })

  it("serves a saved page as a new version, to guests only once the owner's client opened it", async () => {
    page("two")
    await versionIs(2)
    const file = (version: number, actor: typeof owner | typeof viewer) =>
      ask("space.file", { space, actor, version, path: "index.html" })
    expect(Buffer.from((await file(1, owner)).base64, "base64").toString()).toBe("one")
    expect(await refused(file(2, viewer))).toBe("SPACE_NO_VERSION")
    await ask("space.report", { space, actor: viewer, version: 2, ok: true, errors: [] })
    expect(await refused(file(2, viewer))).toBe("SPACE_NO_VERSION")
    await ask("space.report", { space, actor: owner, version: 2, ok: true, errors: [] })
    page("three")
    await versionIs(3)
    expect((await ask("space.open", { space, actor: viewer })).info.version).toBe(2)
    expect(await refused(ask("space.file", { space, actor: owner, version: 2, path: "../../data.db" }))).toBe(
      "SPACE_NOT_FOUND",
    )
  })

  it("tells everybody about a write, keeps it over a restart, and shows no path of a session", async () => {
    const seen: SpaceChannels["space.data"][] = []
    const client = hub.client()
    client.onChannel("space.data", (payload) => seen.push(payload))
    await client.subscribe({ channels: ["space.data"], role: "pane" })
    await ask("space.write", { space, actor: owner, writes: [{ key: "card/1", value: "a" }] })
    expect(await waitFor(() => seen.length === 1)).toBe(true)
    expect(seen[0]).toMatchObject({ space, rev: 1, changes: [{ key: "card/1", value: "a", by: owner.by }] })
    await hub.close()
    hub = await boot()
    await expect.poll(async () => (await ask("space.list", {})).spaces.length).toBe(1)
    const opened = await ask("space.open", { space, actor: viewer })
    expect(opened.data).toMatchObject({ rev: 1, snapshot: { rows: [{ key: "card/1", value: "a" }] } })
    expect(opened.sessions).toEqual([{ id: "t1", title: "Ship it", status: "idle", working: false }])
  })

  it("puts back an old page and its data as one more version", async () => {
    await ask("space.write", { space, actor: owner, writes: [{ key: "n", value: 1 }] })
    page("two")
    await versionIs(2)
    await ask("space.write", { space, actor: owner, writes: [{ key: "n", value: 2 }] })
    page("unsaved")
    const back = await ask("space.restore", { space, actor: owner, version: 2, data: true })
    expect(back).toEqual({ version: 4, rev: 3 })
    expect(readFileSync(join(root, "web", "index.html"), "utf8")).toBe("two")
    const { data } = await ask("space.open", { space, actor: owner })
    expect(data).toMatchObject({ snapshot: { rows: [{ key: "n", value: 1 }] } })
    const { versions } = await ask("space.versions", { space, actor: owner })
    expect(versions.map((v) => v.version)).toEqual([4, 3, 2, 1])
  })

  it("refuses what a link does not allow, and everything from another machine", async () => {
    const writes = [{ key: "a", value: 1 }]
    expect(await refused(ask("space.write", { space, actor: viewer, writes }))).toBe("SPACE_FORBIDDEN")
    expect(await refused(ask("space.versions", { space, actor: guest }))).toBe("SPACE_FORBIDDEN")
    const posing = { role: "owner", by: guest.by } as const
    expect(await refused(ask("space.write", { space, actor: posing, writes }))).toBe("SPACE_FORBIDDEN")
    const far = new RoveDaemonClient(hub.socketPath, "laptop")
    try {
      expect(await refused(ask("space.list", {}, far))).toBe("SPACE_FORBIDDEN")
      expect(await refused(ask("space.write", { space, actor: owner, writes }, far))).toBe("SPACE_FORBIDDEN")
      expect(await refused(ask("space.links", { bridge: "far", web: WEB, sharing: true, links: [] }, far))).toBe(
        "SPACE_FORBIDDEN",
      )
    } finally {
      far.close()
    }
  })

  it("sends another machine no space event, whatever it subscribes to", async () => {
    const heard = async (client: RoveDaemonClient, channels?: readonly ("spaces" | "space.data")[]) => {
      const names: string[] = []
      client.on("*", ({ name }) => names.push(name))
      await client.subscribe({ role: "pane", ...(channels ? { channels } : {}) })
      return names
    }
    const far = [1, 2].map(() => new RoveDaemonClient(hub.socketPath, "laptop"))
    try {
      const near = await heard(hub.client())
      const all = await heard(far[0]!)
      const picked = await heard(far[1]!, ["spaces", "space.data"])
      await ask("space.write", { space, actor: owner, writes: [{ key: "a", value: "private" }] })
      page("two")
      await versionIs(2)
      expect(await waitFor(() => near.includes("space.data") && near.filter((n) => n === "spaces").length > 1)).toBe(
        true,
      )
      for (const client of far) await client.request("hello", {})
      expect([...all, ...picked].filter((name) => name.startsWith("space"))).toEqual([])
      expect(all.length).toBeGreaterThan(0)
    } finally {
      for (const client of far) client.close()
    }
  })

  it("takes a confirmation only from the connection a bridge announced itself on", () => {
    const bridges = new SpaceBridges()
    const spaces = { bridges } as unknown as Spaces
    const gone = new AbortController()
    bridges.announce("b1", { client: 7, web: WEB, sharing: true, links: [], ask: () => {} }, gone.signal)
    expect(isConfirmed({ confirmed: true }, { clientId: 7, spaces })).toBe(true)
    expect(isConfirmed({ confirmed: true }, { clientId: 8, spaces })).toBe(false)
    expect(isConfirmed({}, { clientId: 7, spaces })).toBe(false)
    gone.abort()
    expect(isConfirmed({ confirmed: true }, { clientId: 7, spaces })).toBe(false)
  })
})

describe("a space and the web page", () => {
  it("with two web pages running, asks the one that keeps the links, whichever came first", async () => {
    const other = hub.client()
    await other.subscribe({ channels: ["space.check"], role: "pane" })
    const web = "http://127.0.0.1:7979"
    const wrong: SpaceChannels["space.ask"][] = []
    other.onChannel("space.ask", (payload) => wrong.push(payload))
    const relay = { origin: "https://relay.example", id: "0123456789ab" }
    await ask("space.links", { bridge: "b0", web, relay, sharing: false, links: [] }, other)
    expect((await ask("space.list", {})).web).toBe(web)
    const { client, asks } = await bridge()
    const { spaces: _, ...where } = await ask("space.list", {})
    expect(where).toEqual({ web: WEB })
    const listing = ask("space.links.list", { space, actor: owner })
    expect(await waitFor(() => asks.length === 1)).toBe(true)
    await ask("space.answer", { bridge: "b1", id: asks[0]!.id, out: { links: [] } }, client)
    expect(await listing).toEqual({ links: [] })
    expect(wrong).toEqual([])
    client.close()
    await expect.poll(async () => (await ask("space.list", {})).web).toBe(web)
    const late = refused(ask("space.share", { space, actor: owner, role: "view" }))
    expect(await waitFor(() => wrong.length === 1)).toBe(true)
    const error = { message: "share from the other one" }
    await ask("space.answer", { bridge: "b0", id: wrong[0]!.id, error }, other)
    expect(await late).toBe(error.message)
  })

  it("passes a share to the bridge and back, and says when there is none", async () => {
    const share = () => ask("space.share", { space, actor: owner, role: "operate" })
    expect(await refused(share())).toBe("SPACE_NO_WEB")
    const { client, asks } = await bridge()
    expect((await ask("space.list", {})).web).toBe(WEB)
    const sharing = share()
    expect(await waitFor(() => asks.length === 1)).toBe(true)
    const { id, op } = asks[0]!
    expect(op).toBe("space.share")
    await ask("space.answer", { bridge: "b1", id, out: { url: "forged" } })
    const link = { id: "l1", space, role: "operate", createdAt: 1, openedAt: null } as const
    await ask("space.answer", { bridge: "b1", id, out: { link, url: "https://x/#y" } }, client)
    expect(await sharing).toEqual({ link, url: "https://x/#y" })
    const late: unknown[] = []
    const next = hub.client()
    next.onChannel("space.ask", (payload) => late.push(payload))
    await next.subscribe({ channels: ["space.ask"], role: "pane" })
    await next.request("space.list", {})
    expect(late).toEqual([])
    const cut = refused(share())
    expect(await waitFor(() => asks.length === 2)).toBe(true)
    client.close()
    expect(await cut).toBe("SPACE_NO_WEB")
    expect((await ask("space.list", {})).web).toBeUndefined()
  })

  it("marks a space the moment an operate link lives, and clears it only without one", async () => {
    await ask("space.write", { space, actor: owner, writes: [{ key: "a", value: 1 }] })
    const { announce } = await bridge([{ id: "l1", space, role: "operate" }])
    expect((await ask("space.list", {})).spaces[0]?.shared).toBe(true)
    await ask("space.write", { space, actor: guest, writes: [{ key: "a", value: 2 }] })
    const clear = () => ask("space.clearShared", { space, actor: owner, to: "before" })
    expect(await refused(clear())).toBe("SPACE_LINK_OPEN")
    await announce([])
    await clear()
    const { info, data } = await ask("space.open", { space, actor: owner })
    expect(info.shared).toBe(false)
    expect(data).toMatchObject({ snapshot: { rows: [{ key: "a", value: 1 }] } })
  })

  it("has the page looked at, right after an edit, and is honest when nobody can", async () => {
    page("two")
    expect(await ask("space.check", { space, actor: owner })).toEqual({ version: 2, clients: 0, ok: false, errors: [] })
    const { checks, client } = await bridge()
    page("three")
    const checking = ask("space.check", { space, actor: owner })
    expect(await waitFor(() => checks.length === 1)).toBe(true)
    expect(checks[0]).toEqual({ space, version: 3 })
    const errors = ["ReferenceError: x is not defined"]
    await ask("space.report", { space, actor: owner, version: 3, ok: false, errors }, client)
    expect(await checking).toEqual({ version: 3, clients: 1, ok: false, errors })
    expect(readFileSync(join(home, ".rove", "mods", "local.board", "log.jsonl"), "utf8")).toContain(errors[0])
    rmSync(join(root, "web", "index.html"))
    const broken = await ask("space.check", { space, actor: owner })
    expect(broken).toMatchObject({ ok: false, errors: ["there is no web/index.html"] })
  })
})

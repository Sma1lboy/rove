import { existsSync, readFileSync, renameSync } from "node:fs"
import { join } from "node:path"
import { machineRequest } from "@sma1lboy/rove-core/machines/forward.ts"
import { listMachines } from "@sma1lboy/rove-core/machines/registry.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { DaemonRequestName } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { REQUEST_FILES } from "@sma1lboy/rove-daemon/daemon/contracts/request-files.ts"
import { createDaemonHandlerRegistry } from "@sma1lboy/rove-daemon/daemon/handlers/handlers.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { setInbound } from "../../src/cli/api/inbound.ts"
import {
  HERE,
  INSIDE,
  OUTSIDE,
  THERE,
  base,
  bootMachine,
  hub,
  invoke,
  outward,
  secret,
  worktree,
} from "./worktree-limits-fixture.ts"

type Asked = Record<string, unknown>
const FILE_REQUESTS: Partial<Record<DaemonRequestName, (path: string) => Asked>> = {
  "doc.import": (path) => ({ path, name: `took-${Date.now()}.md` }),
  "doc.exportPreview": (path) => ({ name: "plan.md", path }),
  "doc.export": (path) => ({ name: "plan.md", path, rev, base: null }),
  "page.publish": (file) => ({ file }),
  "engine.reportEvent": (transcriptPath) => ({ kind: "turn-start", tabId: "tab-1", sessionId: "s", transcriptPath }),
}

let rev: string
let other: RoveDaemonClient
const said = (client: RoveDaemonClient, name: DaemonRequestName, asked: Asked): Promise<string> =>
  client.request(name, { taskId: HERE, ...asked }).then(JSON.stringify, (err: Error) => `${err.name}: ${err.message}`)
const everyway = (): string[] => [
  ...outward().map((path) => (path === secret ? path : join(worktree, path))),
  join(base, "outside", "new.md"),
  join(worktree, "linkdir", "new.md"),
]

beforeEach(async () => {
  other = new RoveDaemonClient(hub.socketPath, "laptop")
  await hub.client().request("doc.create", { taskId: HERE, name: "plan.md", text: "plan" })
  rev = (await hub.client().request<{ rev: string }>("doc.exportPreview", { taskId: HERE, name: "plan.md" })).rev
})
afterEach(() => other.close())

describe("files another machine names in a request sent straight to this daemon", () => {
  it("has a case here for every request that is held to the worktree", () => {
    const held = Object.entries(REQUEST_FILES).flatMap(([name, files]) => (files === "worktree" ? [name] : []))
    expect(Object.keys(FILE_REQUESTS).sort()).toEqual(held.sort())
  })

  it("keeps them inside the worktree once this one denies terminals", async () => {
    setInbound("terminals", false)
    for (const [name, asked] of Object.entries(FILE_REQUESTS)) {
      for (const path of everyway()) {
        const text = await said(other, name as DaemonRequestName, asked(path))
        expect(text, `${name} ${path}`).toContain("INBOUND_DENIED")
        expect(text, `${name} ${path}`).toContain("rove machine inbound allow terminals")
      }
      const note = join(worktree, "docs", "note.md")
      expect(await said(other, name as DaemonRequestName, asked(note)), name).not.toContain("INBOUND_DENIED")
    }
    expect(readFileSync(secret, "utf8")).toBe(OUTSIDE)
    expect(existsSync(join(base, "outside", "new.md"))).toBe(false)
  })

  it("takes a relative path and ~ for what they really name", async () => {
    setInbound("terminals", false)
    for (const path of ["../outside/secret.md", "link.md", "linkdir/secret.md", "~/x.md"]) {
      expect(await said(other, "doc.import", { path }), path).toContain("INBOUND_DENIED")
      expect(await said(other, "doc.exportPreview", { name: "plan.md", path }), path).toContain("INBOUND_DENIED")
    }
    const upFromLink = `${worktree}/linkdir/../outside/secret.md`
    expect(await said(other, "doc.import", { path: upFromLink })).toContain("DOC_FILE_MISSING")
    expect(await said(other, "doc.export", { name: "plan.md", path: upFromLink, rev, base: null })).toContain(
      "INBOUND_DENIED",
    )
    const took = await said(other, "doc.import", { path: "docs/note.md" })
    expect(took).toContain("note.md")
    expect(await said(other, "doc.read", { name: "note.md" })).toContain(INSIDE)
  })

  it("does not show the outside file a document was last saved to", async () => {
    const kept = join(base, "outside", "kept.md")
    expect(await said(hub.client(), "doc.export", { name: "plan.md", path: kept, rev, base: null })).not.toContain(
      "Error",
    )
    expect(await said(other, "doc.exportPreview", { name: "plan.md" })).toContain(kept)
    setInbound("terminals", false)
    expect(await said(other, "doc.exportPreview", { name: "plan.md" })).toContain("INBOUND_DENIED")
  })

  it("leaves the owner, and a machine that is not limited, as they were", async () => {
    expect(await said(other, "doc.import", { path: secret, name: "a.md" })).toContain("a.md")
    setInbound("terminals", false)
    expect(await said(hub.client(), "doc.import", { path: secret, name: "b.md" })).toContain("b.md")
    expect(await said(hub.client(), "doc.read", { name: "b.md" })).toContain(OUTSIDE)
  })

  it("refuses a path that goes up, whatever the folder before it links to", async () => {
    setInbound("terminals", false)
    for (const path of [`${worktree}/linkdir/../outside/secret.md`, `${worktree}/docs/../docs/note.md`]) {
      for (const name of ["page.publish", "engine.reportEvent", "doc.export"] as const) {
        expect(await said(other, name, FILE_REQUESTS[name]?.(path) ?? {}), `${name} ${path}`).toContain(
          "INBOUND_DENIED",
        )
      }
      const sent = await invoke({ verb: "page-publish", params: { "task-id": HERE, file: path }, forwarded: true })
      expect(JSON.stringify(sent), path).toContain("INBOUND_DENIED")
    }
  })

  it("allows nothing when the worktree is gone, rather than the folder it was in", async () => {
    setInbound("terminals", false)
    renameSync(worktree, join(base, "moved"))
    for (const [name, asked] of Object.entries(FILE_REQUESTS)) {
      expect(await said(other, name as DaemonRequestName, asked(secret)), name).toContain("INBOUND_DENIED")
    }
  })

  it("marks what the hub itself sends, and names the machine in the refusal", async () => {
    await bootMachine()
    setInbound("terminals", false)
    const entry = listMachines().find((machine) => machine.alias === "narwhal")
    if (!entry) throw new Error("no machine")
    await expect(machineRequest(entry, "doc.import", { taskId: THERE, path: secret })).rejects.toMatchObject({
      code: "INBOUND_DENIED",
      data: { machine: "narwhal" },
    })
  })
})

const NAMES_A_PATH =
  /payload\.(path|file|dir|cwd|folder|root|repo|repoRoot|worktreePath|transcriptPath)\b|\(\w+, "(path|file|dir|cwd|folder|root|repo|repoRoot|worktreePath|transcriptPath)"\)/

describe("what a daemon request says about files", () => {
  it("declares every request whose handler reads a path from its payload", () => {
    const silent = [...createDaemonHandlerRegistry()].flatMap(([name, handler]) =>
      REQUEST_FILES[name] === "none" && NAMES_A_PATH.test(handler.handle.toString()) ? [name] : [],
    )
    expect(silent, "say in request-files.ts what these requests do with the path").toEqual([])
  })
})

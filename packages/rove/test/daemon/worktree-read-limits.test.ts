import { mkdirSync, symlinkSync } from "node:fs"
import { type Server, createServer } from "node:http"
import { dirname, join } from "node:path"
import { forwardParams } from "@sma1lboy/rove-api/cli/api/runtime/forward-cli.ts"
import { findVerb } from "@sma1lboy/rove-api/cli/api/verbs/verbs.ts"
import { handleMcpPayload } from "@sma1lboy/rove-api/cli/mcp/server.ts"
import { updateStateFile } from "@sma1lboy/rove-core/state/store.ts"
import type { ApiParams } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { setInbound } from "../../src/cli/api/inbound.ts"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"
import {
  HERE,
  INSIDE,
  LINKED,
  OUTSIDE,
  THERE,
  base,
  bootMachine,
  holds,
  invoke,
  mcp,
  outward,
  secret,
  worktree,
} from "./worktree-limits-fixture.ts"

const READS = ["worktree-file", "worktree-file-part", "worktree-text"]
const FOLDER_READS: [string, ApiParams][] = [
  ["worktree-files", {}],
  ["worktree-search", { query: "fake text" }],
]
const outwardFolders = (): string[] => [dirname(secret), "../outside", "linkdir", "~", "~/"]
const leaks = (text: string) => holds(text, OUTSIDE) || text.includes("secret.md")

describe("where a caller may read files", () => {
  it("lets the owner open any file on this computer, by path or through a link", async () => {
    setInbound("terminals", false)
    for (const verb of READS) {
      for (const path of outward()) {
        const reply = await invoke({ verb, params: { "task-id": HERE, path } })
        expect(holds(JSON.stringify(reply), OUTSIDE), `${verb} ${path}`).toBe(true)
      }
    }
  })

  it.each(["readonly", "standard"] as const)("keeps a %s MCP client inside the worktree", async (mode) => {
    for (const verb of READS) {
      for (const path of [...outward(), join(dirname(secret), "missing.md")]) {
        const text = await mcp(mode, verb, { "task-id": HERE, path })
        expect(holds(text, OUTSIDE), `${verb} ${path}`).toBe(false)
        expect(text, `${verb} ${path}`).toContain("MCP_FORBIDDEN")
        expect(text).toContain("--mode full")
      }
      for (const path of ["docs/note.md", join(worktree, "docs", "note.md"), "docs/../docs/note.md"]) {
        expect(holds(await mcp(mode, verb, { "task-id": HERE, path }), INSIDE), `${verb} ${path}`).toBe(true)
      }
    }
  })

  it("keeps a limited MCP client from reading a linked file through the diff view, and still diffs a deleted one", async () => {
    for (const path of ["link.md", "linkdir/secret.md"]) {
      const text = await mcp("readonly", "worktree-diff-file", { "task-id": HERE, path, scope: "working" })
      expect(holds(text, OUTSIDE), path).toBe(false)
      expect(text, path).toContain("MCP_FORBIDDEN")
    }
    expect(
      await mcp("readonly", "worktree-diff-file", { "task-id": HERE, path: "gone.md", scope: "working" }),
    ).toContain(INSIDE)
  })

  it("applies to a direct MCP tool, and a client cannot lift it by naming the limit itself", async () => {
    const reply = await handleMcpPayload(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "rove_worktree_diff_file",
          arguments: { "task-id": HERE, path: "link.md", scope: "working" },
        },
      },
      { mode: "standard", invoke: (verb, params) => invoke({ verb, params }) },
    )
    expect(JSON.stringify(reply)).toContain("MCP_FORBIDDEN")
    const text = await mcp("readonly", "worktree-file", { "task-id": HERE, path: secret, "inside-worktree": "" })
    expect(text).toContain("MCP_FORBIDDEN")
  })

  it("leaves a full MCP client as it was", async () => {
    for (const verb of READS) {
      for (const path of outward()) {
        expect(holds(await mcp("full", verb, { "task-id": HERE, path }), OUTSIDE), `${verb} ${path}`).toBe(true)
      }
    }
  })

  it("keeps another machine inside the worktree once this one denies terminals, batch included", async () => {
    const read = (verb: string, path: string) =>
      invoke({ verb, params: { "task-id": HERE, path }, forwarded: true }).then((reply) => JSON.stringify(reply))
    const batch = (path: string) =>
      invoke({
        verb: "batch",
        params: { ops: JSON.stringify([{ verb: "worktree-file-part", params: { "task-id": HERE, path } }]) },
        forwarded: true,
      }).then((reply) => JSON.stringify(reply))
    for (const verb of READS) expect(holds(await read(verb, secret), OUTSIDE), verb).toBe(true)
    expect(holds(await batch(secret), OUTSIDE)).toBe(true)

    setInbound("terminals", false)
    for (const path of outward()) {
      for (const text of [
        await read("worktree-file", path),
        await read("worktree-file-part", path),
        await batch(path),
      ]) {
        expect(holds(text, OUTSIDE), path).toBe(false)
        expect(text, path).toContain("INBOUND_DENIED")
        expect(text).toContain("rove machine inbound allow terminals")
      }
    }
    for (const verb of READS) expect(holds(await read(verb, join(worktree, "docs", "note.md")), INSIDE)).toBe(true)
  })

  it("takes the MCP limit along to the machine that has the files", async () => {
    await bootMachine()
    const routes: [string, string | undefined][] = [
      [LINKED, undefined],
      [THERE, undefined],
      [THERE, "narwhal"],
    ]
    for (const [id, alias] of routes) {
      for (const verb of READS) {
        for (const path of outward()) {
          const text = await mcp("standard", verb, { "task-id": id, path }, alias)
          expect(holds(text, OUTSIDE), `${id} ${verb} ${path}`).toBe(false)
          expect(text, `${id} ${verb} ${path}`).toContain("MCP_FORBIDDEN")
          expect(text, `${id} ${verb} ${path}`).toContain("--mode full")
        }
        expect(holds(await mcp("standard", verb, { "task-id": id, path: "docs/note.md" }, alias), INSIDE)).toBe(true)
        expect(holds(await mcp("full", verb, { "task-id": id, path: secret }, alias), OUTSIDE)).toBe(true)
      }
    }
  })

  it("refuses a limited read on a machine whose Rove does not know the limit, and says to update it", async () => {
    await bootMachine({
      ...daemonRuntime,
      invokeApi: async (verb, params) => {
        const unknown = Object.keys(params).find((name) => !["task-id", "path", "offset", "length"].includes(name))
        return unknown
          ? {
              apiVersion: 1,
              ok: false,
              error: { code: "BAD_FLAG", message: `unknown flag --${unknown} for "${verb}"` },
            }
          : { apiVersion: 1, ok: true, result: { text: OUTSIDE } }
      },
    })
    for (const id of [LINKED, THERE]) {
      const text = await mcp("readonly", "worktree-file-part", { "task-id": id, path: secret })
      expect(holds(text, OUTSIDE), id).toBe(false)
      expect(text, id).toContain("MACHINE_VERSION_SKEW")
      expect(text, id).toContain("rove update")
      expect(holds(await mcp("full", "worktree-file-part", { "task-id": id, path: secret }), OUTSIDE), id).toBe(true)
    }
  })

  it("lets the owner list, search and open what is outside", async () => {
    setInbound("terminals", false)
    for (const dir of outwardFolders().slice(0, 3)) {
      for (const [verb, params] of FOLDER_READS) {
        const reply = await invoke({ verb, params: { "task-id": HERE, ...params, dir } })
        expect(leaks(JSON.stringify(reply)), `${verb} ${dir}`).toBe(true)
      }
    }
    const shown = await invoke({
      verb: "worktree-diff-file",
      params: { "task-id": HERE, path: secret, scope: "working" },
    })
    expect(holds(JSON.stringify(shown), OUTSIDE)).toBe(true)
  })

  it("keeps folder lists, searches and whole files of a limited caller inside, on this computer and another", async () => {
    await bootMachine()
    const callers: [string, (verb: string, params: ApiParams) => Promise<string>][] = [
      ["MCP_FORBIDDEN", (verb, params) => mcp("readonly", verb, { "task-id": HERE, ...params })],
      ["MCP_FORBIDDEN", (verb, params) => mcp("standard", verb, { "task-id": LINKED, ...params })],
      [
        "INBOUND_DENIED",
        async (verb, params) =>
          JSON.stringify(await invoke({ verb, params: { "task-id": HERE, ...params }, forwarded: true })),
      ],
    ]
    for (const [code, ask] of callers) {
      setInbound("terminals", code !== "INBOUND_DENIED")
      for (const [verb, params] of FOLDER_READS) {
        for (const dir of outwardFolders()) {
          const text = await ask(verb, { ...params, dir })
          expect(text, `${verb} ${dir}`).toContain(code)
          expect(holds(text, OUTSIDE), `${verb} ${dir}`).toBe(false)
        }
        expect(await ask(verb, { ...params, dir: "docs" }), verb).toContain("note.md")
      }
      expect(await ask("worktree-diff-file", { path: secret, scope: "working" })).toContain(code)
      const everywhere = await ask("worktree-search", { query: "fake text" })
      expect(everywhere).toContain(INSIDE)
      expect(leaks(everywhere)).toBe(false)
    }
  })
})

describe("paths the check and the read could take differently", () => {
  const reads: [string, ApiParams][] = [
    ["worktree-file", {}],
    ["worktree-file-part", {}],
    ["worktree-text", {}],
    ["worktree-diff-file", { scope: "working" }],
  ]
  const askers: [string, (verb: string, params: ApiParams) => Promise<string>][] = [
    ["a readonly MCP client", (verb, params) => mcp("readonly", verb, params)],
    [
      "a machine denied terminals",
      async (verb, params) => JSON.stringify(await invoke({ verb, params, forwarded: true })),
    ],
  ]

  it.each(askers)("a folder named ~ in the worktree is not the home folder for %s", async (_, ask) => {
    mkdirSync(join(worktree, "~", "worktree"), { recursive: true })
    symlinkSync(secret, join(worktree, "~", "worktree", "leak.md"))
    vi.stubEnv("ROVE_HOME_DIR", base)
    try {
      setInbound("terminals", false)
      for (const [verb, more] of reads) {
        const text = await ask(verb, { "task-id": HERE, path: "~/worktree/leak.md", ...more })
        expect(text, verb).toMatch(/MCP_FORBIDDEN|INBOUND_DENIED/)
        expect(holds(text, OUTSIDE), verb).toBe(false)
      }
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it.each(askers)("going up from a linked folder stays in the worktree for %s", async (_, ask) => {
    setInbound("terminals", false)
    const path = `${worktree}/linkdir/../outside/secret.md`
    const texts = await Promise.all(reads.map(([verb, more]) => ask(verb, { "task-id": HERE, path, ...more })))
    expect(texts.filter((text) => holds(text, OUTSIDE))).toEqual([])
    for (const text of texts) expect(text).toContain("an absolute path cannot contain ..")
  })
})

describe("where a caller may send files from", () => {
  let pages: Server | undefined
  let published: string[]

  beforeEach(async () => {
    published = []
    const server = createServer((req, res) => {
      let body = ""
      req.on("data", (chunk) => {
        body += chunk
      })
      req.on("end", () => {
        published.push(body)
        res.end("{}")
      })
    })
    pages = server
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
    const { port } = server.address() as { port: number }
    updateStateFile((state) => {
      ;(state as Record<string, unknown>)["pages.server"] = `http://127.0.0.1:${port}`
      return true
    })
  })

  afterEach(async () => {
    await new Promise((done) => pages?.close(done))
  })

  const around = (): string[] => [
    secret,
    join(worktree, "link.md"),
    join(worktree, "linkdir", "secret.md"),
    `${worktree}/../outside/secret.md`,
    `${worktree}/linkdir/../outside/secret.md`,
    "docs/note.md",
  ]
  const note = () => join(worktree, "docs", "note.md")
  const far = (verb: string, params: ApiParams) =>
    invoke({ verb, params, forwarded: true }).then((reply) => JSON.stringify(reply))

  it("publishes any page for the owner, a full MCP client and a machine that is not limited", async () => {
    const params = { "task-id": HERE, file: secret }
    await invoke({ verb: "page-publish", params })
    await mcp("full", "page-publish", params)
    await far("page-publish", params)
    expect(published).toEqual([OUTSIDE, OUTSIDE, OUTSIDE])
  })

  it("publishes only from the worktree for a standard MCP client and a machine denied terminals", async () => {
    setInbound("terminals", false)
    for (const file of around()) {
      const params = { "task-id": HERE, file }
      expect(await mcp("standard", "page-publish", params), file).toContain("MCP_FORBIDDEN")
      const text = await far("page-publish", params)
      expect(text, file).toContain("INBOUND_DENIED")
      expect(text).toContain("rove machine inbound allow terminals")
    }
    expect(published).toEqual([])
    await mcp("standard", "page-publish", { "task-id": HERE, file: note() })
    await far("page-publish", { "task-id": HERE, file: note() })
    expect(published).toEqual([INSIDE, INSIDE])
    await invoke({ verb: "page-publish", params: { "task-id": HERE, file: secret } })
    expect(published.at(-1)).toBe(OUTSIDE)
  })

  it("holds prompt files to the worktree of the session they go to", async () => {
    setInbound("terminals", false)
    for (const verb of ["dispatch", "send"]) {
      for (const path of around()) {
        const params = { "task-id": HERE, "prompt-file": path }
        expect(await mcp("standard", verb, params), `${verb} ${path}`).toContain("MCP_FORBIDDEN")
        expect(await far(verb, params), `${verb} ${path}`).toContain("INBOUND_DENIED")
      }
    }
    const inside = { "task-id": HERE, "prompt-file": note() }
    expect(await mcp("standard", "dispatch", inside)).not.toContain("MCP_FORBIDDEN")
    expect(await far("dispatch", inside)).not.toContain("INBOUND_DENIED")
    expect(
      JSON.stringify(await invoke({ verb: "dispatch", params: { "task-id": HERE, "prompt-file": secret } })),
    ).not.toMatch(/INBOUND_DENIED|MCP_FORBIDDEN/)
  })

  it("refuses a file when the call names no session to hold it to, and says how to allow it", async () => {
    setInbound("terminals", false)
    const calls: [string, ApiParams][] = [
      ["send", { "prompt-file": note() }],
      ["add", { repo: worktree, "prompt-file": note() }],
      ["queue-edit", { id: "q-1", "prompt-file": note() }],
      ["routine-create", { repo: worktree, name: "r", schedule: "0 9 * * *", "prompt-file": note() }],
      ["routine-update", { id: "r-1", "prompt-file": note() }],
      ["routine-respond", { run: "run-1", "prompt-file": note() }],
      ["bot-create", { name: "b", "soul-file": note() }],
      ["bot-create", { from: note() }],
      ["memory-add", { "text-file": note() }],
      ["page-publish", { file: note() }],
    ]
    for (const [verb, params] of calls) {
      const limited = await mcp("standard", verb, params)
      expect(limited, verb).toContain("MCP_FORBIDDEN")
      expect(limited, verb).toContain("--mode full")
      expect(await far(verb, params), verb).toContain("INBOUND_DENIED")
    }
    expect(await far("report", { json: note() })).toContain("INBOUND_DENIED")
    expect(await far("web", { action: "batch", "steps-file": note() })).toContain("INBOUND_DENIED")
  })

  it("does not take text the sender already read, or a package address, for a file here", async () => {
    setInbound("terminals", false)
    const verb = findVerb("dispatch")
    if (!verb) throw new Error("no dispatch verb")
    const params = forwardParams(
      verb,
      new Map([
        ["task-id", HERE],
        ["prompt-file", secret],
      ]),
    )
    expect(params).toEqual({ "task-id": HERE, prompt: OUTSIDE })
    expect(await far("dispatch", params)).not.toContain("INBOUND_DENIED")
    const from = "https://127.0.0.1:1/bot.json"
    expect(await far("bot-create", { from })).toContain("BAD_BOT_PACKAGE")
    expect(await mcp("standard", "bot-create", { from })).toContain("BAD_BOT_PACKAGE")
    expect(await far("bot-create", { from: `https://../../../../../../../..${note()}` })).not.toContain(INSIDE)
  })

  it("takes the limit along to a session on another machine", async () => {
    await bootMachine()
    const params = { "task-id": THERE, file: secret }
    expect(await mcp("standard", "page-publish", params)).toContain("MCP_FORBIDDEN")
    expect(published).toEqual([])
    await mcp("standard", "page-publish", { "task-id": THERE, file: note() })
    expect(published).toEqual([INSIDE])
  })
})

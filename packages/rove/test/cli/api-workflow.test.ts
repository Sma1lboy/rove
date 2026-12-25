import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { executeVerb } from "@sma1lboy/rove-api/cli/api/runtime/invoke.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { FakeClient, expectApiError, stubRuntime } from "./api-handler-fixtures.ts"

const VERBS = ["workflow-run", "workflow-status", "workflow-stop", "workflow-resume"]
const SCRIPT = `
  budget({ agents: 8 })
  for (const topic of args.topics) await wait(agent({ engine: "omp" }, { prompt: topic }))
  return await wait(agent({ engine: "codex" }, { prompt: "Sum up" }))
`

describe("workflow verbs", () => {
  let dir: string
  let file: string
  let printed: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "rove-workflow-cli-"))
    file = join(dir, "flow.js")
    writeFileSync(file, SCRIPT)
    printed = ""
    vi.spyOn(process.stderr, "write").mockImplementation((text) => {
      printed += String(text)
      return true
    })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    rmSync(dir, { recursive: true, force: true })
  })

  it("sends the script and its JSON arguments, and prints one line about the size", async () => {
    const client = new FakeClient({ "workflow.run": () => ({ runId: "wf-1", status: "running" }) })
    const out = await invokeVerb("workflow-run", ["--file", file, "--args", '{"topics":["a"]}', "--repo", dir], {
      client,
      runtime: stubRuntime(),
    })
    expect(out).toMatchObject({ runId: "wf-1" })
    expect(client.requests.at(-1)).toMatchObject({
      name: "workflow.run",
      payload: { script: SCRIPT, args: { topics: ["a"] }, repo: dir },
    })
    expect(printed.trim().split("\n")).toHaveLength(1)
    expect(printed).toMatch(/2 time.*omp, codex.*at most 8 agent\(\) calls/)
  })

  it("refuses a script that does not parse, and arguments that are not JSON, before asking the daemon", async () => {
    const client = new FakeClient()
    const deps = { client, runtime: stubRuntime() }
    await expectApiError(() => invokeVerb("workflow-run", ["--file", file, "--args", "{"], deps), "BAD_FLAG")
    writeFileSync(file, "const = 1")
    await expectApiError(() => invokeVerb("workflow-run", ["--file", file], deps), "BAD_SCRIPT")
    expect(client.requests).toEqual([])
  })

  it("only the CLI on this computer can use them: not a bridge, MCP or remote caller, and not batch", async () => {
    const client = new FakeClient()
    const deps = { client, runtime: stubRuntime() }
    for (const verb of VERBS) {
      const params = { file, run: "wf-1" }
      const direct = await executeVerb(verb, { params }, { ...deps, caller: { cli: false } })
      expect(direct).toMatchObject({ ok: false, error: { code: "CLI_ONLY_VERB" } })
      const batch = await invokeVerb("batch", ["--ops", JSON.stringify([{ verb, params }])], deps)
      expect(batch).toMatchObject({ ok: false, results: [{ error: { code: "CLI_ONLY_VERB" } }] })
    }
    expect(client.requests).toEqual([])
  })
})

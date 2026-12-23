import { execFileSync } from "node:child_process"
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { readBranchSignals } from "@sma1lboy/rove-api/cli/api/review/branch-signals.ts"
import { handleMcpPayload } from "@sma1lboy/rove-api/cli/mcp/server.ts"
import { readWorktreeChanges } from "@sma1lboy/rove-client/worktree/worktree-changes.ts"
import { addRemoteRepo } from "@sma1lboy/rove-core/state/repos/remote-repos.ts"
import { formatDiffComments } from "@sma1lboy/rove-core/worktree/diff-comments.ts"
import { openWorktree } from "@sma1lboy/rove-core/worktree/worktree-opener.ts"
import type { ApiEnvelope, ApiParams } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { type DaemonHarness, bootDaemonHarness, fakeOrchestrator } from "./harness.ts"

const TASK = "01SSHTASK000000000000000000"
const HERE = "fake text on this computer"
const FAR = "fake text on the ssh computer"
const OUTSIDE = "fake text outside the worktree"

let base: string
let worktree: string
let far: string
let sent: string
let answered: string
let hub: DaemonHarness

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd, stdio: "ignore" })

function fakeSsh(from: string, to: string): string {
  const bin = join(base, "bin")
  mkdirSync(bin)
  const script = [
    "#!/bin/sh",
    "for last; do :; done",
    'case "$last" in check|-fN) exit 0;; esac',
    `[ -e '${base}/cut' ] && exit 255`,
    `printf '%s\\n' "$last" >> '${sent}'`,
    `out=$(mktemp '${base}/reply.XXXXXX')`,
    `sh -c "$(printf '%s' "$last" | sed 's|${from}|${to}|g')" > "$out"`,
    "code=$?",
    `wc -c < "$out" >> '${answered}'`,
    `sed 's|${to}|${from}|g' "$out"`,
    "exit $code",
  ]
  writeFileSync(join(bin, "ssh"), `${script.join("\n")}\n`, { mode: 0o755 })
  return bin
}

beforeEach(async () => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "rove-ssh-files-")))
  sent = join(base, "sent.log")
  answered = join(base, "answered.log")
  worktree = join(base, "shared", "wt")
  far = join(base, "elsewhere", "wt")
  for (const [root, text] of [
    [worktree, HERE],
    [far, FAR],
  ] as const) {
    const outside = join(dirname(root), "outside")
    mkdirSync(join(root, "docs"), { recursive: true })
    mkdirSync(outside)
    writeFileSync(join(outside, "secret.md"), OUTSIDE)
    writeFileSync(join(root, "docs", "note.md"), text)
    git(root, "init", "-b", "main")
    git(root, "add", "-A")
    git(root, "commit", "-m", "start")
  }
  symlinkSync(join(dirname(worktree), "outside", "secret.md"), join(worktree, "link.md"))
  vi.stubEnv("PATH", `${fakeSsh(join(base, "shared"), join(base, "elsewhere"))}:${process.env.PATH}`)
  const home = join(base, "hub")
  mkdirSync(home)
  let repo = ""
  const row = () => ({
    id: TASK,
    title: "far",
    repo,
    branch: "main",
    worktreePath: worktree,
    kind: "task",
    status: "in_progress",
    vendor: "claude",
    createdAt: 0,
    updatedAt: 0,
  })
  hub = await bootDaemonHarness({
    home,
    orchestrator: fakeOrchestrator({
      listTasks: () => [row()],
      getTask: (id: string) => (id === TASK ? row() : undefined),
    }),
  })
  repo = addRemoteRepo({ host: "far.test", user: "dev", basePath: join(base, "shared"), auth: { kind: "key" } }).key
})

afterEach(async () => {
  await hub.close()
  vi.unstubAllEnvs()
  rmSync(base, { recursive: true, force: true })
})

interface Read {
  readonly base64: string
  readonly size: number
  readonly version?: string
  readonly outside?: true
  readonly mime: string
}

const invoke = (verb: string, params: ApiParams) =>
  hub.client().request<ApiEnvelope>("api.invoke", { verb, params: { "task-id": TASK, ...params } })

async function read(verb: string, params: ApiParams): Promise<Read> {
  const reply = await invoke(verb, params)
  if (!reply.ok) throw new Error(`${reply.error.code}: ${reply.error.message}`)
  return reply.result as Read
}

const textOf = (got: Read) => Buffer.from(got.base64, "base64").toString()

async function readonlyMcp(verb: string, path: string): Promise<string> {
  const reply = await handleMcpPayload(
    {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "rove_invoke", arguments: { verb, params: { "task-id": TASK, path } } },
    },
    { mode: "readonly", invoke: (name, given) => invoke(name, given) },
  )
  return (reply as { result: { content: [{ text: string }] } }).result.content[0].text
}

const READS = ["worktree-file", "worktree-file-part"]
const holds = (text: string, content: string) =>
  text.includes(content) || text.includes(Buffer.from(content).toString("base64"))

describe("files of a session over ssh", () => {
  it.each(READS)("%s reads the ssh computer's file, not the one at the same path here", async (verb) => {
    for (const path of ["docs/note.md", join(worktree, "docs", "note.md")]) {
      const got = await read(verb, { path })
      expect(textOf(got)).toBe(FAR)
      expect(got).toMatchObject({ size: FAR.length, mime: "text/markdown" })
      expect(got.outside).toBeUndefined()
    }
  })

  it.each(READS)("%s does not follow a link that is only on this computer", async (verb) => {
    await expect(read(verb, { path: "link.md" })).rejects.toThrow("NOT_FOUND")
    expect(holds(await readonlyMcp(verb, "link.md"), OUTSIDE)).toBe(false)
  })

  it.each(READS)("%s keeps a limited caller to what the ssh computer's links reach", async (verb) => {
    symlinkSync(join(dirname(far), "outside", "secret.md"), join(far, "far-link.md"))
    expect(textOf(await read(verb, { path: "far-link.md" }))).toBe(OUTSIDE)
    const text = await readonlyMcp(verb, "far-link.md")
    expect(text).toContain("MCP_FORBIDDEN")
    expect(holds(text, OUTSIDE)).toBe(false)
    expect(holds(await readonlyMcp(verb, "docs/note.md"), FAR)).toBe(true)
  })

  it("reads a large binary file a range at a time", async () => {
    const bytes = Buffer.alloc(5_000_000, Buffer.from([0, 255, 10, 13, 128, 7, 200]))
    writeFileSync(join(far, "big.bin"), bytes)
    const parts: Buffer[] = []
    let first: Read | undefined
    for (let offset = 0; offset < bytes.length; ) {
      const part = await read("worktree-file-part", { path: "big.bin", offset: String(offset) })
      first ??= part
      expect(part).toMatchObject({ size: bytes.length, version: first.version })
      const chunk = Buffer.from(part.base64, "base64")
      expect(chunk.length).toBeLessThanOrEqual(2 * 1024 * 1024)
      parts.push(chunk)
      offset += chunk.length
    }
    expect(parts).toHaveLength(3)
    expect(Buffer.concat(parts).equals(bytes)).toBe(true)
    expect(textOf(await read("worktree-file-part", { path: "big.bin", offset: String(bytes.length + 9) }))).toBe("")
    appendFileSync(join(far, "big.bin"), "more")
    expect((await read("worktree-file-part", { path: "big.bin", length: "1" })).version).not.toBe(first?.version)
  })

  it("takes a file name as a name, whatever is in it", async () => {
    const names = [`it's "quoted" $(touch pwned) ;touch pwned.md`, "-n.md", "a\nb.md", "`touch pwned`.md", "点 阵.md"]
    for (const name of names) {
      writeFileSync(join(far, name), `${FAR} ${name}`)
      for (const verb of READS) expect(textOf(await read(verb, { path: name })), name).toBe(`${FAR} ${name}`)
    }
    for (const root of [base, far, process.cwd()]) expect(existsSync(join(root, "pwned"))).toBe(false)
  })

  it("says what is wrong when it cannot read", async () => {
    await expect(read("worktree-file-part", { path: "docs" })).rejects.toThrow("NOT_PREVIEWABLE")
    await expect(read("worktree-file-part", { path: "gone.md" })).rejects.toThrow("NOT_FOUND")
    writeFileSync(join(far, "huge.md"), Buffer.alloc(5 * 1024 * 1024 + 1, 97))
    await expect(read("worktree-file", { path: "huge.md" })).rejects.toThrow("TOO_LARGE")
    expect(Math.max(...readFileSync(answered, "utf8").trim().split("\n").map(Number))).toBeLessThan(1_000)
    writeFileSync(join(base, "cut"), "")
    for (const verb of READS) await expect(read(verb, { path: "docs/note.md" })).rejects.toThrow("NOT_READABLE")
  })

  it("counts changes and commits on the ssh computer", async () => {
    git(far, "checkout", "-b", "work")
    writeFileSync(join(far, "new.md"), "one\n")
    git(far, "add", "-A")
    git(far, "commit", "-m", "work")
    for (const name of ["a.md", "b.md", "c.md"]) writeFileSync(join(far, name), "two\n")
    expect(await readWorktreeChanges(worktree)).toEqual({ added: 3, deleted: 0 })
    expect(await readBranchSignals(worktree, "main")).toMatchObject({ ahead: 1, behind: 0 })
  })

  it("does not call a noted file gone, or open the folder at the same path here", () => {
    const note = { filePath: "only/there.ts", line: 1, body: "why" }
    expect(formatDiffComments([note], worktree)).not.toContain("no longer in the branch")
    const spawn = vi.fn(() => ({ pid: 1, unref() {} }))
    const opener = { id: "code", label: "VS Code", command: "code", args: [] }
    expect(openWorktree(worktree, opener, { spawn: spawn as never })).toBe(false)
    expect(spawn).not.toHaveBeenCalled()
  })

  it("asks the ssh computer once per part and never for the whole file", async () => {
    writeFileSync(join(far, "log.txt"), Buffer.alloc(3_000_000, 97))
    await read("worktree-file-part", { path: "log.txt", offset: "10", length: "20" })
    const reads = readFileSync(sent, "utf8")
      .split("\n")
      .filter((line) => line.includes("log.txt") && !line.includes("realpath"))
    expect(reads).toHaveLength(1)
    expect(reads[0]).toMatch(/11'? '?20/)
  })
})

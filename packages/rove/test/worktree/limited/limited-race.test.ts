import { execFile } from "node:child_process"
import {
  chmodSync,
  fstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import { inGitFolder, outsideGit } from "@sma1lboy/rove-core/worktree/limited/git-folders.ts"
import { readInside } from "@sma1lboy/rove-core/worktree/limited/read-inside.ts"
import { heldFd, holdFolder } from "@sma1lboy/rove-daemon/daemon/infra/held-folder.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { here, overShell } from "./over-shell.ts"

const run = promisify(execFile)
describe.skipIf(process.platform === "win32")("a folder that keeps turning into a link", () => {
  it.each(["write", "read"])(
    "never takes a limited caller outside: %s",
    { timeout: 60_000, retry: 0 },
    async (kind) => {
      const { stdout } = await run("bun", [join(import.meta.dirname, "limited-race.ts"), kind, "1500ms"])
      const { tries, inside, leaked, landed, changed } = JSON.parse(stdout)
      expect({ leaked, landed, changed }).toEqual({ leaked: 0, landed: 0, changed: [] })
      expect(tries).toBeGreaterThan(0)
      expect(inside).toBeGreaterThan(0)
    },
  )
})

describe.skipIf(process.platform === "win32")("reading a file held to its folder", () => {
  let base: string
  let root: string
  beforeEach(() => {
    base = realpathSync(mkdtempSync(join(tmpdir(), "rove-inside-")))
    root = join(base, "wt")
    mkdirSync(join(root, "docs"), { recursive: true })
    writeFileSync(join(root, "docs", "a.md"), "inside")
    writeFileSync(join(root, "docs", "ends\n"), "inside")
    writeFileSync(join(root, "docs", "-"), "inside")
    writeFileSync(join(base, "secret.md"), "outside")
  })
  afterEach(() => {
    chmodSync(base, 0o700)
    rmSync(base, { recursive: true, force: true })
  })
  const read = (path: string) =>
    readInside(root, path, "it", 1000).then(
      ({ bytes }) => bytes.toString("utf8"),
      (err: Error) => err.name,
    )

  const gitFolder = (meta: string) => {
    mkdirSync(join(meta, "objects"), { recursive: true })
    mkdirSync(join(meta, "refs"))
    mkdirSync(join(meta, "hooks"))
    symlinkSync("refs/nowhere", join(meta, "HEAD"))
    for (const name of ["config", "hooks/x"]) writeFileSync(join(meta, name), "x")
    return meta
  }

  it("keeps to the root and out of git folders", async () => {
    const meta = gitFolder(join(root, "meta"))
    for (const name of ["a.md", "ends\n", "-"]) expect(await read(join(root, "docs", name)), name).toBe("inside")
    for (const path of [join(base, "secret.md"), join(meta, "config"), join(meta, "hooks", "x")])
      expect(await read(path), path).toBe("OUTSIDE")
  })

  it.each([
    ["here", here],
    ["over a shell", overShell],
  ])("tells a git folder from others by what is in it %s", async (_, exec) => {
    const meta = gitFolder(join(base, "it's $HOME\nmeta"))
    for (const path of [meta, join(meta, "config"), join(meta, "hooks", "x"), join(root, ".git", "config")])
      expect(await inGitFolder(exec, path), path).toBe(true)
    for (const path of [root, join(root, "docs", "a.md"), join(base, "secret.md"), join(base, "missing", "x")])
      expect(await inGitFolder(exec, path), path).toBe(false)
    const many = Array.from({ length: 450 }, (_, i) => `gone-${i}/file`)
    const rows = ["wt/docs/a.md", "it's $HOME\nmeta/config", ...many, "it's $HOME\nmeta/hooks/x", "secret.md"]
    expect(await outsideGit(exec, base, rows, (row) => row)).toEqual(["wt/docs/a.md", ...many, "secret.md"])
  })

  it.skipIf(process.platform !== "darwin")("keeps a folder held while another hold on it ends", () => {
    const dir = join(root, "docs")
    for (const last of [0, 1]) {
      const holds = [holdFolder(dir), holdFolder(dir)] as const
      holds[last === 0 ? 1 : 0].close()
      const fd = heldFd(holds[last].at)
      expect(fd).toBeDefined()
      expect(fstatSync(fd as number).ino).toBe(statSync(dir).ino)
      holds[last].close()
      expect(heldFd(holds[last].at)).toBeUndefined()
    }
  })
})

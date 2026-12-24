import { execFile } from "node:child_process"
import { randomBytes } from "node:crypto"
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
import { dirname, join } from "node:path"
import { promisify } from "node:util"
import { limitedFolder } from "@sma1lboy/rove-client/worktree/limited-review.ts"
import { ENTER_FOLDER } from "@sma1lboy/rove-core/worktree/file-on.ts"
import { previewInside } from "@sma1lboy/rove-core/worktree/limited/confirm.ts"
import { readInside } from "@sma1lboy/rove-core/worktree/limited/read-inside.ts"
import { heldFd, holdFolder } from "@sma1lboy/rove-daemon/daemon/infra/held-folder.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { here, overShell } from "./over-shell.ts"

const host = vi.hoisted(() => ({ exec: undefined as unknown }))
vi.mock("@sma1lboy/rove-core/exec/resolve.ts", async (original) => ({
  ...(await original<typeof import("@sma1lboy/rove-core/exec/resolve.ts")>()),
  execHostForWorktreePath: () => host.exec,
}))

const run = promisify(execFile)
const KINDS = ["write", "text", "read", "read-shell", "search", "files", "files-shell", "folder"]
KINDS.push("diff", "untracked", "list", "ignored")

describe.skipIf(process.platform === "win32")("a folder that keeps turning into a link", () => {
  it.each(KINDS)("never takes a limited caller outside: %s", { timeout: 60_000, retry: 0 }, async (kind) => {
    const { stdout } = await run("bun", [join(import.meta.dirname, "limited-race.ts"), kind, "1500ms"])
    const { tries, inside, leaked, landed, changed } = JSON.parse(stdout)
    expect({ leaked, landed, changed }).toEqual({ leaked: 0, landed: 0, changed: [] })
    expect(tries).toBeGreaterThan(0)
    expect(inside).toBeGreaterThan(0)
  })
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
  const read = (exec: typeof here, path: string) =>
    readInside(exec, root, path, "it", { wholeUpTo: 1000 }).then(
      ({ bytes }) => bytes.toString("utf8"),
      (err: Error) => err.name,
    )

  it.each([
    ["here", here],
    ["over a shell", overShell],
  ])("keeps to the root and out of git folders %s", async (_, exec) => {
    const meta = join(root, "meta")
    mkdirSync(join(meta, "objects"), { recursive: true })
    mkdirSync(join(meta, "refs"))
    mkdirSync(join(meta, "hooks"))
    symlinkSync("refs/nowhere", join(meta, "HEAD"))
    for (const name of ["config", "hooks/x"]) writeFileSync(join(meta, name), "x")
    for (const name of ["a.md", "ends\n", "-"]) expect(await read(exec, join(root, "docs", name)), name).toBe("inside")
    for (const path of [join(base, "secret.md"), join(meta, "config"), join(meta, "hooks", "x")])
      expect(await read(exec, path), path).toBe("OUTSIDE")
  })

  it("reads any part of a file over a shell", async () => {
    const all = randomBytes(140_000)
    const file = join(root, "docs", "big")
    writeFileSync(file, all)
    for (const [offset, length] of [
      [0, 10],
      [65_535, 2],
      [65_536, 1],
      [65_537, 70_000],
      [139_990, 50],
    ] as const) {
      const { bytes } = await readInside(overShell, root, file, "it", { offset, length })
      expect(bytes.equals(all.subarray(offset, offset + length)), `${offset}+${length}`).toBe(true)
    }
  })

  it.each([
    ["here", here],
    ["over a shell", overShell],
  ])("drops a patch whose file is not inside, with text or without %s", async (_, exec) => {
    const patch = (name: string, rest: string) => `diff --git a/docs/${name} b/docs/${name}\n${rest}\n`
    const added = (mode: string, name: string, line: string) =>
      patch(name, `new file mode ${mode}\n--- /dev/null\n+++ b/docs/${name}\n@@ -0,0 +1 @@\n+${line}`)
    const shown = (text: string) =>
      previewInside(
        { exec, path: root },
        root,
        () => true,
        async () => ({ kind: "diff" as const, text }),
      ).then(
        () => true,
        () => false,
      )
    symlinkSync("a.md", join(root, "docs", "link"))
    const cases: [string, boolean][] = [
      [added("100644", "a.md", "inside"), true],
      [added("100644", "a.md", "outside"), false],
      [added("120000", "link", "a.md"), true],
      [added("120000", "link", "elsewhere"), false],
      [patch("a.md", "new file mode 100644\nindex 000..e69"), true],
      [patch("other.md", "new file mode 100644\nindex 000..e69"), false],
      [patch("other.bin", "Binary files /dev/null and b/docs/other.bin differ"), false],
      [patch("other", "new file mode 160000\nText not shown"), false],
      [patch("gone.md", "deleted file mode 100644\nindex e69..000"), true],
    ]
    for (const [text, wanted] of cases) expect(await shown(text), text).toBe(wanted)
  })

  it.each([
    ["here", here],
    ["over a shell", overShell],
  ])("lists a link as a link, wherever it leads %s", async (_, exec) => {
    host.exec = exec
    mkdirSync(join(base, "elsewhere"))
    mkdirSync(join(root, "docs", "sub"))
    symlinkSync(join(base, "elsewhere"), join(root, "docs", "to-folder"))
    symlinkSync(join(base, "secret.md"), join(root, "docs", "to-file"))
    const { files } = await limitedFolder(root, "docs", join(root, "docs"))
    expect(files).toEqual(expect.arrayContaining(["a.md", "sub/", "to-folder", "to-file"]))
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

  it("gives up where the folder above cannot be looked at, over a shell", async () => {
    const stuck = `cd "$2" && chmod 000 "$3" && root=$1 && dir=. && ${ENTER_FOLDER}`
    const far = join(base, "locked", "deep")
    mkdirSync(far, { recursive: true })
    const ended = run("sh", ["-c", stuck, "sh", root, far, dirname(far)], { timeout: 5000 }).then(
      () => 0,
      (err: { code: unknown }) => err.code,
    )
    expect(await ended).toBe(7)
    chmodSync(dirname(far), 0o700)
  })
})

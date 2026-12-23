import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { refuseFilesOutside } from "@sma1lboy/rove-api/cli/api/runtime/file-limit.ts"
import type { VerbContext } from "@sma1lboy/rove-api/cli/api/verbs/types.ts"
import { worktreeDiffFile } from "@sma1lboy/rove-client/worktree/review-read.ts"
import type { ExecOpts } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { existingFolder, listFolder } from "@sma1lboy/rove-core/worktree/folder.ts"
import { searchTextOnce } from "@sma1lboy/rove-core/worktree/text-search.ts"
import { expect, test, vi } from "vitest"

const WT = "/srv/work/wt"

vi.mock("@sma1lboy/rove-core/exec/resolve.ts", async (original) => {
  const real = await original<typeof import("@sma1lboy/rove-core/exec/resolve.ts")>()
  const { LocalExecHost } = await import("@sma1lboy/rove-core/exec/exec-host.ts")
  class FarHost extends LocalExecHost {
    override readonly isRemote = true as never
    override async run(argv: readonly string[], opts: ExecOpts = {}) {
      if (argv[0] === "realpath") {
        if (argv[1] === `${WT}/cut`) return { stdout: "", stderr: "", exitCode: 255 }
        const real = {
          [WT]: "/data/wt",
          [`${WT}/in.md`]: "/data/wt/in.md",
          [`${WT}/~`]: "/data/wt/~",
          [`${WT}/out`]: "/etc",
        }[argv[1] ?? ""]
        return { stdout: `${real ?? argv[1]}\n`, stderr: "", exitCode: 0 }
      }
      const said = { printenv: "/home/dev\n", ls: "far.md\nsub/\n" }[argv[0] ?? ""] ?? ""
      if (argv[0] === "git") opts.onStdout?.(`far.md\0${1}\0${1}\0in ${opts.cwd}\n`)
      return { stdout: said, stderr: "", exitCode: 0 }
    }
    override async readFile(path: string) {
      return `far ${path}`
    }
  }
  return {
    ...real,
    execHostForWorktreePath: (path: string) => (path.startsWith("/srv/work") ? new FarHost() : new LocalExecHost()),
  }
})

test("a session over ssh lists, searches and opens files outside its project on that computer, not on this one", async () => {
  const here = mkdtempSync(join(tmpdir(), "rove-here-"))
  writeFileSync(join(here, "far.md"), "this computer")

  expect(await listFolder(WT, "~/notes/")).toEqual({ dir: "/home/dev/notes", files: ["far.md", "sub/"] })
  const dir = await existingFolder(WT, here)
  const { found } = await searchTextOnce(WT, { query: "in", dir })
  expect(found[0]?.hits[0]?.text).toBe(`in ${here}`)
  expect(await worktreeDiffFile(WT, join(here, "far.md"), "working")).toEqual({
    kind: "code",
    text: `far ${here}/far.md`,
  })
})

test("a limited caller's paths are checked against the links of the computer the session is on", async () => {
  const refuse = (file: string, kind: true | "folder" = true) =>
    refuseFilesOutside(
      {
        args: { files: (from: unknown) => (from === kind ? [file] : []) },
        caller: { insideWorktree: "mcp:readonly" },
      } as unknown as VerbContext,
      WT,
    )
  await refuse("in.md")
  await refuse("~")
  for (const file of ["out", "../other", "/etc/hosts"]) await expect(refuse(file), file).rejects.toThrow("outside")
  await expect(refuse("~", "folder")).rejects.toThrow("outside")
  await expect(refuse("cut"), "the connection dropped").rejects.toThrow("outside")
})

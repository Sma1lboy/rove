import { execFileSync } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  type PreviewData,
  filetypeOf,
  hunklessPatchNote,
  isCombinedPathspec,
  isImagePath,
  loadFileContent,
  loadPreviewData,
  patchFirstLine,
  unifiedDiffFiles,
} from "@sma1lboy/rove-core/worktree/preview-core.ts"
import { describe, expect, test } from "vitest"

function expectKind<K extends PreviewData["kind"]>(data: PreviewData, kind: K): Extract<PreviewData, { kind: K }> {
  expect(data.kind).toBe(kind)
  return data as Extract<PreviewData, { kind: K }>
}

describe("filetypeOf", () => {
  test("maps known extensions to their tree-sitter grammar and unknown ones to undefined", () => {
    expect(filetypeOf("src/a.ts")).toBe("typescript")
    expect(filetypeOf("src/a.tsx")).toBe("typescript")
    expect(filetypeOf("a.mjs")).toBe("javascript")
    expect(filetypeOf("README.markdown")).toBe("markdown")
    expect(filetypeOf("Makefile")).toBeUndefined()
    expect(filetypeOf("img.png")).toBeUndefined()
    expect(filetypeOf("build.zig")).toBe("zig")
  })

  test.each([
    ["-S -u NODE_OPTIONS node", "javascript"],
    ["-S -u node /bin/echo", undefined],
    ["-S /usr/bin/node", "javascript"],
    ["-S --unset NODE_OPTIONS /usr/bin/node", "javascript"],
    ["-S --unset=node /bin/echo", undefined],
    ["-S -unode /bin/echo", undefined],
    ["-S -C node /bin/echo", undefined],
    ["-S --chdir node /usr/bin/bun", "typescript"],
    ["-S -P node /bin/echo", undefined],
    ["-S -i NODE_OPTIONS= -- /usr/bin/node", "javascript"],
    ["-S -u node", undefined],
  ])("selects the command after env options: %s", (args, expected) => {
    expect(filetypeOf("bin/cli", `#!/usr/bin/env ${args}`)).toBe(expected)
  })

  test("an extensionless script takes its grammar from the shebang's interpreter", () => {
    expect(filetypeOf("bin/cli", "#!/usr/bin/env node")).toBe("javascript")
    expect(filetypeOf("bin/cli", "#!/usr/bin/env -S bun run --silent")).toBe("typescript")
    expect(filetypeOf("scripts/dev", "#!/usr/local/bin/deno run -A")).toBe("typescript")
    expect(filetypeOf("bin/cli", "#!/bin/sh")).toBeUndefined()
    expect(filetypeOf("bin/cli", "// node")).toBeUndefined()
    expect(filetypeOf("bin/ts")).toBeUndefined()
    expect(filetypeOf("notes.md", "#!/usr/bin/env node")).toBe("markdown")
  })
})

describe("patchFirstLine", () => {
  test("reads line 1 only from a hunk that starts there", () => {
    const added =
      "diff --git a/cli b/cli\nnew file mode 100755\n--- /dev/null\n+++ b/cli\n@@ -0,0 +1,2 @@\n+#!/usr/bin/env node\n+run()\n"
    expect(patchFirstLine(added)).toBe("#!/usr/bin/env node")
    const replaced = "@@ -1,2 +1,2 @@\n-#!/bin/sh\n+#!/usr/bin/env bun\n x\n"
    expect(patchFirstLine(replaced)).toBe("#!/usr/bin/env bun")
    expect(patchFirstLine("@@ -40,3 +40,4 @@\n a\n+#!/usr/bin/env node\n b\n")).toBeUndefined()
  })
})

function makeRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-preview-core-"))
  execFileSync("git", ["init", "-q"], { cwd: dir })
  writeFileSync(join(dir, "a.ts"), "export const a = 1\n")
  execFileSync("git", ["add", "a.ts"], { cwd: dir })
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "-m", "init"], { cwd: dir })
  return dir
}

describe("loadPreviewData", () => {
  test("a changed file previews as the unified diff vs HEAD", async () => {
    const repo = makeRepo()
    writeFileSync(join(repo, "a.ts"), "export const a = 2\n")
    const data = expectKind(await loadPreviewData(repo, "a.ts"), "diff")
    expect(data.text).toContain("-export const a = 1")
    expect(data.text).toContain("+export const a = 2")
  })

  test("loadFileContent reads a changed file as itself, not its diff", async () => {
    const repo = makeRepo()
    writeFileSync(join(repo, "a.ts"), "export const a = 2\n")
    expect(await loadFileContent(repo, "a.ts")).toEqual({ kind: "code", text: "export const a = 2\n" })
  })

  test("ignoreWhitespace drops a whitespace-only file from the combined diff and keeps real edits", async () => {
    const repo = makeRepo()
    writeFileSync(join(repo, "b.ts"), "if (x) {\n  y()\n}\n")
    execFileSync("git", ["add", "b.ts"], { cwd: repo })
    execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "-m", "b"], { cwd: repo })
    writeFileSync(join(repo, "a.ts"), "export const a = 2\n")
    writeFileSync(join(repo, "b.ts"), "if (x) {\n    y()\n}\n")
    const all = expectKind(await loadPreviewData(repo, "."), "diff")
    const quiet = expectKind(await loadPreviewData(repo, ".", undefined, { ignoreWhitespace: true }), "diff")
    expect(all.text).toContain("diff --git a/b.ts b/b.ts")
    expect(quiet.text).not.toContain("b.ts")
    expect(quiet.text).toContain("+export const a = 2")
  })

  test("a clean file previews as its content", async () => {
    const repo = makeRepo()
    const data = await loadPreviewData(repo, "a.ts")
    expect(data).toEqual({ kind: "code", text: "export const a = 1\n" })
  })

  test("an image file previews as a binary card with its byte size", async () => {
    const repo = makeRepo()
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01])
    writeFileSync(join(repo, "shot.png"), bytes)
    const data = await loadPreviewData(repo, "shot.png")
    expect(data).toEqual({ kind: "binary", image: true, sizeBytes: bytes.length })
  })

  test("a non-image file with null bytes previews as a non-image binary card", async () => {
    const repo = makeRepo()
    writeFileSync(join(repo, "blob.dat"), Buffer.from("abc\u0000def"))
    const data = await loadPreviewData(repo, "blob.dat")
    expect(data).toMatchObject({ kind: "binary", image: false })
  })

  test("a combined pathspec with no changes reports empty, never a blank code view", async () => {
    const repo = makeRepo()
    expect(await loadPreviewData(repo, "src/")).toEqual({ kind: "empty" })
    expect(await loadPreviewData(repo, ".")).toEqual({ kind: "empty" })
  })

  test("a combined diff of uncommitted work includes untracked files, not ignored ones", async () => {
    const repo = makeRepo()
    writeFileSync(join(repo, ".gitignore"), "build.log\n")
    writeFileSync(join(repo, "NOTES.md"), "restart path audit\n")
    writeFileSync(join(repo, "build.log"), "noise\n")
    const data = expectKind(await loadPreviewData(repo, "."), "diff")
    expect(data.text).toContain("+++ b/NOTES.md")
    expect(data.text).toContain("+restart path audit")
    expect(data.text).toContain("+++ b/.gitignore")
    expect(data.text).not.toContain("build.log\n+noise")
    expect(await loadPreviewData(repo, "src/")).toEqual({ kind: "empty" })
  })

  test("a combined diff lists a huge untracked file without its contents, and every file past the budget too", async () => {
    const repo = makeRepo()
    writeFileSync(join(repo, "huge.json"), `${"x".repeat(1024)}\n`.repeat(1024))
    for (const n of [1, 2, 3]) writeFileSync(join(repo, `part${n}.txt`), `${"y".repeat(1023)}\n`.repeat(400))
    const data = expectKind(await loadPreviewData(repo, "."), "diff")
    const files = unifiedDiffFiles(data.text)
    expect(files.map((f) => f.path)).toEqual(["huge.json", "part1.txt", "part2.txt", "part3.txt"])
    expect(files.map((f) => f.note?.kind ?? "text")).toEqual(["large", "text", "text", "large"])
    expect(data.text.length).toBeLessThan(1024 * 1024)
  })
})

describe("isCombinedPathspec", () => {
  test("only the whole worktree and trailing-slash directories span files", () => {
    expect(isCombinedPathspec(".")).toBe(true)
    expect(isCombinedPathspec("src/")).toBe(true)
    expect(isCombinedPathspec("a/b/")).toBe(true)
    expect(isCombinedPathspec("src/a.ts")).toBe(false)
    expect(isCombinedPathspec("a.ts")).toBe(false)
  })
})

describe("unifiedDiffFiles", () => {
  const TWO_FILES = [
    "diff --git a/src/auth.ts b/src/auth.ts",
    "index eb7d33f..1e391ec 100644",
    "--- a/src/auth.ts",
    "+++ b/src/auth.ts",
    "@@ -1,3 +1,3 @@",
    "-export function login(user: string) {",
    "+export function login(user: string, token: string) {",
    " }",
    "diff --git a/src/session.ts b/src/session.ts",
    "index 3572d91..708d773 100644",
    "--- a/src/session.ts",
    "+++ b/src/session.ts",
    "@@ -1 +1,2 @@",
    "-export const TTL = 900",
    "+export const TTL = 1800",
    "+export const IDLE = 300",
    "",
  ].join("\n")

  test("splits on the git header and keeps each patch parseable on its own", () => {
    const files = unifiedDiffFiles(TWO_FILES)
    expect(files.map((f) => f.path)).toEqual(["src/auth.ts", "src/session.ts"])
    expect(files[0]?.text).toContain("@@ -1,3 +1,3 @@")
    expect(files[0]?.text.startsWith("diff --git a/src/auth.ts")).toBe(true)
    expect(files[1]?.text).not.toContain("login")
  })

  test("counts only the rows a hunk body draws — not the ---/+++ preamble", () => {
    const files = unifiedDiffFiles(TWO_FILES)
    expect(files[0]?.lines).toBe(3)
    expect(files[1]?.lines).toBe(3)
  })

  test("a single-file diff comes back as one entry, and empty text as none", () => {
    expect(unifiedDiffFiles("").length).toBe(0)
    const one = unifiedDiffFiles(TWO_FILES.split("diff --git a/src/session.ts")[0] ?? "")
    expect(one.length).toBe(1)
  })
})

describe("binary detection helpers", () => {
  test("isImagePath keys off the extension, case-insensitively", () => {
    expect(isImagePath("a/b/shot.PNG")).toBe(true)
    expect(isImagePath("photo.jpeg")).toBe(true)
    expect(isImagePath("doc.pdf")).toBe(false)
    expect(isImagePath("src/a.ts")).toBe(false)
  })
})

describe("hunklessPatchNote", () => {
  test("a patch with hunks is not a note — it renders as a diff", () => {
    expect(hunklessPatchNote(TWO_FILE_SAMPLE)).toBeNull()
  })

  test("a mode change that also has hunks stays a diff", () => {
    const patch = [
      "diff --git a/src/run.sh b/src/run.sh",
      "old mode 100644",
      "new mode 100755",
      "index 1234567..89abcde",
      "--- a/src/run.sh",
      "+++ b/src/run.sh",
      "@@ -1,2 +1,2 @@",
      " #!/bin/sh",
      "-echo hi",
      "+echo bye",
      "",
    ].join("\n")
    expect(hunklessPatchNote(patch)).toBeNull()
  })
})

const TWO_FILE_SAMPLE = [
  "diff --git a/a.ts b/a.ts",
  "--- a/a.ts",
  "+++ b/a.ts",
  "@@ -1 +1 @@",
  "-old",
  "+new",
  "",
].join("\n")

describe("unifiedDiffFiles labels and hunk-less sections", () => {
  test("a C-quoted non-ASCII path is decoded to the b-side alone", () => {
    const patch = [
      'diff --git "a/src/notes \\344\\270\\255\\346\\226\\207.md" "b/src/notes \\344\\270\\255\\346\\226\\207.md"',
      "index 9c59e24..ea18402 100644",
      '--- "a/src/notes \\344\\270\\255\\346\\226\\207.md"\t',
      '+++ "b/src/notes \\344\\270\\255\\346\\226\\207.md"\t',
      "@@ -1 +1,2 @@",
      " first",
      "+second",
      "",
    ].join("\n")
    expect(unifiedDiffFiles(patch).map((f) => f.path)).toEqual(["src/notes 中文.md"])
  })

  test("a path containing a space keeps its space", () => {
    const patch = [
      "diff --git a/src/a b.txt b/src/a b.txt",
      "index 587be6b..b77b4eb 100644",
      "--- a/src/a b.txt\t",
      "+++ b/src/a b.txt\t",
      "@@ -1 +1,2 @@",
      " x",
      "+y",
      "",
    ].join("\n")
    expect(unifiedDiffFiles(patch).map((f) => f.path)).toEqual(["src/a b.txt"])
  })

  test("a deletion is labelled by its own path, not /dev/null", () => {
    const patch = [
      "diff --git a/src/obsolete.txt b/src/obsolete.txt",
      "deleted file mode 100644",
      "--- a/src/obsolete.txt",
      "+++ /dev/null",
      "@@ -1 +0,0 @@",
      "-delete me",
      "",
    ].join("\n")
    expect(unifiedDiffFiles(patch).map((f) => f.path)).toEqual(["src/obsolete.txt"])
  })

  test("a rename's section is labelled by the NEW path", () => {
    const patch = [
      "diff --git a/src/legacy.txt b/src/renamed-core.txt",
      "similarity index 94%",
      "rename from src/legacy.txt",
      "rename to src/renamed-core.txt",
      "--- a/src/legacy.txt",
      "+++ b/src/renamed-core.txt",
      "@@ -1 +1 @@",
      "-line 5",
      "+line 5 RENAMED",
      "",
    ].join("\n")
    expect(unifiedDiffFiles(patch).map((f) => f.path)).toEqual(["src/renamed-core.txt"])
  })

  test("hunk-less sections carry a note so no section renders over zero rows", () => {
    const patch = [
      "diff --git a/assets/bundle.zip b/assets/bundle.zip",
      "index eda69c0..8dd93b0 100644",
      "Binary files a/assets/bundle.zip and b/assets/bundle.zip differ",
      "diff --git a/src/run.sh b/src/run.sh",
      "old mode 100644",
      "new mode 100755",
      "",
    ].join("\n")
    const files = unifiedDiffFiles(patch)
    expect(files.map((f) => f.path)).toEqual(["assets/bundle.zip", "src/run.sh"])
    expect(files.map((f) => f.lines)).toEqual([0, 0])
    expect(files[0]?.note).toEqual({ kind: "binary" })
    expect(files[1]?.note).toEqual({ kind: "mode", from: "100644", to: "100755" })
  })
})

describe("loadPreviewData — failures and hunk-less patches are never 'no changes'", () => {
  function commit(repo: string, message: string): void {
    execFileSync("git", ["add", "-A"], { cwd: repo })
    execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "-m", message], { cwd: repo })
  }

  test("a renamed file's diff shows the rename, not the whole file as added", async () => {
    const repo = makeRepo()
    const sixty = (edited: boolean): string =>
      `${Array.from({ length: 60 }, (_, i) => (edited && i === 4 ? "line 5 EDITED" : `line ${i + 1}`)).join("\n")}\n`
    writeFileSync(join(repo, "legacy.txt"), sixty(false))
    commit(repo, "base")
    execFileSync("git", ["mv", "legacy.txt", "renamed.txt"], { cwd: repo })
    writeFileSync(join(repo, "renamed.txt"), sixty(true))
    commit(repo, "rename")

    const data = expectKind(await loadPreviewData(repo, "renamed.txt", { base: "HEAD~1" }), "diff")
    expect(data.text).toContain("rename from legacy.txt")
    expect(data.text).toContain("rename to renamed.txt")
    expect(data.origPath).toBe("legacy.txt")
    const added = data.text.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).length
    const removed = data.text.split("\n").filter((l) => l.startsWith("-") && !l.startsWith("---")).length
    expect([added, removed]).toEqual([1, 1])
  })

  test("an ordinary added file is still a plain add, not mislabelled a rename", async () => {
    const repo = makeRepo()
    writeFileSync(join(repo, "fresh.ts"), "export const fresh = 1\n")
    commit(repo, "add")
    const data = expectKind(await loadPreviewData(repo, "fresh.ts", { base: "HEAD~1" }), "diff")
    expect(data.text).toContain("new file mode")
    expect(data.origPath).toBeUndefined()
  })

  test("a changed binary renders a stated card, never a blank pane", async () => {
    const repo = makeRepo()
    writeFileSync(join(repo, "bundle.zip"), Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x01]))
    commit(repo, "base")
    writeFileSync(join(repo, "bundle.zip"), Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x02, 0x03]))
    commit(repo, "change")
    const data = expectKind(await loadPreviewData(repo, "bundle.zip", { base: "HEAD~1" }), "patch-note")
    expect(data.note).toEqual({ kind: "binary" })
    expect(data.sizeBytes).toBe(7)
  })

  test("a mode-only change names both modes instead of rendering nothing", async () => {
    const repo = makeRepo()
    writeFileSync(join(repo, "run.sh"), "#!/bin/sh\necho hi\n")
    commit(repo, "base")
    execFileSync("chmod", ["+x", join(repo, "run.sh")])
    commit(repo, "chmod")
    const data = expectKind(await loadPreviewData(repo, "run.sh", { base: "HEAD~1" }), "patch-note")
    expect(data.note).toEqual({ kind: "mode", from: "100644", to: "100755" })
  })

  test("an unresolvable base is an error carrying git's own stderr — for a file", async () => {
    const repo = makeRepo()
    const data = expectKind(await loadPreviewData(repo, "a.ts", { base: "origin/gone" }), "error")
    expect(data.message).toMatch(/origin\/gone/)
    expect(data.message).not.toContain("export const a = 1")
  })

  test("an unresolvable base is an error — for a directory, not 'no changes'", async () => {
    const repo = makeRepo()
    const data = expectKind(await loadPreviewData(repo, ".", { base: "origin/gone" }), "error")
    expect(data.message).toMatch(/origin\/gone/)
  })

  test("the whole task against its base holds commits, uncommitted edits and untracked files", async () => {
    const repo = makeRepo()
    writeFileSync(join(repo, "committed.ts"), "export const committed = 1\n")
    commit(repo, "work")
    writeFileSync(join(repo, "a.ts"), "export const a = 2\n")
    writeFileSync(join(repo, "untracked.ts"), "export const untracked = 1\n")

    const task = expectKind(await loadPreviewData(repo, ".", { base: "HEAD~1", working: true }), "diff")
    expect(unifiedDiffFiles(task.text).map((f) => f.path)).toEqual(["a.ts", "committed.ts", "untracked.ts"])
    const branch = expectKind(await loadPreviewData(repo, ".", { base: "HEAD~1" }), "diff")
    expect(unifiedDiffFiles(branch.text).map((f) => f.path)).toEqual(["committed.ts"])
  })
})

test("a preview outside any git repo still shows the file, not a git error", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rove-preview-norepo-"))
  writeFileSync(join(dir, "note.txt"), "FIRST CONTENT\n")
  const data = expectKind(await loadPreviewData(dir, "note.txt"), "code")
  expect(data.text).toContain("FIRST CONTENT")
})

describe("large and odd worktrees", () => {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd })

  test("every new file is in the combined diff, past the number whose text is read", async () => {
    const repo = makeRepo()
    for (let i = 0; i < 230; i++) writeFileSync(join(repo, `new-${i}.ts`), "x\n")
    const files = unifiedDiffFiles(expectKind(await loadPreviewData(repo, "."), "diff").text)
    expect(files).toHaveLength(230)
    expect(files.filter((f) => f.note?.kind === "unlisted")).toHaveLength(30)
  })

  test("a large text file is called large, with its line counts, and a binary one stays binary", async () => {
    const repo = makeRepo()
    const text = (word: string) => `${word.repeat(30)}\n`.repeat(10_000)
    writeFileSync(join(repo, "wide file.ts"), text("aa"))
    writeFileSync(join(repo, "blob.dat"), "\u0000a")
    git(repo, "add", ".")
    git(repo, "commit", "-qm", "wide")
    writeFileSync(join(repo, "wide file.ts"), text("bbb"))
    writeFileSync(join(repo, "blob.dat"), "\u0000b")
    const files = unifiedDiffFiles(expectKind(await loadPreviewData(repo, "."), "diff").text)
    expect(files.map((f) => [f.path, f.note])).toEqual([
      ["blob.dat", { kind: "binary" }],
      ["wide file.ts", { kind: "large", added: 10_000, deleted: 10_000 }],
    ])
  })

  test("a repo with no commits shows its files as added", async () => {
    const repo = mkdtempSync(join(tmpdir(), "rove-unborn-"))
    git(repo, "init", "-q")
    writeFileSync(join(repo, "staged.ts"), "one\n")
    git(repo, "add", "staged.ts")
    writeFileSync(join(repo, "loose.ts"), "two\n")
    const files = unifiedDiffFiles(expectKind(await loadPreviewData(repo, "."), "diff").text)
    expect(files.map((f) => f.path)).toEqual(["staged.ts", "loose.ts"])
  })

  test("a nested repository is named as one, in the combined diff and opened by itself", async () => {
    const repo = makeRepo()
    const nested = join(repo, "nested")
    git(repo, "init", "-q", "nested")
    writeFileSync(join(nested, "a.ts"), "x\n")
    git(nested, "add", ".")
    git(nested, "commit", "-qm", "n")
    for (const path of [".", "nested/"]) {
      const files = unifiedDiffFiles(expectKind(await loadPreviewData(repo, path), "diff").text)
      expect(files.map((f) => [f.path, f.note?.kind])).toEqual([["nested", "repo"]])
    }
    git(repo, "-c", "advice.addEmbeddedRepo=false", "add", "nested")
    expect(await loadFileContent(repo, "nested")).toMatchObject({ kind: "patch-note", note: { kind: "repo" } })
  })

  test("a removed line that starts with two dashes is a row, not a file name", () => {
    const patch = "diff --git a/q.sql b/q.sql\n--- a/q.sql\n+++ b/q.sql\n@@ -1,2 +1 @@\n--- old note\n select 1\n"
    expect(unifiedDiffFiles(patch)).toMatchObject([{ path: "q.sql", lines: 2 }])
  })
})

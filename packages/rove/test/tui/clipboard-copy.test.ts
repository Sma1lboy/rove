import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, describe, expect, test } from "vitest"
import { pipeToClipboardCommand } from "../../src/tui/lib/clipboard-copy"

const dir = mkdtempSync(join(tmpdir(), "rove-clipboard-"))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe("pipeToClipboardCommand", () => {
  test("a command that accepts the text reports success, and gets all of it", async () => {
    const out = join(dir, "sink.txt")
    const text = "feat/some-branch\nwith a second line"
    const shellPath = out.replaceAll("\\", "/")
    expect(await pipeToClipboardCommand(text, ["sh", "-c", `cat > '${shellPath}'`])).toBe(true)
    expect(readFileSync(out, "utf8")).toBe(text)
  })

  test("a command that is not installed reports failure instead of throwing", async () => {
    expect(await pipeToClipboardCommand("x", ["rove-no-such-clipboard-binary"])).toBe(false)
  })

  test("a shell that cannot find the binary exits 127 — the headless-Linux case", async () => {
    expect(await pipeToClipboardCommand("x", ["sh", "-c", "rove-no-such-clipboard-binary"])).toBe(false)
  })

  test("a command that runs and fails reports failure — the xclip-without-DISPLAY case", async () => {
    expect(await pipeToClipboardCommand("x", ["sh", "-c", "exit 3"])).toBe(false)
  })

  test("no clipboard command on this platform is a refusal, not a throw", async () => {
    expect(await pipeToClipboardCommand("x", null)).toBe(false)
  })
})

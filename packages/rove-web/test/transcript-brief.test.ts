import { expect, test } from "bun:test"
import { EMPTY, addPage, briefCommand, toolBrief } from "../src/transcript/transcript-data.ts"

test("a command reads as its point: no leading cd or env, a heredoc counted, long paths by their tails", () => {
  expect(briefCommand("cd /Users/me/code/rove-6f7d/packages/rove && git status -sb | head -15")).toBe(
    "git status -sb | head -15",
  )
  expect(briefCommand("CI=1 FORCE_COLOR=0 bun run test")).toBe("bun run test")
  expect(briefCommand("python3 - <<'EOF'\nprint(1)\nprint(2)\nEOF")).toBe("python3 - (2 lines)")
  expect(briefCommand("cat /private/tmp/claude-501/-Users-me-code-rove/tasks/b2iglo46x.output")).toBe(
    "cat …/-Users-me-code-rove/tasks/b2iglo46x.output",
  )
  expect(briefCommand("npm test -- login")).toBe("npm test -- login")
})

test("a shortened call keeps its whole argument for the fold; one that fits has none", () => {
  const long = "cd /Users/me/code/rove && bun run lint"
  expect(toolBrief({ command: long })).toEqual({ summary: "bun run lint", full: long })
  expect(toolBrief({ command: "bun run lint" })).toEqual({ summary: "bun run lint" })
  expect(
    toolBrief({ file_path: "/Users/me/code/rove-6f7d70abd71c/kakapo/packages/rove-web/src/app.tsx" }).summary,
  ).toBe("…/rove-web/src/app.tsx")
})

test("a message that is one tagged block is a system notice with its status and summary, not something the user said", () => {
  const xml =
    '<task-notification>\n<task-id>b2</task-id>\n<status>completed</status>\n<summary>Background command "Upload" completed (exit code 0)</summary>\n</task-notification>'
  const t = addPage(
    EMPTY,
    [
      { role: "user", timestamp: "2026-01-01T00:00:00Z", blocks: [{ type: "text", text: xml }] },
      { role: "user", timestamp: "2026-01-01T00:00:01Z", blocks: [{ type: "text", text: "is <b>this</b> ok?" }] },
    ],
    0,
  )
  expect(t.entries[0]).toMatchObject({
    role: "system",
    text: 'Background command "Upload" completed (exit code 0)',
    notice: { kind: "task notification", status: "completed" },
  })
  expect(t.entries[0]?.notice?.details).toContain("task-id: b2")
  expect(t.entries[1]).toMatchObject({ role: "user", text: "is <b>this</b> ok?" })
  expect(t.entries[1]?.notice).toBeUndefined()
})

test("a tool's screenshot belongs to its call, not to a user bubble; a pasted image stays with what the user said", () => {
  const t = addPage(
    EMPTY,
    [
      {
        role: "user",
        blocks: [
          { type: "text", text: "look" },
          { type: "image", path: "/a/paste.png" },
        ],
      },
      { role: "assistant", blocks: [{ type: "tool_call", callId: "c1", name: "Screenshot", input: {} }] },
      {
        role: "user",
        blocks: [
          { type: "tool_result", callId: "c1", output: [] },
          { type: "image", path: "/a/shot.png", callId: "c1" },
        ],
      },
    ],
    0,
  )
  expect(t.entries.map((e) => [e.role, e.images ?? []])).toEqual([
    ["user", ["/a/paste.png"]],
    ["assistant", []],
  ])
  expect(t.toolImages.get("c1")).toEqual(["/a/shot.png"])
})

test("Codex's exec call reads as the shell commands its script runs, not as the script", () => {
  expect(toolBrief('text(await tools.exec_command({cmd:"cat SOUL.md MEMORY.md",max_output_tokens:2500}))\n')).toEqual({
    summary: "cat SOUL.md MEMORY.md",
  })
  expect(
    toolBrief(
      'await Promise.all([tools.exec_command({cmd:"cat SOUL.md"}),tools.exec_command({cmd:"rg -n \\"a\\" x.md"})])',
    ),
  ).toEqual({ summary: "cat SOUL.md", full: 'cat SOUL.md\nrg -n "a" x.md' })
  expect(toolBrief('await tools.apply_patch("*** Begin Patch")').summary).toBe("apply_patch")
})

test("never names a bare flag or number as what an unknown tool did", () => {
  expect(toolBrief({ Bypass: "true", Wait: "5000", Note: "look here" })).toEqual({ summary: "look here" })
  expect(toolBrief({ Bypass: "true", Wait: "5000" })).toEqual({ summary: "" })
})

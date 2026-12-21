import { expect, test } from "bun:test"
import { parseJsonl } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history-parse.ts"
import { renderToStaticMarkup } from "react-dom/server"
import { locale } from "../src/i18n/index.ts"
import { ownFileBrief, wroteSoul } from "../src/mods/rove-api-brief.ts"
import { EMPTY, addPage } from "../src/transcript/transcript-data.ts"
import { ToolRow } from "../src/transcript/transcript-parts.tsx"

const HOME = "/Users/someone/.rove/bots/desk"
const SOUL = "# Who I am\n\nI am Desk.\n\n## What I am for\n\n- I keep track of what waits on the owner."
const call = (id: string, name: string, input: unknown) =>
  JSON.stringify({
    type: "assistant",
    message: { role: "assistant", content: [{ type: "tool_use", id, name, input }] },
  })
const result = (id: string, content: string) =>
  JSON.stringify({
    type: "user",
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content }] },
  })
const rowsOf = (raw: string[]) => {
  const tx = addPage(EMPTY, parseJsonl(raw.join("\n"), "s"), 0)
  return tx.entries
    .flatMap((entry) => entry.tools)
    .map((tool) =>
      renderToStaticMarkup(<ToolRow tool={tool} failed={false} output={tx.outputs.get(tool.callId)} show={{}} />),
    )
}

test("the line for a bot writing its purpose opens to the words it wrote, not to a path on this computer", () => {
  const prev = locale.get()
  try {
    locale.set("en")
    const [wrote, changed, memory, long] = rowsOf([
      call("w", "Write", { file_path: `${HOME}/SOUL.md`, content: SOUL }),
      result("w", "ok"),
      call("e", "Edit", { file_path: `${HOME}/SOUL.md`, old_string: "- old", new_string: "- I never push." }),
      result("e", "ok"),
      call("m", "Write", { file_path: `${HOME}/MEMORY.md`, content: "The owner likes tea." }),
      result("m", "ok"),
      call("l", "Write", { file_path: `${HOME}/SOUL.md`, content: `${"word ".repeat(900)}the very end` }),
      result("l", "ok"),
    ])
    expect(wrote).toContain(">Purpose<")
    expect(wrote).toContain("open to read what it wrote")
    expect(wrote).not.toContain("not the whole file")
    expect(changed).toContain("changed in part, open to read what changed")
    expect(changed).toContain(
      "Only what this change wrote, not the whole file. The whole file is under SOUL.md in the Bot panel.",
    )
    expect(long).not.toContain("the very end")
    expect(long).toContain("Only the first part is shown. The whole file is under SOUL.md in the Bot panel.")
    expect(wrote).toContain("I keep track of what waits on the owner.")
    expect(wrote).not.toContain("/Users/someone")
    expect(changed).toContain("I never push.")
    expect(changed).not.toContain("- old")
    expect(memory).toContain("Remembered")
    expect(memory).not.toContain("likes tea")
  } finally {
    locale.set(prev)
  }
})

test("only a finished write of the bot's own purpose stands outside the fold of tool calls", () => {
  const soul = { name: "Write", callId: "w", input: { file_path: `${HOME}/SOUL.md`, content: SOUL } }
  expect(wroteSoul(soul)).toBe(true)
  expect(wroteSoul({ ...soul, input: { file_path: `${HOME}/MEMORY.md`, content: "x" } })).toBe(false)
  expect(wroteSoul({ ...soul, input: { file_path: "/Users/someone/code/SOUL.md", content: "x" } })).toBe(false)
  expect(wroteSoul({ ...soul, name: "Read" })).toBe(false)
  expect(ownFileBrief(soul, true)?.full).toBeUndefined()
  expect(wroteSoul(soul, true)).toBe(false)
})

test("a write of the bot's purpose that failed says it was not saved, and never shows the words as written", () => {
  const prev = locale.get()
  try {
    locale.set("en")
    const tool = { name: "Write", callId: "w", summary: "", input: { file_path: `${HOME}/SOUL.md`, content: SOUL } }
    const row = renderToStaticMarkup(<ToolRow tool={tool} failed={true} output="EACCES" show={{}} />)
    expect(row).toContain(">Purpose<")
    expect(row).toContain("not saved")
    expect(row).not.toContain("open to read")
    expect(row).not.toContain("I keep track of what waits")
    expect(row).not.toContain("/Users/someone")
  } finally {
    locale.set(prev)
  }
})

test("a file the bot opened for a window that has no side panel says it was not shown", () => {
  const prev = locale.get()
  try {
    locale.set("en")
    const show = "rove api panel-show --view files --path SOUL.md"
    const [unseen, seen] = rowsOf([
      call("a", "Bash", { command: show }),
      result("a", '{"shown":0,"remembered":1,"viewers":[]}'),
      call("b", "Bash", { command: show }),
      result("b", '{"shown":1,"remembered":1,"viewers":[]}'),
    ])
    expect(unseen).toContain("Opening SOUL.md")
    expect(unseen).toContain("not shown here")
    expect(seen).toContain("Opening SOUL.md")
    expect(seen).not.toContain("not shown")
  } finally {
    locale.set(prev)
  }
})

import { expect, test } from "bun:test"
import { liveToolBrief, ownFileBrief, roveApiBrief } from "../src/mods/rove-api-brief.ts"

const titles = (id: string) => (id === "T1" ? "bot2" : undefined)
const brief = (command: string) => roveApiBrief({ command }, titles)

test("a rove api call reads as what it does, with the session's title and the message behind it", () => {
  expect(brief('rove api send --task-id T1 --tab tab-1 --prompt "hi there"')).toEqual({
    summary: "Messaging bot2",
    full: "hi there",
  })
  expect(brief("cd /x && rove api send --task-id T1 --prompt-file - <<'EOF'\nline one\nline two\nEOF")).toEqual({
    summary: "Messaging bot2",
    full: "line one\nline two",
  })
  expect(brief("/Users/me/.bun/bin/rove api panel-show --view browser --url https://a.dev")?.summary).toBe(
    "Opening https://a.dev in the browser panel",
  )
  expect(brief("rove api send --task-id T9 --prompt x")?.summary).toBe("Messaging a session")
  expect(brief("rove api add --repo /r --count 3 --prompt-file b.md")?.summary).toBe("Starting 3 sessions side by side")
  expect(brief('rove api bot-create --name "Morning Scout" --id scout --soul-file drafts/scout.md --gate g-3')).toEqual(
    {
      summary: "Creating the bot Morning Scout",
      bot: { name: "Morning Scout", id: "scout" },
    },
  )
  expect(brief("rove api schema")).toBeNull()
  expect(brief("ls -la")).toBeNull()
})

test("a bot writing its own soul or memory reads as that, and nothing else does", () => {
  const edit = (file_path: string, name = "Edit") => ({ name, callId: "c1", input: { file_path } })
  expect(ownFileBrief(edit("/Users/x/.rove/bots/alfred/SOUL.md"), true)?.name).toBe("Purpose")
  expect(ownFileBrief(edit("/Users/x/.rove/bots/alfred/MEMORY.md", "Write"), false)?.summary).toBe("Remembered")
  expect(ownFileBrief(edit("/Users/x/.rove/bots/alfred/SOUL.md", "Read"), true)).toBeNull()
  expect(ownFileBrief(edit("/Users/x/code/app/SOUL.md"), true)).toBeNull()
  expect(ownFileBrief(edit("/Users/x/.rove/bots/alfred/memory/trip.md"), true)).toBeNull()
})

test("live headless tool labels resolve rove api and own-file actions to plain words", () => {
  expect(liveToolBrief('Bash rove api send --task-id T1 --prompt "hi"', titles)).toBe("Messaging bot2")
  expect(liveToolBrief("Edit /Users/x/.rove/bots/alfred/SOUL.md", titles)).toMatch(/what it is for/i)
  expect(liveToolBrief("Read /Users/x/code/app/README.md", titles)).toBeNull()
})

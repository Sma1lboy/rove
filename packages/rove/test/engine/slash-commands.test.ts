import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { claudeSlashCommands } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/slash-commands.ts"
import { slashCommands } from "@sma1lboy/rove-core/engine/core/slash-commands.ts"
import { afterEach, beforeEach, expect, test } from "vitest"

let root: string
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "rove-slash-"))
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

const put = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  fs.writeFileSync(path.join(root, file), text)
}

test("Claude's list is its built-ins, then the project's commands and skills, then the user's, the first of a name winning", () => {
  put("work/.claude/commands/ship.md", '---\ndescription: "Ship it"\n---\nbody')
  put("work/.claude/commands/git/sync.md", "no front matter")
  put("work/.claude/skills/polish/SKILL.md", "---\nname: polish\ndescription: Trim the copy\n---\n")
  put("work/.claude/skills/empty/notes.txt", "not a skill")
  put("config/commands/ship.md", "---\ndescription: the user's own\n---\n")
  put("config/skills/unslop/SKILL.md", "---\nname: unslop\ndescription: Strip tells\n---\n")
  const found = claudeSlashCommands({ cwd: path.join(root, "work"), configDir: path.join(root, "config") })
  expect(found.filter((command) => command.source !== "builtin")).toEqual([
    { name: "git:sync", source: "project" },
    { name: "ship", source: "project", description: "Ship it" },
    { name: "polish", source: "project", description: "Trim the copy" },
    { name: "unslop", source: "user", description: "Strip tells" },
  ])
  expect(found[0]).toEqual({ name: "clear", source: "builtin" })
})

test("an engine with no lister has no commands", () => {
  expect(slashCommands("codex", {})).toEqual([])
  expect(slashCommands(undefined, {})).toEqual([])
})

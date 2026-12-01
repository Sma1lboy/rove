import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = join(__dirname, "../../src/tui-react")
const DIALOG_FILES = [
  ...readdirSync(join(ROOT, "component")).filter((f) => /dialog|composer/.test(f) && f.endsWith(".tsx")),
  ...readdirSync(join(ROOT, "component/new-task-dialog")).map((f) => `new-task-dialog/${f}`),
].filter((f) => f.endsWith(".tsx") && !f.endsWith("/picker-list.tsx"))

const CURSOR_LISTS = new Set(["field-notes-dialog.tsx"])

describe("dialog choose-one grammar", () => {
  it.each(DIALOG_FILES.filter((f) => !CURSOR_LISTS.has(f)))("%s renders no hand-rolled ▸ selector", (file) => {
    const src = readFileSync(join(ROOT, "component", file), "utf8")
    expect(src.includes('"▸ " : "  "'), `${file}: use <ChipRow> for a choose-one field`).toBe(false)
  })
})

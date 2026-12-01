import { readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url))
const read = (path: string) => readFileSync(join(ROOT, path), "utf8")

const STALE_CLAIMS: Array<[path: string, phrases: string[]]> = [
  [
    "packages/rove-landing/index.html",
    [
      "persistent tmux sessions",
      "tmux session",
      "Close your laptop",
      "close the laptop",
      "合上笔记本",
      "需要 Bun ≥ 1.3.11、tmux",
    ],
  ],
  ["packages/rove-harness/README.md", ["rove-sandbox tmux socket"]],
  [".claude/skills/release/SKILL.md", ["needs tmux", "apt-installed tmux"]],
  ["packages/branding/marketing/brand.meta.yaml", ["git worktrees, tmux sessions", "persistent tmux sessions"]],
  ["docs/design/tasks.md", ["inside a tmux pane/embedded terminal"]],
  ["docs/design/dispatcher.md", ["send` pastes via tmux"]],
  ["docs/design/daemon.md", ["never tears down tmux sessions"]],
  ["docs/design/remote-projects.md", ["phases 1–6 done"]],
]

describe("active product copy", () => {
  test.each(STALE_CLAIMS)("%s makes no retired claim", (path, phrases) => {
    const source = read(path)
    expect(phrases.filter((stale) => source.includes(stale))).toEqual([])
  })

  test.each(["README.md", "docs/TUI.md"])("%s does not publish pre-Rove terminal recordings", (page) => {
    const source = read(page)
    expect(["inbox.png", "new-session-dialog.png"].filter((asset) => source.includes(`assets/${asset}`))).toEqual([])
  })

  test("the landing page does not publish the pre-Rove quicklook recording", () => {
    const landing = read("packages/rove-landing/index.html")
    expect(landing).not.toContain("assets/quicklook.mp4")
    expect(landing).not.toContain("assets/quicklook-poster.jpg")
  })
})

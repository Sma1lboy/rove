import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { sameClaudeModel } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/resume-changes.ts"
import { lostByStopping } from "@sma1lboy/rove-core/engine/screen/lost-by-stopping.ts"
import type { EngineTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const RULE = "─".repeat(60)
const MODEL = "claude/claude-haiku-5-5"
const BYPASS = "⏵⏵ bypass permissions on (shift+tab to cycle)"
const tab = { id: "tab-1", kind: "engine", title: null, ordinal: 1, sessionId: "s1", spawned: true } as EngineTab
let home: string

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "rove-lost-")))
  vi.stubEnv("ROVE_HOME_DIR", home)
  vi.stubEnv("CLAUDE_CONFIG_DIR", join(home, ".claude"))
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

interface Shape {
  readonly typed?: string
  readonly footer?: string
  readonly screen?: string
  readonly after?: readonly string[]
  readonly model?: string
  readonly used?: string
}

function check({ typed = "", footer = BYPASS, screen, after = [], model = "haiku", used = MODEL }: Shape) {
  const project = join(home, ".claude/projects", home.replace(/[^a-zA-Z0-9]/g, "-"))
  mkdirSync(project, { recursive: true })
  const record = (value: object) => JSON.stringify({ sessionId: "s1", ...value })
  const lines = [
    record({ type: "permission-mode", permissionMode: "bypassPermissions" }),
    record({ type: "user", message: { role: "user", content: "hi, what does <command-name>/model do?" } }),
    record({ type: "assistant", message: { role: "assistant", model: used, content: [{ type: "text", text: "ok" }] } }),
    ...after.map((content) => record({ type: "user", message: { role: "user", content } })),
  ]
  writeFileSync(join(project, "s1.jsonl"), `${lines.join("\n")}\n`)
  const shown = screen ?? ["⏺ ok", "", RULE, `❯ ${typed}`, RULE, `  ${footer}`].join("\r\n")
  const rpc = {
    request: async () => ({
      alive: true,
      exists: true,
      cols: 80,
      rows: 24,
      data: Buffer.from(shown).toString("base64"),
    }),
  }
  const task = { vendor: "claude", command: "claude", worktreePath: home, ...(model ? { model } : {}) }
  return lostByStopping(rpc as never, "t::tab-1", task as never, tab)
}

it("a session at rest with an empty box, on the model and mode it was started with, loses nothing", async () => {
  expect(await check({})).toBeNull()
})

it.each<[string, Shape, RegExp]>([
  ["text typed but not sent", { typed: "half a thought" }, /input box/],
  ["a screen with no input box", { screen: "loading" }, /input box/],
  ["a mode picked in the session", { footer: "⏸ plan mode on (shift+tab to cycle)" }, /permission mode/],
  [
    "/model",
    { after: ["<command-name>/model</command-name>\n<command-args>sonnet</command-args>"] },
    /inside the session/,
  ],
  ["/effort", { after: ["<command-name>/effort</command-name>"] }, /inside the session/],
  ["another model than its own", { used: "claude-sonnet-5-6" }, /another model/],
  ["no model of its own", { model: "" }, /without a model/],
])("keeps a session with %s", async (_label, shape, why) => {
  expect(await check(shape)).toMatch(why)
})

it("reads a pinned model through gateway prefixes, aliases and dates", () => {
  expect(sameClaudeModel("claude-opus-5-6", "claude/claude-opus-5-6")).toBe(true)
  expect(sameClaudeModel("auto/claude-opus-5-6[1m]", "claude-opus-5-6")).toBe(true)
  expect(sameClaudeModel("opus", "claude-opus-5-6")).toBe(true)
  expect(sameClaudeModel("claude-haiku-4-5", "claude-haiku-4-5-20251001")).toBe(true)
  expect(sameClaudeModel("claude-opus-4", "claude-opus-4-1")).toBe(false)
  expect(sameClaudeModel("sonnet", "claude-opus-5-6")).toBe(false)
})

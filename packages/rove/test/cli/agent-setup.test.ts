import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { ROVE_SKILL_VERSION } from "@sma1lboy/rove-core/lib/node/skill-install.ts"
import { afterEach, beforeEach, expect, it } from "vitest"
import { apiPath, corePath } from "../core-package.ts"

let root: string
let home: string
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "rove-agent-setup-"))
  home = path.join(root, "home")
  fs.mkdirSync(home)
  fs.mkdirSync(path.join(root, "bin"))
  addEngine("claude")
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

const at = (rel: string) => path.join(home, rel)
const has = (rel: string) => fs.existsSync(at(rel))
const read = (rel: string) => fs.readFileSync(at(rel), "utf8")
const put = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(at(rel)), { recursive: true })
  fs.writeFileSync(at(rel), text)
}
const addEngine = (name: string) =>
  fs.writeFileSync(path.join(root, "bin", name), "#!/bin/sh\necho 9.9.9\n", { mode: 0o755 })

function rove<T = null>(body: string, stateHome = home): T {
  const script = `
    import { homedir } from "node:os"
    if (homedir() !== ${JSON.stringify(home)}) throw Error("unsafe home")
    const HOOK_CMD = ${JSON.stringify(apiPath("cli/hook-cmd.ts"))}
    const s = await import(${JSON.stringify(corePath("engine/routing/agent-setup.ts"))})
    const { setUpAgentsAtLaunch } = await import(${JSON.stringify(apiPath("cli/hook-cmd.ts"))})
    const { patchStateFile } = await import(${JSON.stringify(corePath("state/store.ts"))})
    const run = async () => { ${body} }
    console.log(JSON.stringify((await run()) ?? null))
  `
  const bun = spawnSync("sh", ["-c", "command -v bun"], { encoding: "utf8" }).stdout.trim()
  const child = spawnSync(bun, ["-e", script], {
    env: { PATH: `${path.join(root, "bin")}:/usr/bin:/bin`, HOME: home, USERPROFILE: home, ROVE_HOME_DIR: stateHome },
    timeout: 30_000,
    encoding: "utf8",
  })
  expect(child.status, child.stderr).toBe(0)
  return JSON.parse(child.stdout.trim().split("\n").at(-1) ?? "null") as T
}
const start = (stateHome?: string) => rove("await setUpAgentsAtLaunch()", stateHome)
const look = () => rove("await s.keepAgentsSetUp({ refresh: false })")
const state = (engine: string) =>
  rove<{ state: string; unreadable?: boolean; file?: string }>(`return s.agentSetUp(${JSON.stringify(engine)})`)

const SETTINGS = ".claude/settings.json"
const SKILL = ".claude/skills/rove/SKILL.md"

it("puts hooks and skill into an engine at the first start, and into one that is found later", () => {
  start()
  expect(read(SETTINGS)).toContain("hook turn-complete --engine claude")
  expect(read(SKILL)).toContain(`rove-skill-version: ${ROVE_SKILL_VERSION}`)
  expect(state("claude")).toEqual({ state: "in" })
  expect(has(".cursor")).toBe(false)

  addEngine("cursor-agent")
  fs.mkdirSync(at(".cursor"))
  look()
  expect(has(".cursor/skills/rove/SKILL.md")).toBe(true)
})

it("leaves out what the person took out, by hand or in settings, until they ask for it again", () => {
  start()
  fs.rmSync(at(".claude/skills/rove"), { recursive: true })
  put(SETTINGS, '{"model":"opus"}')
  start()
  look()
  expect(read(SETTINGS)).toBe('{"model":"opus"}')
  expect(has(SKILL)).toBe(false)
  expect(state("claude")).toEqual({ state: "out" })

  rove('await s.setUpAgent("claude")')
  expect(state("claude")).toEqual({ state: "in" })
  put(".claude/skills/rove/mine.md", "my note")
  rove('await s.takeAgentOut("claude")')
  start()
  expect(JSON.parse(read(SETTINGS))).toEqual({ model: "opus" })
  expect(has(SKILL)).toBe(false)
  expect(read(".claude/skills/rove/mine.md")).toBe("my note")
})

it("an engine switched off gets nothing", () => {
  rove('patchStateFile({ disabledEngineIds: ["claude"] })')
  start()
  expect(has(".claude")).toBe(false)
})

it("leaves a file it cannot read alone, says so, and goes on once the file is right", () => {
  put(SETTINGS, "{ oops")
  start()
  expect(read(SETTINGS)).toBe("{ oops")
  expect(has(SKILL)).toBe(true)
  expect(state("claude")).toMatchObject({ state: "failed", unreadable: true, file: at(SETTINGS) })
  put(SETTINGS, "{}")
  look()
  expect(state("claude")).toEqual({ state: "in" })
})

it("a Kimi config that is not TOML stays as it is and is reported", () => {
  addEngine("kimi")
  put(".kimi-code/config.toml", "model = = 1\n")
  start()
  expect(read(".kimi-code/config.toml")).toBe("model = = 1\n")
  expect(state("kimi")).toMatchObject({ state: "failed", unreadable: true })
})

it("keeps the order of the person's own settings and the link their settings file is", () => {
  put(
    "dotfiles/claude.json",
    JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: "say done" }] }] }, model: "opus" }),
  )
  fs.mkdirSync(at(".claude"))
  fs.symlinkSync(at("dotfiles/claude.json"), at(SETTINGS))
  start()
  expect(fs.lstatSync(at(SETTINGS)).isSymbolicLink()).toBe(true)
  const doc = JSON.parse(read("dotfiles/claude.json"))
  expect(Object.keys(doc)).toEqual(["hooks", "model"])
  expect(doc.hooks.Stop[0].hooks[0].command).toBe("say done")
  expect(doc.hooks.Stop).toHaveLength(2)
})

it("an update brings an old skill and old hooks up to date, in a linked skill folder too", () => {
  put(".agents/skills/rove/SKILL.md", "<!-- rove-skill-version: 1 -->")
  fs.mkdirSync(at(".claude/skills"), { recursive: true })
  fs.symlinkSync(at(".agents/skills/rove"), at(".claude/skills/rove"))
  put(".config/opencode/plugins/rove-agent-state.js", "// Rove activity hook ROVE_HOOK_VERSION=0\n")
  start()
  expect(fs.lstatSync(at(".claude/skills/rove")).isSymbolicLink()).toBe(true)
  expect(read(".agents/skills/rove/SKILL.md")).toContain(`rove-skill-version: ${ROVE_SKILL_VERSION}`)
  expect(read(".config/opencode/plugins/rove-agent-state.js")).toContain("ROVE_HOOK_VERSION=1")

  rove('await s.takeAgentOut("claude")')
  expect(has(".claude/skills/rove")).toBe(false)
  expect(has(".agents/skills/rove/SKILL.md")).toBe(true)
})

it("turning the Claude plugin off brings Rove's own hooks and skill back", () => {
  start()
  put(SETTINGS, JSON.stringify({ enabledPlugins: { "rove@rove": true } }))
  fs.rmSync(at(".claude/skills/rove"), { recursive: true })
  look()
  expect(state("claude")).toEqual({ state: "none" })
  put(SETTINGS, "{}")
  look()
  expect(state("claude")).toEqual({ state: "in" })
})

it("a Rove on a state folder of its own touches no engine by itself", () => {
  start(path.join(root, "sandbox"))
  expect(has(".claude")).toBe(false)
})

it("taken out of every engine at once, Rove stays out of engines found later too, until one is set up again", () => {
  addEngine("codex")
  put(".config/opencode/opencode.json", "{}")
  start()
  expect(has(".codex/hooks.json")).toBe(true)
  rove('const { runHookSubcommand } = await import(HOOK_CMD); await runHookSubcommand(["cleanup", "--all"])')
  expect([read(SETTINGS), read(".codex/hooks.json")].join()).not.toContain("hook turn-complete")
  expect([has(SKILL), has(".codex/skills/rove/SKILL.md")]).toEqual([false, false])

  addEngine("cursor-agent")
  fs.mkdirSync(at(".cursor"))
  start()
  look()
  expect(has(".cursor/skills/rove")).toBe(false)
  expect(has(SKILL)).toBe(false)
  expect(state("cursor")).toEqual({ state: "out" })

  rove('await s.setUpAgent("claude")')
  look()
  expect(has(SKILL)).toBe(true)
  expect(has(".cursor/skills/rove/SKILL.md")).toBe(true)
  expect(has(".codex/skills/rove/SKILL.md")).toBe(false)
  rove("await s.setUpEveryAgent()")
  expect(has(".codex/skills/rove/SKILL.md")).toBe(true)
})

it("names what it could not take out", () => {
  start()
  put(SETTINGS, `{ oops ${read(SETTINGS)}`)
  expect(rove<string[]>("return s.takeEveryAgentOut()")).toEqual([at(SETTINGS)])
  expect(has(SKILL)).toBe(false)
})

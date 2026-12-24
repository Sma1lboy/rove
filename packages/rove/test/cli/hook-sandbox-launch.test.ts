import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, it } from "vitest"
import { apiPath } from "../core-package.ts"

let home: string
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "rove-hook-sandbox-"))
})
afterEach(() => fs.rmSync(home, { recursive: true, force: true }))

const at = (rel: string) => path.join(home, rel)
const read = (rel: string) => fs.readFileSync(at(rel), "utf8")
const put = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(at(rel)), { recursive: true })
  fs.writeFileSync(at(rel), text)
}

function install(stateHome: string, opts: { atLaunch?: boolean }): void {
  const script = `
    import { homedir } from "node:os"
    if (homedir() !== process.env.FIXTURE_HOME) throw Error("unsafe home")
    const { ensureGlobalRoveHooks } = await import(${JSON.stringify(apiPath("cli/hook-cmd.ts"))})
    await ensureGlobalRoveHooks(${JSON.stringify({ quiet: true, ...opts })})
  `
  const child = spawnSync("bun", ["-e", script], {
    env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home, FIXTURE_HOME: home, ROVE_HOME_DIR: stateHome },
    timeout: 20_000,
    encoding: "utf8",
  })
  expect(child.status, child.stderr).toBe(0)
}

const CLAUDE = ".claude/settings.json"
const OPENCODE = ".config/opencode/plugins/rove-agent-state.js"
const HERMES = ".hermes/plugins/rove-agent-state/__init__.py"
const CODEX = ".codex/hooks.json"

it("a sandbox launch keeps the hooks the user's own Rove wrote and adds only missing ones", () => {
  const hook = (verb: string) => ({
    hooks: [{ type: "command", command: `rove hook ${verb} --engine claude --hook-version 1` }],
  })
  put(CLAUDE, JSON.stringify({ hooks: { PreToolUse: [hook("tool-pre")], Stop: [hook("turn-complete")] } }))
  put(OPENCODE, "// Rove activity hook ROVE_HOOK_VERSION=99\n")
  put(HERMES, "ROVE_HOOK_VERSION=99\n")
  fs.mkdirSync(at(".codex"))
  const existing = () => [CLAUDE, OPENCODE, HERMES].map(read)
  const before = existing()

  install(at("sandbox"), { atLaunch: true })
  expect(existing()).toEqual(before)
  expect(read(CODEX)).toContain("--engine codex")

  install(at("sandbox"), {})
  expect(read(OPENCODE)).not.toBe(before[1])
})

it("a normal launch still brings existing hooks up to date", () => {
  put(OPENCODE, "// Rove activity hook ROVE_HOOK_VERSION=0\n")
  install(home, { atLaunch: true })
  expect(read(OPENCODE)).toContain("ROVE_HOOK_VERSION=1")
})

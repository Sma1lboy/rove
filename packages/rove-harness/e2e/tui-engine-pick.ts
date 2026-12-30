import { chmodSync, mkdirSync, writeFileSync } from "node:fs"
import { delimiter, join, resolve } from "node:path"
import { HERO_ROOT, HERO_WEB_PORT, stopHeroStack } from "./hero-env.ts"
import { done, plan } from "./steps.ts"

const here = import.meta.dirname
const out = join(resolve(process.env.WALK_OUT ?? "test-results"), "tui-engine-pick")
const bin = join(HERO_ROOT, "..", "hero-engines")
mkdirSync(out, { recursive: true })
mkdirSync(bin, { recursive: true })
for (const name of ["claude", "codex", "copilot"]) {
  writeFileSync(join(bin, name), `#!/bin/sh\nROVE_STAND_IN_BOX=1 exec node ${JSON.stringify(join(here, "away", "claude.mjs"))} "$@"\n`)
  chmodSync(join(bin, name), 0o755)
}
const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ""}` }

function step(script: string, ...args: string[]): void {
  const run = Bun.spawnSync(["bun", join(here, script), ...args], { env, stdio: ["ignore", "inherit", "inherit"] })
  if (run.exitCode !== 0) throw new Error(`${script} ${args.join(" ")} exited ${run.exitCode}`)
}

const shot = (name: string): string => `shot:${join(out, `${name}.png`)}`
const SCENES: Readonly<Record<string, readonly string[]>> = {
  "new-session": ["ctrl+a", "n", shot("new-1"), "tab", "tab", shot("new-2"), "tab", shot("new-3"), "tab"],
  fork: ["enter", "wait:4000", "ctrl+a", "f", "wait:1500", shot("fork-1"), "ctrl+u", "ctrl+k", "text:Add a retry test", "tab", "tab"]
    .concat([shot("fork-2-engine"), "tab", "wait:800", shot("fork-3-model"), "tab", "right", "right"]),
  continue: ["enter", "wait:4000", "ctrl+a", "c", "wait:2500", shot("continue-1"), "right", "wait:1500"]
    .concat([shot("continue-2-engine"), "tab", "tab", "wait:800", shot("continue-3-model"), "tab", "right"]),
  "change-engine": ["enter", "wait:4000", "ctrl+q", "menu:Audit token", "wait:500", "click:More", "click:Change engine"]
    .concat(["see:←→ effort", shot("change-1"), "down", shot("change-2-engine"), "up", "right", "right"])
    .concat([shot("change-3-effort"), "enter", "wait:4000", shot("change-4-after")]),
  kanban: ["ctrl+a", "1", "wait:1500", shot("kanban-1"), "n", "wait:800", shot("kanban-2-new"), "ctrl+u", "ctrl+k", "text:Cache reads"]
    .concat(["tab", "tab", "tab", "wait:800", shot("kanban-3-model"), "tab", "right"]),
}
const SIZES = { wide: ["--width=1280", "--height=800"], narrow: ["--width=640", "--height=560"] }

step("hero-fixture.ts", "--fresh")
step("hero-issues.ts")
const serve = Bun.spawn(["bun", join(here, "hero-serve.ts")], { env, stdio: ["ignore", "inherit", "inherit"] })
const failed: string[] = []
try {
  const deadline = Date.now() + 120_000
  while (!(await fetch(`http://localhost:${HERO_WEB_PORT}/harness`).then((reply) => reply.ok, () => false))) {
    if (Date.now() > deadline) throw new Error("the capture server did not come up in 120s")
    await Bun.sleep(500)
  }
  plan(Object.keys(SIZES).length * Object.keys(SCENES).length)
  for (const [size, flags] of Object.entries(SIZES)) {
    for (const [name, tokens] of Object.entries(SCENES)) {
      const placed = tokens.map((token) => token.replace(`${out}/`, `${out}/${size}-`))
      try {
        step("hero-shot.ts", `--out=${join(out, `${size}-${name}-last.png`)}`, ...flags, ...placed)
        done()
      } catch (err) {
        failed.push(`${size} ${name}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }
} finally {
  serve.kill()
  await stopHeroStack()
}
if (failed.length > 0) throw new Error(failed.join("\n"))

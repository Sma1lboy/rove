
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { HERO_CLI, HERO_HOME, HERO_ROOT, ROVE_DIR, assertHeroIsolation, heroEnv } from "./hero-env.ts"

const REPO_ROOT = resolve(import.meta.dirname, "../../..")
const EXAMPLES = join(REPO_ROOT, "packages", "rove-plugin-sdk", "examples")

export const EXAMPLE_PLUGINS: readonly { readonly dir: string; readonly id: string }[] = [
  { dir: "hello-events", id: "examples.hello-events" },
  { dir: "turn-notify", id: "examples.turn-notify" },
  { dir: "settings-demo", id: "examples.settings-demo" },
  { dir: "task-board", id: "examples.task-board" },
  { dir: "row-tokens", id: "examples.row-tokens" },
  { dir: "contrib-engine", id: "examples.contrib-engine" },
]

function run(args: readonly string[]): string {
  const proc = Bun.spawnSync(["bun", HERO_CLI, ...args], { cwd: ROVE_DIR, env: heroEnv(), stdio: ["ignore", "pipe", "pipe"] })
  const out = new TextDecoder().decode(proc.stdout).trim()
  if (proc.exitCode !== 0) {
    throw new Error(`rove ${args.join(" ")} failed: ${new TextDecoder().decode(proc.stderr).trim() || out}`)
  }
  return out
}

function seedSettingsDemoConfig(): void {
  const dir = join(HERO_HOME, ".rove", "plugins", "examples.settings-demo", "config")
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, ".env"), "EX_DEMO_NAME=Orbit\nEX_DEMO_THEME=dark\nEX_DEMO_NOTIFY=1\n")
}

if (!existsSync(HERO_HOME)) throw new Error(`no hero fixture at ${HERO_HOME} — run \`bun e2e/hero-fixture.ts --fresh\``)
assertHeroIsolation()

const LINKED = join(HERO_ROOT, "plugin-examples")

for (const plugin of EXAMPLE_PLUGINS) {
  const source = join(EXAMPLES, plugin.dir)
  if (!existsSync(source)) throw new Error(`missing example: ${source}`)
  const root = join(LINKED, plugin.dir)
  rmSync(root, { recursive: true, force: true })
  cpSync(source, root, { recursive: true })
  run(["plugin", "link", root])
  console.log(`[hero:plugins] linked ${plugin.id}`)
}

seedSettingsDemoConfig()
console.log("[hero:plugins] seeded settings-demo config")

console.log(run(["plugin", "list"]))

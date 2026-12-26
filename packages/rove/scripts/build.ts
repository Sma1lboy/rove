import { existsSync } from "node:fs"
import { chmod, cp, mkdir, rm } from "node:fs/promises"
import { API_VERBS } from "@sma1lboy/rove-api/cli/api/verbs/verbs.ts"
import { headlessBuilds } from "@sma1lboy/rove-core/engine/headless/build.ts"
import { SHELLS, generateCompletions, mergeSubVerbs } from "../src/cli/completion-scripts.ts"
import { relayPatchProblem } from "./check-relay-patch.ts"

const CLI_NAMES = ["rove"] as const
const OUT_FILES = CLI_NAMES.flatMap((name) => [`./dist/cli/${name}.js`, `./dist/cli/${name}-run.js`])
const CLI_OUT_DIR = "./dist/cli"
const COMPLETIONS_OUT_DIR = "./dist/completions"
const SKILL_SRC_DIR = "../../.agents/skills/rove"
const SKILL_OUT_DIR = "./dist/skills/rove"
const WEB_PACKAGE_DIR = "../rove-harness"
const WEB_DIST_DIR = `${WEB_PACKAGE_DIR}/dist`
const WEB_OUT_DIR = "./dist/web-ui"
const WEB_PTY_SIDE_CAR_FILES = [
  "origin-policy.mjs",
  "pty-auth.mjs",
  "pty-cast.mjs",
  "pty-env.mjs",
  "pty-parent-watch.mjs",
  "pty-screen.mjs",
  "pty-scrollback.mjs",
  "pty-server.mjs",
  "pty-session-lifecycle.mjs",
  "pty-spec.mjs",
  "pty-theme.mjs",
  "pty-tree-kill.mjs",
]
const VOICE_SRC_DIR = "../../scripts/voice"
const VOICE_OUT_DIR = "./dist/voice"
const VOICE_FILES = [
  "asr_server.py",
  "engine.py",
  "fetch_model.py",
  "learn.py",
  "live.py",
  "phonetic.py",
  "polish.py",
  "polish_prompt.md",
  "vocab.py",
  "pyproject.toml",
  "uv.lock",
]
const BROWSER_CLIENT_DIR = "../rove-web"
const BROWSER_CLIENT_OUT_DIR = "./dist/web"
const TYPED_CHUNK_IMPORT =
  /import\("(\.{1,2}\/[^"]*chunk-[^"]+\.js)",\s*\{\s*with:\s*\{\s*type:\s*"[a-z]+"\s*\}\s*\}\)/g

async function buildWebUi(): Promise<void> {
  if (!existsSync(`${WEB_PACKAGE_DIR}/package.json`)) return
  const proc = Bun.spawn(["bun", "run", "build"], {
    cwd: WEB_PACKAGE_DIR,
    stdout: "inherit",
    stderr: "inherit",
  })
  const code = await proc.exited
  if (code !== 0) process.exit(code)
}

async function buildBrowserClient(): Promise<void> {
  const proc = Bun.spawn(["bun", "run", "build"], { cwd: BROWSER_CLIENT_DIR, stdout: "inherit", stderr: "inherit" })
  const code = await proc.exited
  if (code !== 0) process.exit(code)
  await rm(BROWSER_CLIENT_OUT_DIR, { recursive: true, force: true })
  await cp(`${BROWSER_CLIENT_DIR}/dist`, BROWSER_CLIENT_OUT_DIR, { recursive: true, force: true })
}

async function copyWebUi(): Promise<void> {
  if (!existsSync(`${WEB_DIST_DIR}/index.html`)) return
  await rm(WEB_OUT_DIR, { recursive: true, force: true })
  await mkdir(WEB_OUT_DIR, { recursive: true })
  await cp(WEB_DIST_DIR, WEB_OUT_DIR, { recursive: true, force: true })
  for (const file of WEB_PTY_SIDE_CAR_FILES) {
    await cp(`${WEB_PACKAGE_DIR}/${file}`, `${WEB_OUT_DIR}/${file}`, { force: true })
  }
}

async function copySkill(): Promise<void> {
  if (!existsSync(`${SKILL_SRC_DIR}/SKILL.md`)) {
    console.error(`build failed: canonical skill missing at ${SKILL_SRC_DIR}/SKILL.md`)
    process.exit(1)
  }
  await rm(SKILL_OUT_DIR, { recursive: true, force: true })
  await mkdir(SKILL_OUT_DIR, { recursive: true })
  await cp(SKILL_SRC_DIR, SKILL_OUT_DIR, { recursive: true, force: true })
}

async function copyVoice(): Promise<void> {
  await rm(VOICE_OUT_DIR, { recursive: true, force: true })
  await mkdir(VOICE_OUT_DIR, { recursive: true })
  for (const file of VOICE_FILES) {
    if (!existsSync(`${VOICE_SRC_DIR}/${file}`)) {
      console.error(`build failed: voice sidecar file missing at ${VOICE_SRC_DIR}/${file}`)
      process.exit(1)
    }
    await cp(`${VOICE_SRC_DIR}/${file}`, `${VOICE_OUT_DIR}/${file}`, { force: true })
  }
}

async function writeCompletionScripts(): Promise<void> {
  const subVerbs = mergeSubVerbs(API_VERBS)
  await rm(COMPLETIONS_OUT_DIR, { recursive: true, force: true })
  await mkdir(COMPLETIONS_OUT_DIR, { recursive: true })
  for (const cli of CLI_NAMES) {
    for (const shell of SHELLS) {
      await Bun.write(`${COMPLETIONS_OUT_DIR}/${cli}.${shell}`, generateCompletions(shell, cli, subVerbs))
    }
  }
}

await buildWebUi()
await buildBrowserClient()

await rm(CLI_OUT_DIR, { recursive: true, force: true })
await mkdir(CLI_OUT_DIR, { recursive: true })

const result = await Bun.build({
  entrypoints: ["./src/cli/index.ts", "./src/cli/rove.ts"],
  outdir: "./dist",
  root: "./src",
  target: "bun",
  conditions: ["browser"],
  splitting: true,
  naming: { chunk: "cli/chunk-[hash].[ext]", asset: "cli/assets/[name]-[hash].[ext]" },
  external: ["node-pty", "@opentui/core-*", "@sma1lboy/opentui-rove-*"],
  minify: { syntax: true, whitespace: true, identifiers: true, keepNames: true },
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
    ROVE_HEADLESS_BUILD: JSON.stringify(await headlessBuilds()),
  },
})

if (!result.success) {
  console.error("build failed:")
  for (const log of result.logs) console.error(log)
  process.exit(1)
}

for (const output of result.outputs) {
  if (!output.path.endsWith(".js")) continue
  const code = await output.text()
  const untyped = code.replace(TYPED_CHUNK_IMPORT, 'import("$1")')
  if (untyped !== code) await Bun.write(output.path, untyped)
}

const ptyHostNode = await Bun.build({
  entrypoints: ["../rove-daemon/src/daemon/pty/pty-host-node-entry.ts"],
  outdir: "./dist/cli",
  target: "node",
  format: "esm",
  naming: "pty-host-node.mjs",
  external: ["node-pty"],
})

if (!ptyHostNode.success) {
  console.error("pty-host node build failed:")
  for (const log of ptyHostNode.logs) console.error(log)
  process.exit(1)
}

const parserWorker = await Bun.build({
  entrypoints: ["../../vendor/opentui/packages/core/src/lib/tree-sitter/parser.worker.ts"],
  outdir: "./dist/cli",
  target: "bun",
  format: "esm",
  naming: "parser.worker.js",
  minify: { syntax: true, whitespace: true, identifiers: true, keepNames: true },
})

if (!parserWorker.success) {
  console.error("parser worker build failed:")
  for (const log of parserWorker.logs) console.error(log)
  process.exit(1)
}

async function writeExecutable(file: string, shebang: string, code: string): Promise<void> {
  const body = code.startsWith("#!") ? code.slice(code.indexOf("\n") + 1) : code
  await Bun.write(file, `${shebang}\n${body}`)
}

for (const name of CLI_NAMES) {
  const bundle = await Bun.file(`./dist/cli/${name}.js`).text()
  await writeExecutable(`./dist/cli/${name}-run.js`, "#!/usr/bin/env bun", bundle)
}

const launcher = await Bun.build({
  entrypoints: ["./src/cli/launcher.ts"],
  target: "node",
  format: "esm",
  minify: true,
})

if (!launcher.success) {
  console.error("launcher build failed:")
  for (const log of launcher.logs) console.error(log)
  process.exit(1)
}

const launcherCode = await launcher.outputs[0].text()
for (const name of CLI_NAMES) await writeExecutable(`./dist/cli/${name}.js`, "#!/usr/bin/env node", launcherCode)

for (const file of OUT_FILES) await chmod(file, 0o755)
await writeCompletionScripts()
await copyWebUi()
await copySkill()
await copyVoice()

const relayProblem = relayPatchProblem("./dist")
if (relayProblem) {
  console.error(`build failed: ${relayProblem}`)
  process.exit(1)
}

console.log(
  `built ${OUT_FILES.join(", ")}, ./dist/cli/pty-host-node.mjs, ${COMPLETIONS_OUT_DIR}/*.${SHELLS.join("|")}, ${SKILL_OUT_DIR}, ${VOICE_OUT_DIR}`,
)

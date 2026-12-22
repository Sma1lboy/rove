import { spawn } from "node:child_process"
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs"
import { mkdtempSync } from "node:fs"
import { basename, isAbsolute, join, relative, resolve } from "node:path"
import { createInterface } from "node:readline/promises"
import { expandTilde } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { updateModRegistry } from "@sma1lboy/rove-core/state/integrations/mod-registry.ts"
import { CURRENT_VERSION, compareSemver } from "@sma1lboy/rove-core/version.ts"
import {
  MOD_MANIFEST_FILENAMES,
  type ParsedModManifest,
  currentModPlatform,
  modManifestPath,
  parseModManifest,
  supportsPlatform,
} from "@sma1lboy/rove-daemon/mods/manifest.ts"
import { modCheckoutDir, modConfigDir, modStateDir, modsRootDir } from "@sma1lboy/rove-daemon/mods/mod-paths.ts"
import { type ModRegistryEntry, loadModRegistry, upsertModEntry } from "@sma1lboy/rove-daemon/mods/registry.ts"

const GITHUB_SPEC_RE = /^([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)(\/.+)?$/

export class ModCliError extends Error {}

function fail(message: string): never {
  throw new ModCliError(message)
}

interface ModManifestSnapshot extends ParsedModManifest {
  readonly manifestPath: string
  readonly manifestSource: string
}

function readManifestAt(root: string): ModManifestSnapshot {
  const path = modManifestPath(root)
  if (!path) fail(`no ${MOD_MANIFEST_FILENAMES.join(" or ")} found at ${root}`)
  const source = readFileSync(path, "utf8")
  return { ...parseModManifest(source, basename(path)), manifestPath: path, manifestSource: source }
}

function checkVersionGate(parsed: ParsedModManifest): void {
  const min = parsed.manifest.minRoveVersion
  if (compareSemver(CURRENT_VERSION, min) < 0) {
    fail(`mod requires Rove >= ${min} (this is ${CURRENT_VERSION}); update Rove first`)
  }
}

export interface ModInstallPreview {
  readonly id: string
  readonly name: string
  readonly version: string
  readonly description: string | null
  readonly source: string
  readonly commands: readonly string[]
  readonly warnings: readonly string[]
}

export interface PreparedModInstall {
  readonly preview: ModInstallPreview
  commit(): Promise<string>
  discard(): void
}

export interface ModInstallOptions {
  readonly ref?: string
  readonly inherit?: boolean
}

function commandLines(parsed: ParsedModManifest): string[] {
  const m = parsed.manifest
  const lines: string[] = []
  for (const c of m.build) lines.push(`build: ${c.command.join(" ")}`)
  for (const c of m.startup) lines.push(`startup: ${c.command.join(" ")}`)
  for (const a of m.actions) lines.push(`action ${a.id}: ${a.command.join(" ")}`)
  for (const e of m.events) lines.push(`on ${e.on}: ${e.command.join(" ")}`)
  for (const w of m.widgets) {
    const reads = w.watch.length > 0 ? ` (watches ${w.watch.join(", ")})` : ""
    lines.push(`iPhone widget ${w.id}: ${w.command.join(" ")}${reads}`)
  }
  for (const e of m.engines) if (e.modelsCommand) lines.push(`engine ${e.id} models: ${e.modelsCommand.join(" ")}`)
  return lines
}

const CAPTURE_TAIL_BYTES = 4096

function run(
  cmd: string,
  args: readonly string[],
  opts: { cwd?: string; inherit: boolean },
): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args as string[], {
      cwd: opts.cwd,
      stdio: opts.inherit ? ["ignore", "inherit", "inherit"] : ["ignore", "pipe", "pipe"],
    })
    let output = ""
    const collect = (chunk: unknown) => {
      output = `${output}${String(chunk)}`.slice(-CAPTURE_TAIL_BYTES)
    }
    child.stdout?.on("data", collect)
    child.stderr?.on("data", collect)
    child.on("error", (err) => resolve({ code: null, output: `${output}${err.message}` }))
    child.on("close", (code) => resolve({ code, output }))
  })
}

function outputTail(output: string): string {
  const trimmed = output.trim()
  return trimmed ? `: ${trimmed.split("\n").slice(-3).join(" / ")}` : ""
}

async function git(args: readonly string[], opts: { cwd?: string; inherit: boolean }): Promise<void> {
  const { code, output } = await run("git", args, opts)
  if (code !== 0) fail(`git ${args[0]} failed${outputTail(output)}`)
}

async function runBuildCommands(parsed: ParsedModManifest, root: string, opts: { inherit: boolean }): Promise<void> {
  const platform = currentModPlatform()
  for (const [i, step] of parsed.manifest.build.entries()) {
    if (!supportsPlatform(step, parsed.manifest, platform)) continue
    const [cmd, ...args] = step.command
    if (opts.inherit) console.log(`build[${i}]: ${step.command.join(" ")}`)
    const { code, output } = await run(cmd as string, args, { cwd: root, inherit: opts.inherit })
    if (code !== 0) {
      fail(`build[${i}] failed (exit ${code ?? "spawn error"}); mod not registered${outputTail(output)}`)
    }
  }
}

function makeStagingDir(): string {
  const root = modsRootDir()
  mkdirSync(root, { recursive: true })
  return mkdtempSync(join(root, ".staging-"))
}

function moveModTree(from: string, to: string): void {
  try {
    renameSync(from, to)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EXDEV") throw err
    cpSync(from, to, { recursive: true, verbatimSymlinks: true })
    rmSync(from, { recursive: true, force: true })
  }
}

function register(entry: ModRegistryEntry): void {
  updateModRegistry((registry) => upsertModEntry(registry, entry))
  mkdirSync(modConfigDir(entry.id), { recursive: true, mode: 0o700 })
  mkdirSync(modStateDir(entry.id), { recursive: true, mode: 0o700 })
}

function validateSubdir(subdir: string, spec: string): string {
  const segments = subdir.split("/")
  if (segments.some((s) => s.length === 0 || s === "." || s === ".." || s.includes("\\"))) {
    fail(`invalid mod subdir in \`${spec}\` (must be a relative path without \`..\`)`)
  }
  return subdir
}

function validateRef(ref: string): string {
  const trimmed = ref.trim()
  if (!trimmed || trimmed.startsWith("-")) fail(`invalid --ref \`${ref}\``)
  return trimmed
}

export async function prepareModInstall(spec: string, opts: ModInstallOptions = {}): Promise<PreparedModInstall> {
  const match = spec.match(GITHUB_SPEC_RE)
  if (!match) fail(`install takes GitHub shorthand (owner/repo[/subdir]), got \`${spec}\``)
  const [, owner, repo, subdirRaw] = match
  const subdir = subdirRaw ? validateSubdir(subdirRaw.slice(1), spec) : undefined
  const ref = opts.ref !== undefined ? validateRef(opts.ref) : undefined
  const inherit = opts.inherit ?? false

  const tmp = makeStagingDir()
  try {
    const url = `https://github.com/${owner}/${repo}.git`
    if (inherit) console.log(`cloning ${url}${ref ? ` @ ${ref}` : ""}`)
    if (ref) {
      await git(["clone", "--quiet", url, tmp], { inherit })
      await git(["checkout", "--quiet", ref], { cwd: tmp, inherit })
    } else {
      await git(["clone", "--quiet", "--depth", "1", url, tmp], { inherit })
    }
    const rootInClone = subdir ? join(tmp, subdir) : tmp
    const rel = relative(tmp, rootInClone)
    if (rel.startsWith("..") || isAbsolute(rel)) {
      fail(`invalid mod subdir in \`${spec}\``)
    }
    const parsed = readManifestAt(rootInClone)
    checkVersionGate(parsed)
    const id = parsed.manifest.id

    const existing = loadModRegistry().mods.find((p) => p.id === id)
    if (existing?.source.kind === "link") {
      fail(`\`${id}\` is locally linked at ${existing.root}; unlink it first`)
    }
    if (!supportsPlatform({}, parsed.manifest, currentModPlatform())) {
      fail(`mod declares platforms [${parsed.manifest.platforms?.join(", ")}]; this machine is unsupported`)
    }

    return {
      preview: {
        id,
        name: parsed.manifest.name,
        version: parsed.manifest.version,
        description: parsed.manifest.description ?? null,
        source: `github.com/${owner}/${repo}${subdir ? `/${subdir}` : ""}`,
        commands: commandLines(parsed),
        warnings: parsed.warnings,
      },
      commit: async () => {
        try {
          await runBuildCommands(parsed, rootInClone, { inherit })

          const manifestPath = modManifestPath(rootInClone)
          if (!manifestPath) fail("manifest disappeared during build; aborting")
          if (manifestPath !== parsed.manifestPath) fail("manifest changed during build; aborting")
          const after = readFileSync(manifestPath, "utf8")
          if (after !== parsed.manifestSource) fail("manifest changed during build; aborting")

          const checkout = modCheckoutDir(id)
          rmSync(checkout, { recursive: true, force: true })
          mkdirSync(join(checkout, ".."), { recursive: true })
          moveModTree(tmp, checkout)
          register({
            id,
            source: { kind: "github", spec },
            root: subdir ? join(checkout, subdir) : checkout,
            enabled: true,
            version: parsed.manifest.version,
            installedAt: Date.now(),
          })
          return id
        } finally {
          rmSync(tmp, { recursive: true, force: true })
        }
      },
      discard: () => rmSync(tmp, { recursive: true, force: true }),
    }
  } catch (err) {
    rmSync(tmp, { recursive: true, force: true })
    throw err
  }
}

function printPreview(preview: ModInstallPreview): void {
  console.log(`\n${preview.name} (${preview.id}) v${preview.version} — ${preview.description ?? "no description"}`)
  console.log(`source: ${preview.source}`)
  for (const line of preview.commands) console.log(`  ${line}`)
  for (const w of preview.warnings) console.log(`  warning: ${w}`)
  console.log("")
}

async function confirmOrBail(yes: boolean): Promise<void> {
  if (yes) return
  if (!process.stdin.isTTY) {
    fail("refusing to install without confirmation in a non-interactive terminal; pass --yes")
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  let answer: string
  try {
    answer = (await rl.question("Install this mod and run its build commands? [y/N] ")).trim().toLowerCase()
  } finally {
    rl.close()
  }
  if (answer !== "y" && answer !== "yes") fail("aborted")
}

export async function installMod(spec: string, opts: { yes: boolean; ref?: string }): Promise<string> {
  const prepared = await prepareModInstall(spec, { ref: opts.ref, inherit: true })
  printPreview(prepared.preview)
  try {
    await confirmOrBail(opts.yes)
  } catch (err) {
    prepared.discard()
    throw err
  }
  const id = await prepared.commit()
  console.log(`installed ${id} v${prepared.preview.version}`)
  return id
}

export function linkMod(dir: string): void {
  const root = resolve(expandTilde(dir))
  if (!existsSync(root)) fail(`no such directory: ${root}`)
  const parsed = readManifestAt(root)
  checkVersionGate(parsed)
  const id = parsed.manifest.id
  const existing = loadModRegistry().mods.find((p) => p.id === id)
  if (existing?.source.kind === "github") {
    fail(`\`${id}\` is installed from GitHub; uninstall it before linking a local copy`)
  }
  for (const w of parsed.warnings) console.log(`warning: ${w}`)
  if (!supportsPlatform({}, parsed.manifest, currentModPlatform())) {
    console.log(
      `warning: declares platforms [${parsed.manifest.platforms?.join(", ")}]; nothing will run on this machine`,
    )
  }
  register({
    id,
    source: { kind: "link" },
    root,
    enabled: true,
    version: parsed.manifest.version,
    installedAt: Date.now(),
  })
  console.log(`linked ${id} v${parsed.manifest.version} → ${root}`)
}

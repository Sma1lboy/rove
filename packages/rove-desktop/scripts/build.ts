import { spawnSync } from "node:child_process"
import { chmodSync, copyFileSync, existsSync, mkdirSync, statSync } from "node:fs"
import { dirname, resolve } from "node:path"

function isStale(out: string, inputs: readonly string[]): boolean {
  if (!existsSync(out)) return true
  const outMtime = statSync(out).mtimeMs
  return inputs.some((f) => existsSync(f) && statSync(f).mtimeMs > outMtime)
}

function findNodeIncludeDir(): string | null {
  const candidates = [process.env.NODE_INCLUDE_DIR, resolve(dirname(process.execPath), "..", "include", "node")]
  const which = spawnSync("which", ["node"], { encoding: "utf8" })
  if (which.status === 0 && which.stdout.trim()) {
    candidates.push(resolve(dirname(which.stdout.trim()), "..", "include", "node"))
  }
  for (const dir of candidates) {
    if (dir && existsSync(resolve(dir, "node_api.h"))) return dir
  }
  return null
}

function buildMacGhostty(): string[] {
  if (process.platform !== "darwin") return []
  const root = resolve(import.meta.dir, "..")
  const outDir = resolve(root, "dist", "native")
  mkdirSync(outDir, { recursive: true })
  const built: string[] = []

  const addonSrc = resolve(root, "native", "ghostty_addon.c")
  const addonOut = resolve(outDir, "rove-ghostty.node")
  if (existsSync(addonSrc)) {
    if (isStale(addonOut, [addonSrc])) {
      const inc = findNodeIncludeDir()
      if (!inc) {
        console.warn("rove-ghostty: node_api.h not found; skipping native terminal addon")
        return built
      }
      const cc = spawnSync(
        "cc",
        ["-O2", "-shared", "-undefined", "dynamic_lookup", `-I${inc}`, "-o", addonOut, addonSrc],
        {
          encoding: "utf8",
        },
      )
      if (cc.status !== 0) {
        console.warn(`rove-ghostty: addon compile failed: ${cc.stderr}`)
        return built
      }
    }
    built.push(addonOut)
  }

  const swiftDir = resolve(root, "macos-ghostty")
  const swiftPkg = resolve(swiftDir, "Package.swift")
  const swiftSrc = resolve(swiftDir, "Sources", "RoveGhosttyHost", "GhosttyHost.swift")
  const dylibOut = resolve(outDir, "libRoveGhosttyHost.dylib")
  if (existsSync(swiftPkg) && existsSync(swiftSrc)) {
    if (isStale(dylibOut, [swiftPkg, swiftSrc])) {
      const swift = spawnSync("swift", ["build", "-c", "release"], { cwd: swiftDir, encoding: "utf8" })
      if (swift.status !== 0) {
        console.warn(`rove-ghostty: swift build failed: ${swift.stderr || swift.stdout}`)
        return built
      }
      const produced = resolve(swiftDir, ".build", "release", "libRoveGhosttyHost.dylib")
      if (existsSync(produced)) copyFileSync(produced, dylibOut)
    }
    if (existsSync(dylibOut)) built.push(dylibOut)
  }
  return built
}

function buildMacHelper(name: string, source: string, flags: readonly string[] = []): string | null {
  if (process.platform !== "darwin") return null
  const root = resolve(import.meta.dir, "..")
  const out = resolve(root, "dist", "bin", name)
  mkdirSync(dirname(out), { recursive: true })
  const src = resolve(root, "macos", source)
  const common = ["-mmacosx-version-min=11.0", "-O2", "-Wall", "-Wextra", "-Werror", ...flags, "-o", out, src]
  const universal = spawnSync("cc", ["-arch", "arm64", "-arch", "x86_64", ...common], { encoding: "utf8" })
  if (universal.status !== 0) {
    const native = spawnSync("cc", common, { encoding: "utf8" })
    if (native.status !== 0) {
      console.error(universal.stderr || native.stderr || `failed to compile ${name}`)
      process.exit(1)
    }
    console.warn(`${name}: universal build failed; built native architecture only`)
  }
  chmodSync(out, 0o755)
  return out
}

function buildMacKeychain(): string | null {
  if (process.platform !== "darwin") return null
  const root = resolve(import.meta.dir, "..")
  const outDir = resolve(root, "dist", "native")
  mkdirSync(outDir, { recursive: true })
  const addonSrc = resolve(root, "native", "keychain_addon.c")
  const addonOut = resolve(outDir, "rove-keychain.node")
  if (!existsSync(addonSrc)) return null
  if (isStale(addonOut, [addonSrc])) {
    const inc = findNodeIncludeDir()
    if (!inc) {
      console.warn("rove-keychain: node_api.h not found; falling back to security CLI")
      return null
    }
    const cc = spawnSync(
      "cc",
      [
        "-O2",
        "-Wall",
        "-Wextra",
        "-Werror",
        "-shared",
        "-undefined",
        "dynamic_lookup",
        `-I${inc}`,
        "-framework",
        "Security",
        "-framework",
        "CoreFoundation",
        "-o",
        addonOut,
        addonSrc,
      ],
      { encoding: "utf8" },
    )
    if (cc.status !== 0) {
      console.warn(`rove-keychain: addon compile failed: ${cc.stderr}`)
      return null
    }
  }
  return addonOut
}

const result = await Bun.build({
  entrypoints: ["src/main.ts", "src/preload.ts"],
  outdir: "dist",
  target: "node",
  format: "cjs",
  external: ["electron"],
  sourcemap: "linked",
  define: { __BUILT_AT__: JSON.stringify(new Date().toISOString()) },
})
if (!result.success) {
  for (const log of result.logs) console.error(log)
  process.exit(1)
}
const outputs = result.outputs.map((o) => o.path.replace(`${process.cwd()}/`, ""))
for (const helper of [
  buildMacHelper("rove-disclaim", "rove-disclaim.c"),
  buildMacHelper("rove-snapshot", "rove-snapshot.m", [
    "-fobjc-arc",
    "-framework",
    "AppKit",
    "-framework",
    "ApplicationServices",
  ]),
]) {
  if (helper) outputs.push(helper.replace(`${process.cwd()}/`, ""))
}
const keychainAddon = buildMacKeychain()
if (keychainAddon) outputs.push(keychainAddon.replace(`${process.cwd()}/`, ""))
for (const native of buildMacGhostty()) outputs.push(native.replace(`${process.cwd()}/`, ""))
console.log(`built ${outputs.join(", ")}`)

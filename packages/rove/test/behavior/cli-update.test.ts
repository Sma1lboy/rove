import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { chmod, mkdir, readFile, readdir, realpath, symlink, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { type BehaviorEnv, makeBehaviorEnv, runRove } from "./harness.ts"

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..")
const UPDATE_SH = join(REPO_ROOT, "scripts/update.sh")

describe("rove update (behavior)", () => {
  let env: BehaviorEnv
  beforeAll(async () => {
    env = await makeBehaviorEnv()
  })
  afterAll(async () => {
    await env.dispose()
  })

  it("--dry-run prints the plan and runs nothing, exit 0", () => {
    const r = runRove(["update", "--dry-run"], env)
    expect(r.code).toBe(0)
    expect(r.stdout).toMatch(/rove \d+\.\d+\.\d+ -> latest/)
    expect(r.stdout).toContain("running: curl")
  })

  it("unknown flag lands on the usage surface, exit 2", () => {
    const r = runRove(["update", "--harf"], env)
    expect(r.code).toBe(2)
    expect(r.stderr).toContain("Usage: rove update")
  })
})

async function runUpdateScript(
  base: string,
  roveBinDir: string,
  linkTo?: string,
  arg?: string,
  extraPathDirs: readonly string[] = [],
): Promise<{ code: number; out: string; log: string }> {
  const shims = join(base, "shims")
  await mkdir(shims, { recursive: true })
  await mkdir(roveBinDir, { recursive: true })
  const logFile = join(base, "calls.log")

  for (const name of ["rove"]) {
    if (linkTo) {
      await symlink(linkTo, join(roveBinDir, name))
    } else {
      await writeFile(join(roveBinDir, name), `#!/bin/sh\necho "${name} 9.9.9"\n`)
      await chmod(join(roveBinDir, name), 0o755)
    }
  }
  for (const mgr of ["npm", "bun"]) {
    await writeFile(
      join(shims, mgr),
      `#!/bin/sh\necho "${mgr} $@" >> ${logFile}\nif [ "$1" = "view" ]; then echo "9.9.9"; fi\n`,
    )
    await chmod(join(shims, mgr), 0o755)
  }

  const r = spawnSync("sh", arg === undefined ? [UPDATE_SH] : [UPDATE_SH, arg], {
    env: { PATH: [roveBinDir, ...extraPathDirs, shims, "/usr/bin", "/bin"].join(":") },
    encoding: "utf8",
    timeout: 30_000,
  })
  const log = await readFile(logFile, "utf8").catch(() => "")
  return { code: r.status ?? -1, out: `${r.stdout}${r.stderr}`, log }
}

describe("scripts/update.sh and the daemon", () => {
  let env: BehaviorEnv
  beforeAll(async () => {
    env = await makeBehaviorEnv()
  })
  afterAll(async () => {
    await env.dispose()
  })

  async function update(name: string, arg: string | undefined, daemon: string) {
    const base = join(env.home, name)
    const bin = join(base, "bin")
    const state = join(base, "running")
    await mkdir(join(base, ".rove"), { recursive: true })
    await mkdir(bin, { recursive: true })
    await writeFile(state, daemon)
    await writeFile(join(base, ".rove", "daemon.resident"), "")
    await writeFile(join(bin, "npm"), "#!/bin/sh\necho 9.9.9\n")
    await writeFile(
      join(bin, "rove"),
      `#!/bin/sh
lock='${base}/.rove/daemon.pid.spawn-lock'
case "$*" in
  -v) echo "rove 9.9.9" ;;
  "daemon status") [ -s '${state}' ] && echo "  \\"roveVersion\\": \\"$(cat '${state}')\\"," ;;
  "daemon restart --force") exit 2 ;;
  "daemon stop") [ -e "$lock" ] && : >'${state}'; rm -f '${base}/.rove/daemon.resident' ;;
  "daemon restart") while [ -e "$lock" ]; do sleep 0.1; done; [ -s '${state}' ] || printf 9.9.9 >'${state}' ;;
esac
`,
    )
    await Promise.all(["npm", "rove"].map((file) => chmod(join(bin, file), 0o755)))
    const run = spawnSync("sh", arg ? [UPDATE_SH, arg] : [UPDATE_SH], {
      env: { PATH: `${bin}:/usr/bin:/bin`, HOME: base },
      encoding: "utf8",
      timeout: 30_000,
    })
    return {
      code: run.status,
      out: `${run.stdout}${run.stderr}`,
      running: await readFile(state, "utf8"),
      resident: existsSync(join(base, ".rove", "daemon.resident")),
    }
  }

  it("moves a daemon that refuses the older Rove when an exact version was asked for, and keeps it resident", async () => {
    const r = await update("daemon-down", "9.9.9", "9.9.10")
    expect(r).toMatchObject({ code: 0, running: "9.9.9", resident: true })
    expect(r.out).toContain("daemon 9.9.10 -> 9.9.9")
  })

  it("leaves the daemon alone without an exact version, and when none runs", async () => {
    expect(await update("daemon-channel", undefined, "9.9.10")).toMatchObject({ code: 0, running: "9.9.10" })
    expect(await update("daemon-none", "9.9.9", "")).toMatchObject({ code: 0, running: "" })
  })
})

describe("scripts/update.sh manager detection", () => {
  let env: BehaviorEnv
  beforeAll(async () => {
    env = await makeBehaviorEnv()
  })
  afterAll(async () => {
    await env.dispose()
  })

  it("a bun-owned rove (path contains /.bun/) updates via bun", async () => {
    const base = join(env.home, "case-bun")
    const r = await runUpdateScript(base, join(base, ".bun", "bin"))
    expect(r.code).toBe(0)
    expect(r.out).toContain("via bun")
    expect(r.log).toContain("bun install -g --no-cache @sma1lboy/rove@latest")
    expect(r.log).not.toContain("npm install -g")
    expect(r.log).not.toContain("--prefix")
  })

  it("any other rove location updates via npm", async () => {
    const base = join(env.home, "case-npm")
    const r = await runUpdateScript(base, join(base, "npm-global", "bin"))
    expect(r.code).toBe(0)
    expect(r.out).toContain("via npm")
    expect(r.log).toContain("npm install -g @sma1lboy/rove@latest")
    expect(r.log).not.toContain("bun install")
  })

  it("a channel name installs that dist-tag", async () => {
    const base = join(env.home, "case-channel")
    const r = await runUpdateScript(base, join(base, "npm-global", "bin"), undefined, "nightly")
    expect(r.code).toBe(0)
    expect(r.log).toContain("npm install -g @sma1lboy/rove@nightly")
    expect(r.log).not.toContain("@sma1lboy/rove@latest")
  })

  it("resolves a channel through the registry before the shadowed-install check", async () => {
    const base = join(env.home, "case-channel-verify")
    const r = await runUpdateScript(base, join(base, "npm-global", "bin"), undefined, "nightly")
    expect(r.code).toBe(0)
    expect(r.log).toContain("npm view @sma1lboy/rove@nightly version")
    expect(r.out).not.toContain("shadowing")
  })

  it("a non-legacy install is not uninstalled", async () => {
    const base = join(env.home, "case-no-migrate")
    const r = await runUpdateScript(base, join(base, "npm-global", "bin"))
    expect(r.log).not.toContain("uninstall")
  })

  it("pins the install to the prefix that owns the binary on PATH", async () => {
    const base = join(env.home, "case-prefix")
    const prefix = join(base, "owning-prefix")
    const pkgDir = join(prefix, "lib/node_modules/@sma1lboy/rove/dist/cli")
    await mkdir(pkgDir, { recursive: true })
    const entry = join(pkgDir, "rove.js")
    await writeFile(entry, `#!/bin/sh\necho "rove 9.9.9"\n`)
    await chmod(entry, 0o755)

    const r = await runUpdateScript(base, join(prefix, "bin"), entry)
    expect(r.code).toBe(0)
    const real = await realpath(prefix)
    expect(r.log).toContain(`npm install -g --prefix ${real} @sma1lboy/rove@latest`)
  })

  it("omits --prefix when the binary is not in an npm global layout", async () => {
    const base = join(env.home, "case-no-prefix")
    const r = await runUpdateScript(base, join(base, "loose", "bin"))
    expect(r.code).toBe(0)
    expect(r.log).toContain("npm install -g @sma1lboy/rove@latest")
    expect(r.log).not.toContain("--prefix")
  })

  it("warns when a second install is on PATH, naming which one is updated", async () => {
    const base = join(env.home, "case-dupes")
    const prefixA = join(base, "prefix-a")
    const prefixB = join(base, "prefix-b")
    const pkgA = join(prefixA, "lib/node_modules/@sma1lboy/rove/dist/cli")
    const pkgB = join(prefixB, "lib/node_modules/@sma1lboy/rove/dist/cli")
    await mkdir(pkgA, { recursive: true })
    await mkdir(pkgB, { recursive: true })
    await Promise.all(
      [join(pkgA, "rove.js"), join(pkgB, "rove.js")].map(async (entry) => {
        await writeFile(entry, `#!/bin/sh\necho "rove 9.9.9"\n`)
        await chmod(entry, 0o755)
      }),
    )
    await mkdir(join(prefixB, "bin"), { recursive: true })
    await symlink(join(pkgB, "rove.js"), join(prefixB, "bin", "rove"))

    const r = await runUpdateScript(base, join(prefixA, "bin"), join(pkgA, "rove.js"), undefined, [
      join(prefixB, "bin"),
    ])
    expect(r.code).toBe(0)
    expect(r.out).toContain("rove is installed more than once")
    expect(r.out).toContain(join(prefixA, "bin", "rove"))
    expect(r.out).toContain(join(prefixB, "bin", "rove"))
    const realA = await realpath(prefixA)
    expect(r.log).toContain(`npm install -g --prefix ${realA} @sma1lboy/rove@latest`)
    expect(r.log).not.toContain(await realpath(prefixB))
  })

  it("stays quiet when there is only one install on PATH", async () => {
    const base = join(env.home, "case-single")
    const r = await runUpdateScript(base, join(base, "npm-global", "bin"))
    expect(r.code).toBe(0)
    expect(r.out).not.toContain("installed more than once")
  })

  it("a post-install PATH still resolving a stale version fails loudly", async () => {
    const base = join(env.home, "case-stale")
    const shims = join(base, "shims")
    const bin = join(base, "bin")
    await mkdir(shims, { recursive: true })
    await mkdir(bin, { recursive: true })
    await writeFile(join(bin, "rove"), `#!/bin/sh\necho "rove 1.0.0"\n`)
    await chmod(join(bin, "rove"), 0o755)
    await Promise.all(
      ["npm", "bun"].map(async (mgr) => {
        await writeFile(join(shims, mgr), `#!/bin/sh\nif [ "$1" = "view" ]; then echo "9.9.9"; fi\n`)
        await chmod(join(shims, mgr), 0o755)
      }),
    )
    const r = spawnSync("sh", [UPDATE_SH], {
      env: { PATH: `${bin}:${shims}:/usr/bin:/bin` },
      encoding: "utf8",
      timeout: 30_000,
    })
    expect(r.status).toBe(1)
    expect(r.stderr).toContain("shadowing")
  })
})

describe("scripts/update.sh stale npm retire dirs", () => {
  let env: BehaviorEnv
  beforeAll(async () => {
    env = await makeBehaviorEnv()
  })
  afterAll(async () => {
    await env.dispose()
  })

  async function windowsLayout(base: string): Promise<{ binDir: string; scope: string; entry: string }> {
    const binDir = join(base, "npm-global")
    const scope = join(binDir, "node_modules", "@sma1lboy")
    const pkgDir = join(scope, "rove", "dist", "cli")
    await mkdir(pkgDir, { recursive: true })
    const entry = join(pkgDir, "rove.js")
    await writeFile(entry, "// bundle\n")
    return { binDir, scope, entry }
  }

  async function plantRetireDir(scope: string, name: string): Promise<string> {
    const dll = join(scope, name, "node_modules", "@opentui", "core-win32-x64")
    await mkdir(dll, { recursive: true })
    await writeFile(join(dll, "opentui.dll"), "MZ")
    return join(scope, name)
  }

  it("deletes a leftover retire dir before installing (Windows layout, no lib/)", async () => {
    const base = join(env.home, "case-retire-win")
    const { binDir, scope } = await windowsLayout(base)
    const retired = await plantRetireDir(scope, ".rove-xsdjqHxL")
    const legacy = await plantRetireDir(scope, ".rove-gcMdoyQi")

    const r = await runUpdateScript(base, binDir)
    expect(r.code).toBe(0)
    expect(existsSync(retired)).toBe(false)
    expect(existsSync(legacy)).toBe(false)
    expect(existsSync(join(scope, "rove", "dist", "cli", "rove.js"))).toBe(true)
    expect(r.log).toContain("npm install -g @sma1lboy/rove@latest")
  })

  it("deletes a leftover retire dir under a lib/node_modules prefix too", async () => {
    const base = join(env.home, "case-retire-unix")
    const prefix = join(base, "owning-prefix")
    const scope = join(prefix, "lib", "node_modules", "@sma1lboy")
    const pkgDir = join(scope, "rove", "dist", "cli")
    await mkdir(pkgDir, { recursive: true })
    const entry = join(pkgDir, "rove.js")
    await writeFile(entry, `#!/bin/sh\necho "rove 9.9.9"\n`)
    await chmod(entry, 0o755)
    const retired = await plantRetireDir(scope, ".rove-abc12345")

    const r = await runUpdateScript(base, join(prefix, "bin"), entry)
    expect(r.code).toBe(0)
    expect(existsSync(retired)).toBe(false)
    expect(existsSync(entry)).toBe(true)
  })

  it("moves a retire dir aside when it cannot be deleted", async () => {
    const base = join(env.home, "case-retire-mapped")
    const { binDir, scope } = await windowsLayout(base)
    const retired = await plantRetireDir(scope, ".rove-xsdjqHxL")
    const shims = join(base, "rm-shim")
    await mkdir(shims, { recursive: true })
    await writeFile(
      join(shims, "rm"),
      `#!/bin/sh\nfor a in "$@"; do case "$a" in *.rove-*) exit 1 ;; esac; done\nexec /bin/rm "$@"\n`,
    )
    await chmod(join(shims, "rm"), 0o755)

    const r = await runUpdateScript(base, binDir, undefined, undefined, [shims])
    expect(r.code).toBe(0)
    expect(existsSync(retired)).toBe(false)
    const aside = (await readdir(scope)).filter((name) => name.startsWith(".rove-xsdjqHxL.stale-"))
    expect(aside).toHaveLength(1)
    expect(existsSync(join(scope, aside[0] as string, "node_modules/@opentui/core-win32-x64/opentui.dll"))).toBe(true)
    expect(r.log).toContain("npm install -g @sma1lboy/rove@latest")
  })

  it("a dir already moved aside is left alone when it still cannot be deleted", async () => {
    const base = join(env.home, "case-retire-aside")
    const { binDir, scope } = await windowsLayout(base)
    const aside = await plantRetireDir(scope, ".rove-xsdjqHxL.stale-4242")
    const shims = join(base, "rm-shim")
    await mkdir(shims, { recursive: true })
    await writeFile(
      join(shims, "rm"),
      `#!/bin/sh\nfor a in "$@"; do case "$a" in *.rove-*) exit 1 ;; esac; done\nexec /bin/rm "$@"\n`,
    )
    await chmod(join(shims, "rm"), 0o755)

    const r = await runUpdateScript(base, binDir, undefined, undefined, [shims])
    expect(r.code).toBe(0)
    expect(existsSync(aside)).toBe(true)
    expect((await readdir(scope)).filter((name) => name.startsWith(".rove-"))).toEqual([".rove-xsdjqHxL.stale-4242"])
  })

  it("names the running-Rove remedy when npm still dies with EBUSY", async () => {
    const base = join(env.home, "case-ebusy")
    const { binDir } = await windowsLayout(base)
    const shims = join(base, "npm-shim")
    await mkdir(shims, { recursive: true })
    await writeFile(
      join(shims, "npm"),
      `#!/bin/sh\nif [ "$1" = "view" ]; then echo "9.9.9"; exit 0; fi\necho "npm error code EBUSY" >&2\necho "npm error EBUSY: resource busy or locked, copyfile 'opentui.dll'" >&2\nexit 1\n`,
    )
    await chmod(join(shims, "npm"), 0o755)

    const r = await runUpdateScript(base, binDir, undefined, undefined, [shims])
    expect(r.code).toBe(1)
    expect(r.out).toContain("npm install failed")
    expect(r.out).toContain("A running Rove is holding files in the old install")
    expect(r.out).toContain("rove daemon stop")
  })
})

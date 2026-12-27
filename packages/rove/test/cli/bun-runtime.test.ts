import { delimiter } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  BUN_OVERRIDE_ENV,
  SKIP_VERSION_CHECK_ENV,
  bunCandidates,
  canOfferBunInstall,
  exitCodeOf,
  installBun,
  missingBunMessage,
  relaunchWithBun,
  resolveBunBinary,
  resolveUsableBun,
} from "../../src/cli/bun-runtime.ts"

const posix = { platform: "linux" as const, home: "/home/dev", env: { PATH: "/usr/bin:/opt/bin" } }

describe("bunCandidates", () => {
  it("puts an explicit override ahead of everything else", () => {
    const candidates = bunCandidates({ ...posix, env: { ...posix.env, [BUN_OVERRIDE_ENV]: "/custom/bun" } })

    expect(candidates[0]).toBe("/custom/bun")
    expect(candidates).toContain("/usr/bin/bun")
  })

  it("scans PATH, then BUN_INSTALL, then the default ~/.bun prefix", () => {
    const candidates = bunCandidates({ ...posix, env: { ...posix.env, BUN_INSTALL: "/opt/bun-install" } })

    expect(candidates).toEqual(["/usr/bin/bun", "/opt/bin/bun", "/opt/bun-install/bin/bun", "/home/dev/.bun/bin/bun"])
  })

  it("probes a `bun` npm package beside the install, which is never on PATH", () => {
    const candidates = bunCandidates({ ...posix, launcherDir: "/lib/node_modules/@sma1lboy/rove/dist/cli" })

    expect(candidates).toContain("/lib/node_modules/@sma1lboy/rove/node_modules/bun/bin/bun")
    expect(candidates).toContain("/lib/node_modules/@sma1lboy/bun/bin/bun")
  })

  it("probes the `bun` npm package installed globally beside a scoped Rove, under either name npm gives its binary", () => {
    const candidates = bunCandidates({ ...posix, launcherDir: "/lib/node_modules/@sma1lboy/rove/dist/cli" })

    expect(candidates).toContain("/lib/node_modules/bun/bin/bun")
    expect(candidates).toContain("/lib/node_modules/bun/bin/bun.exe")
  })

  it.each(["linux", "darwin", "win32"] as const)(
    "keeps every earlier place ahead of the npm package on %s",
    (platform) => {
      const lookup = { platform, home: "/home/dev", env: { PATH: ["/usr/bin", "/opt/bin"].join(delimiter) } }
      const without = bunCandidates(lookup)
      const withLauncher = bunCandidates({ ...lookup, launcherDir: "/lib/node_modules/@sma1lboy/rove/dist/cli" })

      expect(withLauncher.slice(0, without.length)).toEqual(without)
      expect(withLauncher.length).toBeGreaterThan(without.length)
    },
  )

  it("deduplicates identical paths across PATH, BUN_INSTALL, and ~/.bun", () => {
    const candidates = bunCandidates({
      platform: "linux",
      home: "/home/dev",
      env: { PATH: "/home/dev/.bun/bin:/usr/bin", BUN_INSTALL: "/home/dev/.bun" },
    })
    expect(candidates).toEqual(["/home/dev/.bun/bin/bun", "/usr/bin/bun"])
  })

  it("looks for bun.exe on Windows and accepts USERPROFILE as the home", () => {
    const candidates = bunCandidates({ platform: "win32", env: { Path: "C:\\tools", USERPROFILE: "C:\\Users\\dev" } })

    expect(candidates.every((candidate) => candidate.endsWith("bun.exe"))).toBe(true)
  })
})

describe("resolveBunBinary", () => {
  it("returns null when no candidate exists", () => {
    expect(resolveBunBinary({ ...posix, isExecutable: () => false })).toBeNull()
  })
})

describe("resolveUsableBun", () => {
  const all = { ...posix, isExecutable: () => true }

  it("skips a Bun below the floor and uses a newer one further down the list", () => {
    const found = resolveUsableBun({
      ...all,
      bunVersionOf: (path) => (path === "/usr/bin/bun" ? "1.2.21" : "1.3.14"),
    })

    expect(found.bun).toBe("/opt/bin/bun")
    expect(found.stale).toEqual({ path: "/usr/bin/bun", version: "1.2.21" })
  })

  it("reports the first stale Bun when every candidate is too old", () => {
    const found = resolveUsableBun({ ...all, bunVersionOf: () => "1.2.21" })

    expect(found.bun).toBeNull()
    expect(found.stale).toEqual({ path: "/usr/bin/bun", version: "1.2.21" })
  })

  it("takes the first executable candidate when the check is opted out", () => {
    const probes: string[] = []
    const found = resolveUsableBun({
      ...all,
      env: { ...posix.env, [SKIP_VERSION_CHECK_ENV]: "1" },
      bunVersionOf: (path) => {
        probes.push(path)
        return "1.2.21"
      },
    })

    expect(found.bun).toBe("/usr/bin/bun")
    expect(probes).toEqual([])
  })

  it("skips a Bun that cannot be run and uses the next candidate", () => {
    const found = resolveUsableBun({
      ...all,
      bunVersionOf: (path) => (path === "/usr/bin/bun" ? null : "1.3.14"),
    })

    expect(found.bun).toBe("/opt/bin/bun")
    expect(found.unusable).toBe("/usr/bin/bun")
  })

  it("uses a Bun that runs but prints an unrecognisable version", () => {
    const found = resolveUsableBun({ ...all, bunVersionOf: () => "bun-but-weird" })

    expect(found.bun).toBe("/usr/bin/bun")
    expect(found.unusable).toBeNull()
  })
})

describe("install guidance", () => {
  it("names every install route a user without Bun can take", () => {
    const message = missingBunMessage("rove", "linux")

    expect(message).toContain("curl -fsSL https://bun.sh/install | bash")
    expect(message).toContain("npm install -g bun")
    expect(message).toContain("install.sh")
    expect(message).toContain(BUN_OVERRIDE_ENV)
  })

  afterEach(() => vi.unstubAllEnvs())

  it("uses the active CLI name by default", () => {
    vi.stubEnv("ROVE_INVOKED_AS", "rove")
    expect(missingBunMessage(undefined, "linux")).toContain("rove: Rove runs on the Bun runtime")
  })
})

describe("canOfferBunInstall", () => {
  const tty = { isTTY: true }

  it("asks only when a human is there to answer", () => {
    expect(canOfferBunInstall({}, tty, tty)).toBe(true)
    expect(canOfferBunInstall({}, { isTTY: false }, tty)).toBe(false)
    expect(canOfferBunInstall({}, tty, { isTTY: false })).toBe(false)
    expect(canOfferBunInstall({ CI: "true" }, tty, tty)).toBe(false)
  })
})

const spawnResult = (over: Record<string, unknown> = {}) =>
  ({ status: 0, signal: null, error: undefined, ...over }) as never

describe("installBun", () => {
  it("re-probes the well-known prefixes after the installer ran", () => {
    const calls: string[][] = []
    const found = installBun(
      { ...posix, isExecutable: (path) => path === "/home/dev/.bun/bin/bun", bunVersionOf: () => "1.3.14" },
      (cmd, args) => {
        calls.push([cmd, ...args])
        return spawnResult()
      },
    )

    expect(found).toBe("/home/dev/.bun/bin/bun")
    expect(calls[0]?.[0]).toBe("bash")
  })

  it("does not hand back the stale Bun the install was meant to escape", () => {
    const found = installBun(
      { ...posix, isExecutable: () => true, bunVersionOf: (path) => (path === "/usr/bin/bun" ? "1.2.21" : "1.3.14") },
      () => spawnResult(),
    )

    expect(found).toBe("/opt/bin/bun")
  })

  it("gives up when the installer fails", () => {
    expect(
      installBun({ ...posix, isExecutable: () => true, bunVersionOf: () => "1.3.14" }, () =>
        spawnResult({ status: 1 }),
      ),
    ).toBeNull()
  })
})

describe("relaunchWithBun", () => {
  it("hands argv to the runtime and returns its exit code", async () => {
    expect(await relaunchWithBun(process.execPath, "-e", ["process.exit(process.argv.length)", "--", "a", "b"])).toBe(3)
  })

  it("passes SIGTERM on, so stopping the launcher does not leave Bun running", async () => {
    const code = relaunchWithBun(process.execPath, "-e", ["setInterval(() => {}, 1000)"])
    process.emit("SIGTERM")
    expect(await code).toBe(143)
  })

  it("reports a Bun that cannot be started instead of exiting 0", async () => {
    expect(await relaunchWithBun("/gone/bun", "/dist/rove-run.js", [])).toBe(1)
  })
})

describe("exitCodeOf", () => {
  it("passes a status through and maps a fatal signal the way a shell does", () => {
    expect(exitCodeOf({ status: 0, signal: null })).toBe(0)
    expect(exitCodeOf({ status: 2, signal: null })).toBe(2)
    expect(exitCodeOf({ status: null, signal: "SIGINT" })).toBe(130)
    expect(exitCodeOf({ status: null, signal: null })).toBe(1)
  })
})

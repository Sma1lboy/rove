import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type RunningDaemon, type TakeOverDeps, createTakeOver } from "@sma1lboy/rove-daemon/client/take-over.ts"
import { invocationIn } from "@sma1lboy/rove-daemon/daemon/infra/process-record.ts"
import {
  type DaemonCore,
  daemonCorePath,
  daemonVerdict,
  failedVersion,
  mayLead,
  newestCore,
} from "@sma1lboy/rove-daemon/daemon/runtime/daemon-core.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

let home: string

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-take-over-"))
  mkdirSync(join(home, ".rove"))
  vi.stubEnv("ROVE_HOME_DIR", home)
  vi.stubEnv("HOME", home)
  vi.stubEnv("ROVE_TASK_ID", "")
  vi.stubEnv("ROVE_DEV", "")
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

function core(version: string, folder = version): DaemonCore & { readonly root: string } {
  const root = join(home, "cores", folder)
  mkdirSync(join(root, "dist/cli"), { recursive: true })
  writeFileSync(join(root, "package.json"), JSON.stringify({ version }))
  writeFileSync(join(root, "dist/cli/rove-run.js"), "")
  return { root, version, invocation: [process.execPath, join(root, "dist/cli/rove-run.js")] }
}

describe("daemonVerdict", () => {
  it.each([
    ["lead", { mine: "0.9.361", daemon: "0.9.360" }],
    ["leave", { mine: "0.9.360", daemon: "0.9.360" }],
    ["follow", { mine: "0.9.359", daemon: "0.9.360" }],
    ["lead", { mine: "0.9.360", daemon: "0.9.360-next.7" }],
    ["lead", { mine: "0.9.360-next.8", daemon: "0.9.360-next.7" }],
    ["follow", { mine: "0.9.360-next.7", daemon: "0.9.360" }],
    ["leave", { mine: "0.9.359", daemon: "0.9.360", onDisk: null }],
    ["gone", { mine: "0.9.359", daemon: "0.9.360", onDisk: false }],
    ["lead", { mine: "0.9.361", daemon: "0.9.360", onDisk: false }],
    ["gone", { mine: "0.9.359", daemon: "0.9.360", onDisk: false, dev: true }],
    ["leave", { mine: "0.9.361", daemon: "0.9.360", dev: true }],
    ["leave", { mine: "0.9.361", daemon: "0.9.360", held: true }],
    ["leave", { mine: "0.9.361", daemon: "0.9.360", breaks: true }],
    ["leave", { mine: "0.9.361", daemon: "0.9.360", mayLead: false }],
    ["leave", { mine: "0.9.359", daemon: "0.9.360", onDisk: false, mayLead: false }],
    ["leave", { mine: "0.9.361", daemon: undefined }],
  ])("%s for %j", (verdict, facts) => {
    expect(daemonVerdict({ onDisk: true, mayLead: true, ...facts })).toBe(verdict)
  })
})

it.each([
  [true, "/usr/lib/node_modules/@sma1lboy/rove/dist/cli/rove-run.js", {}],
  [false, "/home/me/.npm/_npx/3f2a/node_modules/@sma1lboy/rove/dist/cli/rove-run.js", {}],
  [false, "/tmp/bunx-501-@sma1lboy/rove@next/node_modules/@sma1lboy/rove/dist/cli/rove-run.js", {}],
  [false, "C:\\Users\\me\\AppData\\Local\\npm-cache\\_npx\\3f2a\\node_modules\\rove-run.js", {}],
  [false, "/work/rove/packages/rove/src/cli/rove.ts", {}],
  [false, "/usr/lib/node_modules/@sma1lboy/rove/dist/cli/rove-run.js", { ROVE_TASK_ID: "t1" }],
  [false, "/usr/lib/node_modules/@sma1lboy/rove/dist/cli/rove-run.js", { ROVE_NO_LEAD: "1" }],
])("may lead: %s for %s with %j", (may, entry, env) => {
  expect(mayLead(["bun", entry], env)).toBe(may)
})

describe("newestCore, with no daemon running", () => {
  const remember = (one: DaemonCore) => writeFileSync(daemonCorePath(home), JSON.stringify(one))

  it("is the newest of one's own, the store's and the remembered one", () => {
    const own = core("0.9.350")
    expect(newestCore(own, home, { store: null })).toBe(own)
    remember(core("0.9.360"))
    expect(newestCore(own, home, { store: null })?.version).toBe("0.9.360")
    expect(newestCore(own, home, { store: core("0.9.361") })?.version).toBe("0.9.361")
    const newer = core("0.9.362")
    expect(newestCore(newer, home, { store: core("0.9.361") })).toBe(newer)
  })

  it("takes the remembered folder for what is in it now, and leaves it out when it is empty", () => {
    const own = core("0.9.350")
    remember({ ...core("0.9.355", "npm"), version: "0.9.360" })
    expect(newestCore(own, home, { store: null })?.version).toBe("0.9.355")
    rmSync(join(home, "cores/npm"), { recursive: true })
    expect(newestCore(own, home, { store: null })).toBe(own)
  })

  it("starts the held version, and nothing that failed while something else is there", () => {
    const own = core("0.9.360")
    writeFileSync(join(home, ".rove/daemon.failed"), "0.9.360\n")
    expect(newestCore(own, home, { store: null })).toBe(own)
    remember(core("0.9.350"))
    expect(newestCore(own, home, { store: null })?.version).toBe("0.9.350")
    writeFileSync(join(home, ".rove/hold"), JSON.stringify(core("0.9.340")))
    expect(newestCore(core("0.9.361"), home, { store: null })?.version).toBe("0.9.340")
  })

  it("uses a package runner's copy only when there is no other", () => {
    const own = core("0.9.370")
    expect(newestCore(own, home, { store: null, ownLast: true })).toBe(own)
    remember(core("0.9.350"))
    expect(newestCore(own, home, { store: null, ownLast: true })?.version).toBe("0.9.350")
  })
})

it.each([
  ["/opt/bun /opt/rove/dist/cli/rove.js daemon start", ["/opt/bun", "/opt/rove/dist/cli/rove.js"]],
  ["/my apps/bun /my apps/rove/rove.js daemon start --resident", ["/my apps/bun", "/my apps/rove/rove.js"]],
  ['"C:\\Program Files\\bun.exe" C:\\rove\\rove.js daemon start', ["C:\\Program Files\\bun.exe", "C:\\rove\\rove.js"]],
])("reads the command line of a daemon that does not say it: %s", (command, invocation) => {
  expect(invocationIn(command, (path) => invocation.includes(path))).toEqual(invocation)
})

describe("createTakeOver", () => {
  function world(own: DaemonCore, running: DaemonCore) {
    let daemon: RunningDaemon | null = { ...running, dev: false, busy: false }
    let now = 0
    const starts: string[] = []
    const broken = new Set<string>()
    const all = [own, running]
    const deps: Partial<TakeOverDeps> = {
      lockPath: join(home, ".rove/daemon.pid.spawn-lock"),
      waitMs: 1_000,
      bootMs: 100,
      own: () => own,
      look: async () => daemon,
      prints: async () => true,
      now: () => now,
      supervisor: async () => null,
      running: async () => daemon && { version: daemon.version },
      responds: async () => daemon !== null,
      starting: async () => false,
      stop: async () => {
        daemon = null
      },
      spawn: (_bun, args) => {
        const one = all.find((c) => c.invocation.at(-1) === args[0]) as DaemonCore
        starts.push(one.version)
        if (!broken.has(one.version)) daemon = { ...one, dev: false, busy: false }
      },
    }
    return {
      starts,
      broken,
      deps,
      wait: (ms: number) => {
        now += ms
      },
      set: (part: Partial<RunningDaemon>) => {
        daemon = daemon && { ...daemon, ...part }
      },
    }
  }

  it("two at once start the new version once", async () => {
    const w = world(core("0.9.361"), core("0.9.360"))
    const both = await Promise.all([createTakeOver(w.deps)(), createTakeOver(w.deps)()])
    expect(both).toEqual([{ kind: "led", version: "0.9.361", from: "0.9.360" }, { kind: "leave" }])
    expect(w.starts).toEqual(["0.9.361"])
  })

  it("decides again under the lock: a home held in the meantime is left alone", async () => {
    const w = world(core("0.9.361"), core("0.9.360"))
    const prints = async () => {
      writeFileSync(join(home, ".rove/hold"), JSON.stringify(core("0.9.360")))
      return true
    }
    expect(await createTakeOver({ ...w.deps, prints })()).toEqual({ kind: "leave" })
    expect(w.starts).toEqual([])
  })

  it("gives up on a service of the user's own that keeps starting its version, and does not try again", async () => {
    const w = world(core("0.9.361"), core("0.9.360"))
    const spawn = () => w.deps.spawn?.("", [core("0.9.360").invocation.at(-1) as string])
    const done = await createTakeOver({ ...w.deps, spawn })()
    expect(done).toEqual({ kind: "failed", version: "0.9.361", stays: "0.9.360", service: true })
    expect(w.starts).toHaveLength(2)
    expect(await createTakeOver(w.deps)()).toEqual({ kind: "leave" })
  })

  it("waits while something is in flight", async () => {
    const w = world(core("0.9.361"), core("0.9.360"))
    const takeOver = createTakeOver(w.deps)
    w.set({ busy: true })
    expect(await takeOver()).toEqual({ kind: "wait" })
    w.set({ busy: false })
    expect(await takeOver()).toMatchObject({ kind: "led" })
  })

  it("puts the old one back when the new one does not answer, and does not try it again", async () => {
    const w = world(core("0.9.361"), core("0.9.360"))
    w.broken.add("0.9.361")
    const takeOver = createTakeOver({ ...w.deps })
    expect(await takeOver()).toEqual({ kind: "failed", version: "0.9.361", stays: "0.9.360", service: false })
    expect(w.starts).toEqual(["0.9.361", "0.9.360"])
    expect(await createTakeOver(w.deps)()).toEqual({ kind: "leave" })
    expect(failedVersion(home)).toBe("0.9.361")
  }, 20_000)

  it("waits longer for a new one that is slow but running", async () => {
    const w = world(core("0.9.361"), core("0.9.360"))
    const from = Date.now()
    const responds = async () => Date.now() - from > 200
    const done = await createTakeOver({ ...w.deps, responds, starting: async () => true })()
    expect(done).toMatchObject({ kind: "led", version: "0.9.361" })
  })

  it("stops nothing when the new one cannot even print its version", async () => {
    const w = world(core("0.9.361"), core("0.9.360"))
    expect(await createTakeOver({ ...w.deps, prints: async () => false })()).toMatchObject({ stays: "0.9.360" })
    expect(w.starts).toEqual([])
  })

  it("takes over a daemon whose files stay gone for a minute, not one npm is replacing", async () => {
    const theirs = core("0.9.360", "npm")
    const w = world(core("0.9.350"), theirs)
    const takeOver = createTakeOver(w.deps)
    rmSync(theirs.root, { recursive: true })
    expect(await takeOver()).toEqual({ kind: "wait" })
    w.wait(59_000)
    core("0.9.360", "npm")
    expect(await takeOver()).toMatchObject({ kind: "follow" })
    rmSync(theirs.root, { recursive: true })
    w.wait(59_000)
    expect(await takeOver()).toEqual({ kind: "wait" })
    w.wait(60_000)
    expect(await takeOver()).toEqual({ kind: "led", version: "0.9.350", from: "0.9.360" })
  })

  it("points a login service at the new version first, and at the old one again when it fails", async () => {
    const w = world(core("0.9.361"), core("0.9.360"))
    const seen: string[] = []
    let starts = ""
    const unit = ["--user", "rove.service"]
    const done = await createTakeOver({
      ...w.deps,
      supervisor: async () => unit,
      pointUnit: (_unit, invocation) => {
        starts = invocation.at(-1)?.includes("0.9.361") ? "0.9.361" : "0.9.360"
        seen.push(`point ${starts}`)
        return true
      },
      restartUnit: async () => {
        seen.push(`restart ${starts}`)
        if (starts === "0.9.360") w.deps.spawn?.("", [core("0.9.360").invocation.at(-1) as string])
        return true
      },
    })()
    expect(seen).toEqual(["point 0.9.361", "restart 0.9.361", "point 0.9.360", "restart 0.9.360"])
    expect(done).toEqual({ kind: "failed", version: "0.9.361", stays: "0.9.360", service: false })
    expect(existsSync(join(home, ".rove/daemon.pid.spawn-lock"))).toBe(false)
  }, 20_000)
})

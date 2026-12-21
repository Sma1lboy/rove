import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, afterEach, describe, expect, it, vi } from "vitest"

const hook = vi.hoisted(() => ({ onStagingWrite: undefined as ((p: string) => void) | undefined }))

vi.mock("node:fs", async (importActual) => {
  const actual = await importActual<typeof import("node:fs")>()
  return {
    ...actual,
    default: actual,
    writeFileSync: (p: string, data: string) => {
      actual.writeFileSync(p, data)
      hook.onStagingWrite?.(String(p))
    },
  }
})

vi.mock("node:fs/promises", async (importActual) => {
  const actual = await importActual<typeof import("node:fs/promises")>()
  return {
    ...actual,
    default: actual,
    writeFile: async (p: string, data: string) => {
      await actual.writeFile(p, data)
      hook.onStagingWrite?.(String(p))
    },
  }
})

const { trustClaudeWorktree } = await import("../../src/engine/claude-code-local/trust.ts")
const { updateSharedJson, updateSharedJsonSync } = await import(
  "@sma1lboy/rove-core/engine/core/shared-config-write.ts"
)

const lockHome = fs.mkdtempSync(path.join(os.tmpdir(), "rove-cas-lockhome-"))
process.env.ROVE_HOME_DIR = lockHome

const tempDirs: string[] = []

afterEach(() => {
  hook.onStagingWrite = undefined
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

afterAll(() => {
  fs.rmSync(lockHome, { recursive: true, force: true })
})

function tempHome(): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "rove-cas-"))
  tempDirs.push(home)
  return home
}

function interleaveOnStagingWrite(file: string, foreign: () => void): void {
  let fired = false
  hook.onStagingWrite = (p) => {
    if (fired || !p.startsWith(`${file}.rove-`)) return
    fired = true
    foreign()
  }
}

describe("trustClaudeWorktree under a concurrent writer", () => {
  it("keeps a permission claude granted mid-merge instead of writing a stale doc over it", () => {
    const home = tempHome()
    const file = path.join(home, ".claude.json")
    fs.writeFileSync(file, JSON.stringify({ projects: { "/repo": { allowedTools: ["Read"] } } }))

    interleaveOnStagingWrite(file, () => {
      fs.writeFileSync(file, JSON.stringify({ projects: { "/repo": { allowedTools: ["Read", "Bash(git *)"] } } }))
    })

    trustClaudeWorktree("/wt/task-1", home)

    const doc = JSON.parse(fs.readFileSync(file, "utf8")) as {
      projects: Record<string, { allowedTools?: string[]; hasTrustDialogAccepted?: boolean }>
    }
    expect(doc.projects["/repo"].allowedTools).toEqual(["Read", "Bash(git *)"])
    expect(doc.projects["/wt/task-1"].hasTrustDialogAccepted).toBe(true)
  })
})

describe("updateSharedJson under a concurrent writer", () => {
  it("merges onto the winner's bytes rather than clobbering them", async () => {
    const home = tempHome()
    const file = path.join(home, "settings.json")
    fs.writeFileSync(file, JSON.stringify({ hooks: {} }))

    interleaveOnStagingWrite(file, () => {
      fs.writeFileSync(file, JSON.stringify({ hooks: {}, userSetting: "do not lose me" }))
    })

    await updateSharedJson(
      file,
      (raw) => (raw === undefined ? {} : (JSON.parse(raw) as Record<string, unknown>)),
      (doc) => JSON.stringify({ ...doc, rove: true }),
    )

    const doc = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>
    expect(doc.userSetting).toBe("do not lose me")
    expect(doc.rove).toBe(true)
  })

  it("leaves no staging files behind", async () => {
    const home = tempHome()
    const file = path.join(home, "settings.json")
    await updateSharedJson(
      file,
      (raw) => (raw === undefined ? {} : (JSON.parse(raw) as Record<string, unknown>)),
      (doc) => JSON.stringify({ ...doc, rove: true }),
    )
    expect(fs.readdirSync(home)).toEqual(["settings.json"])
  })
})

describe("staging path", () => {
  it("differs between two calls in the same process", () => {
    const home = tempHome()
    const file = path.join(home, "settings.json")
    const staged: string[] = []
    hook.onStagingWrite = (p) => staged.push(p)
    const write = (key: string) =>
      updateSharedJsonSync(
        file,
        (raw) => (raw === undefined ? {} : (JSON.parse(raw) as Record<string, unknown>)),
        (doc) => JSON.stringify({ ...doc, [key]: true }),
      )
    write("a")
    write("b")
    const ours = staged.filter((p) => p.startsWith(`${file}.rove-`))
    expect(new Set(ours).size).toBe(2)
  })

  it("leaves no staging file behind once two writers are done", async () => {
    const home = tempHome()
    const file = path.join(home, "settings.json")
    const write = (key: string) =>
      updateSharedJson(
        file,
        (raw) => (raw === undefined ? {} : (JSON.parse(raw) as Record<string, unknown>)),
        (doc) => JSON.stringify({ ...doc, [key]: true }),
      )
    await Promise.all([write("a"), write("b")])
    expect(fs.readdirSync(home)).toEqual(["settings.json"])
  })
})

describe("cross-process lock", () => {
  it("serializes two Rove writers so neither loses the other's key", async () => {
    const home = tempHome()
    const file = path.join(home, "settings.json")
    fs.writeFileSync(file, "{}")
    const write = (key: string) =>
      updateSharedJson(
        file,
        (raw) => (raw === undefined ? {} : (JSON.parse(raw) as Record<string, unknown>)),
        (doc) => {
          const end = Date.now() + 20
          while (Date.now() < end) {}
          return JSON.stringify({ ...doc, [key]: true })
        },
      )
    await Promise.all([write("a"), write("b")])
    const doc = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>
    expect(doc).toEqual({ a: true, b: true })
  })

  it("releases the lock so a later write is not blocked by the previous one", async () => {
    const home = tempHome()
    const file = path.join(home, "settings.json")
    const write = (key: string) =>
      updateSharedJson(
        file,
        (raw) => (raw === undefined ? {} : (JSON.parse(raw) as Record<string, unknown>)),
        (doc) => JSON.stringify({ ...doc, [key]: true }),
      )
    await write("first")
    await write("second")
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual({ first: true, second: true })
  })
})

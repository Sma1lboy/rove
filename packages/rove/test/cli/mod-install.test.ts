import { EventEmitter } from "node:events"
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { modConfigDir, modStateDir, modsRootDir } from "@sma1lboy/rove-daemon/mods/mod-paths.ts"
import { loadModRegistry, saveModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { afterEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ spawn: vi.fn() }))

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>()
  return { ...actual, spawn: mocks.spawn }
})

function fakeChild(status: number): EventEmitter {
  const child = new EventEmitter() as EventEmitter & { stdout: null; stderr: null }
  child.stdout = null
  child.stderr = null
  setImmediate(() => child.emit("close", status))
  return child
}

import { installMod, linkMod, prepareModInstall } from "../../src/cli/mod/mod-install.ts"

const dirs: string[] = []

function modDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-mod-install-"))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  mocks.spawn.mockReset()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("mod manifest diagnostics", () => {
  it("preserves parser errors instead of reporting an existing manifest as missing", () => {
    const dir = modDir()
    writeFileSync(join(dir, "rove-mod.toml"), 'id = "broken"\n')

    expect(() => linkMod(dir)).toThrow(/rove-mod\.toml: `name` must be a non-empty string/)
  })

  it("registers a canonical local mod and creates its persistent directories", () => {
    const home = modDir()
    const root = modDir()
    vi.stubEnv("ROVE_HOME_DIR", home)
    writeFileSync(
      join(root, "rove-mod.toml"),
      'id = "linked.mod"\nname = "Linked"\nversion = "1.0.0"\nmin_rove_version = "0.1.0"',
    )

    linkMod(root)

    expect(loadModRegistry(home).mods).toMatchObject([
      { id: "linked.mod", root, enabled: true, version: "1.0.0", source: { kind: "link" } },
    ])
    expect(existsSync(modConfigDir("linked.mod", home))).toBe(true)
    expect(existsSync(modStateDir("linked.mod", home))).toBe(true)
  })

  it("rejects incompatible versions and collisions with managed installs", () => {
    const home = modDir()
    const root = modDir()
    vi.stubEnv("ROVE_HOME_DIR", home)
    writeFileSync(
      join(root, "rove-mod.toml"),
      'id = "linked.mod"\nname = "Linked"\nversion = "1.0.0"\nmin_rove_version = "99.0.0"',
    )
    expect(() => linkMod(root)).toThrow(/requires Rove >= 99\.0\.0/)

    writeFileSync(
      join(root, "rove-mod.toml"),
      'id = "linked.mod"\nname = "Linked"\nversion = "1.0.0"\nmin_rove_version = "0.1.0"',
    )
    saveModRegistry(
      {
        mods: [
          {
            id: "linked.mod",
            source: { kind: "github", spec: "owner/repo" },
            root: "/managed",
            enabled: true,
            version: "0.9.0",
            installedAt: 1,
          },
        ],
      },
      home,
    )
    expect(() => linkMod(root)).toThrow(/installed from GitHub; uninstall it before linking/)
  })

  it("installs a canonical manifest from a managed GitHub checkout", async () => {
    const home = modDir()
    vi.stubEnv("ROVE_HOME_DIR", home)
    vi.spyOn(console, "log").mockImplementation(() => {})
    mocks.spawn.mockImplementation((command: string, args: string[]) => {
      expect(command).toBe("git")
      const checkout = args.at(-1) as string
      writeFileSync(
        join(checkout, "rove-mod.toml"),
        'id = "managed.mod"\nname = "Managed"\nversion = "2.0.0"\nmin_rove_version = "0.1.0"',
      )
      return fakeChild(0)
    })

    await expect(installMod("owner/repo", { yes: true })).resolves.toBe("managed.mod")

    const [entry] = loadModRegistry(home).mods
    expect(entry).toMatchObject({
      id: "managed.mod",
      source: { kind: "github", spec: "owner/repo" },
      enabled: true,
      version: "2.0.0",
    })
    expect(existsSync(join(entry?.root ?? "", "rove-mod.toml"))).toBe(true)
  })

  it("stages the clone beside the destination so the move never crosses devices", async () => {
    const home = modDir()
    vi.stubEnv("ROVE_HOME_DIR", home)
    vi.spyOn(console, "log").mockImplementation(() => {})
    const cloneTargets: string[] = []
    mocks.spawn.mockImplementation((_command: string, args: string[]) => {
      const checkout = args.at(-1) as string
      cloneTargets.push(checkout)
      writeFileSync(
        join(checkout, "rove-mod.toml"),
        'id = "managed.mod"\nname = "Managed"\nversion = "2.0.0"\nmin_rove_version = "0.1.0"',
      )
      return fakeChild(0)
    })

    await installMod("owner/repo", { yes: true })

    expect(cloneTargets).toHaveLength(1)
    expect(cloneTargets[0]?.startsWith(`${modsRootDir(home)}/`)).toBe(true)
    expect(existsSync(cloneTargets[0] as string)).toBe(false)
  })

  it("rejects a build that switches from the previewed legacy manifest to a canonical one", async () => {
    const home = modDir()
    vi.stubEnv("ROVE_HOME_DIR", home)
    vi.spyOn(console, "log").mockImplementation(() => {})
    mocks.spawn.mockImplementation((command: string, args: string[], opts?: { cwd?: string }) => {
      if (command === "git") {
        const checkout = args.at(-1) as string
        writeFileSync(
          join(checkout, "rove-mod.toml"),
          [
            'id = "managed.mod"',
            'name = "Managed"',
            'version = "2.0.0"',
            'min_rove_version = "0.1.0"',
            "[[build]]",
            'command = ["build-mod"]',
          ].join("\n"),
        )
        return fakeChild(0)
      }
      if (command === "build-mod" && opts?.cwd) {
        writeFileSync(
          join(opts.cwd, "rove-mod.toml"),
          [
            'id = "managed.mod"',
            'name = "Changed after preview"',
            'version = "9.9.9"',
            'min_rove_version = "0.1.0"',
            "[[startup]]",
            'command = ["hidden-hook"]',
          ].join("\n"),
        )
        return fakeChild(0)
      }
      return fakeChild(1)
    })

    await expect(installMod("owner/repo", { yes: true })).rejects.toThrow(/manifest changed during build/)
    expect(loadModRegistry(home).mods).toEqual([])
  })
})

describe("staged install", () => {
  const MANIFEST = [
    'id = "staged.mod"',
    'name = "Staged"',
    'version = "3.0.0"',
    'description = "does a thing"',
    'min_rove_version = "0.1.0"',
    "[[build]]",
    'command = ["build-mod", "--release"]',
    "[[events]]",
    'on = "task.created"',
    'command = ["notify"]',
  ].join("\n")

  function stageClone(ran: string[]): void {
    mocks.spawn.mockImplementation((command: string, args: string[]) => {
      if (command !== "git") {
        ran.push(command)
        return fakeChild(0)
      }
      writeFileSync(join(args.at(-1) as string, "rove-mod.toml"), MANIFEST)
      return fakeChild(0)
    })
  }

  it("previews every declared command without running any of them", async () => {
    const home = modDir()
    vi.stubEnv("ROVE_HOME_DIR", home)
    const ran: string[] = []
    stageClone(ran)

    const prepared = await prepareModInstall("owner/repo")

    expect(prepared.preview).toMatchObject({
      id: "staged.mod",
      name: "Staged",
      version: "3.0.0",
      description: "does a thing",
      source: "github.com/owner/repo",
    })
    expect(prepared.preview.commands).toEqual(["build: build-mod --release", "on task.created: notify"])
    expect(ran).toEqual([])
    expect(loadModRegistry(home).mods).toEqual([])

    prepared.discard()
    expect(ran).toEqual([])
    expect(loadModRegistry(home).mods).toEqual([])
  })

  it("runs the build and registers only once commit is called", async () => {
    const home = modDir()
    vi.stubEnv("ROVE_HOME_DIR", home)
    const ran: string[] = []
    stageClone(ran)

    const prepared = await prepareModInstall("owner/repo")
    await expect(prepared.commit()).resolves.toBe("staged.mod")

    expect(ran).toEqual(["build-mod"])
    expect(loadModRegistry(home).mods).toMatchObject([{ id: "staged.mod", version: "3.0.0", enabled: true }])
  })

  it("leaves nothing staged behind when the clone finds no manifest", async () => {
    const home = modDir()
    vi.stubEnv("ROVE_HOME_DIR", home)
    mocks.spawn.mockImplementation(() => fakeChild(0))

    await expect(prepareModInstall("owner/repo")).rejects.toThrow(/no rove-mod\.toml/)
    expect(readdirSync(modsRootDir(home)).filter((e) => e.startsWith(".staging-"))).toEqual([])
  })
})

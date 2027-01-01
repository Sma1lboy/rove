import { describe, expect, test } from "bun:test"
import { homedir } from "node:os"
import type { ModRowView } from "@sma1lboy/rove-client/lib/mods-core.ts"
import type { EngineStatus } from "@sma1lboy/rove-core/engine/routing/engine-status.ts"
import type { BuiltinModId } from "@sma1lboy/rove-daemon/mods/builtin-mods.ts"
import { UsageStore } from "../src/feeds/usage-store.ts"
import { type EngineDeps, createEngineOps } from "../src/ops/settings/settings-engines.ts"
import { type SettingsDeps, createSettingsOps, installFailure } from "../src/ops/settings/settings.ts"
import { run } from "./ops-harness.ts"

function settingsDeps(over: Partial<SettingsDeps> = {}): { deps: SettingsDeps; toggled: [string, boolean][] } {
  const toggled: [string, boolean][] = []
  const mods = new Set<BuiltinModId>()
  const deps: SettingsDeps = {
    usage: new UsageStore(),
    bridgeVersion: "0.9.240",
    engineName: (id) => id.toUpperCase(),
    listMods: () => [],
    modIds: () => ["notes"],
    setModEnabled: (id, enabled) => toggled.push([id, enabled]),
    installMod: async () => {},
    market: async () => ({ entries: [], offline: false }),
    removeMod: () => ({ linked: false }),
    installedMods: () => [...mods],
    setModInstalled: (id, installed) => (installed ? mods.add(id) : mods.delete(id)),
    ...over,
  }
  return { deps, toggled }
}

describe("usage.get", () => {
  test("no snapshot yet is null, not zero meters; a snapshot survives JSON with names and windows", async () => {
    const { deps } = settingsDeps()
    const ops = createSettingsOps(deps)
    expect((await run(ops, "usage.get", {})).result).toEqual({ usage: null })
    deps.usage.set(
      new Map([
        ["codex", { capturedAt: 5, windows: [{ kind: "session", label: "5h", percent: 80, resetsAt: null }] }],
        ["claude", { capturedAt: 9, windows: [{ kind: "week", label: "7d", percent: 96, resetsAt: 1_000 }] }],
      ]),
    )
    const wire = JSON.parse(JSON.stringify((await run(ops, "usage.get", {})).result))
    expect(wire).toEqual({
      usage: [
        {
          vendor: "claude",
          name: "CLAUDE",
          capturedAt: 9,
          windows: [{ kind: "week", label: "7d", percent: 96, resetsAt: 1_000 }],
        },
        {
          vendor: "codex",
          name: "CODEX",
          capturedAt: 5,
          windows: [{ kind: "session", label: "5h", percent: 80, resetsAt: null }],
        },
      ],
    })
  })

  test("an empty snapshot (daemon answered, no engine reports quota) is an empty list", async () => {
    const { deps } = settingsDeps()
    deps.usage.set(new Map())
    expect((await run(createSettingsOps(deps), "usage.get", {})).result).toEqual({ usage: [] })
  })

  test("with taskId+tabId it adds that session's context reading; no reading is null, not zero", async () => {
    const { deps } = settingsDeps()
    deps.usage.setContext(new Map([["t1::tab-1", { contextTokens: 50_000, contextWindowTokens: 200_000 }]]))
    const ops = createSettingsOps(deps)
    expect((await run(ops, "usage.get", { taskId: "t1", tabId: "tab-1" })).result).toEqual({
      usage: null,
      context: { contextTokens: 50_000, contextWindowTokens: 200_000 },
    })
    expect((await run(ops, "usage.get", { taskId: "t1", tabId: "tab-2" })).result).toEqual({
      usage: null,
      context: null,
    })
  })
})

describe("daemon.info", () => {
  test("a bridge older than the daemon is stale; one that is newer or the same is not", async () => {
    const ops = createSettingsOps(settingsDeps().deps)
    const old = await run<{ stale: boolean; daemonVersion: string }>(
      ops,
      "daemon.info",
      {},
      {
        "daemon.status": { roveVersion: "0.9.300", uptimeMs: 5, taskCount: 3 },
      },
    )
    expect(old.result).toMatchObject({ stale: true, daemonVersion: "0.9.300", bridgeVersion: "0.9.240", taskCount: 3 })
    const same = await run<{ stale: boolean }>(ops, "daemon.info", {}, { "daemon.status": { roveVersion: "0.9.240" } })
    expect(same.result.stale).toBe(false)
    const newer = await run<{ stale: boolean }>(ops, "daemon.info", {}, { "daemon.status": { roveVersion: "0.9.100" } })
    expect(newer.result.stale).toBe(false)
    expect(same.calls).toEqual([{ kind: "rpc", name: "daemon.status", payload: {} }])
  })

  test("a daemon that reports no version is unknown, never stale", async () => {
    const ops = createSettingsOps(settingsDeps().deps)
    const { result } = await run<{ stale: boolean; daemonVersion: string | null }>(
      ops,
      "daemon.info",
      {},
      { "daemon.status": {} },
    )
    expect(result).toMatchObject({ stale: false, daemonVersion: null })
  })
})

describe("mods and feedback", () => {
  test("only an installed mod id can be switched, and the switch is destructive", async () => {
    const { deps, toggled } = settingsDeps()
    const ops = createSettingsOps(deps)
    expect(ops["plugin.setEnabled"]?.destructive).toBe(true)
    await run(ops, "plugin.setEnabled", { id: "notes", enabled: false })
    expect(toggled).toEqual([["notes", false]])
    await expect(run(ops, "plugin.setEnabled", { id: "ghost", enabled: true })).rejects.toThrow("not an installed mod")
    await expect(run(ops, "plugin.setEnabled", { id: "../notes", enabled: true })).rejects.toThrow(
      "not an installed mod",
    )
    await expect(run(ops, "plugin.setEnabled", { id: "notes", enabled: "on" })).rejects.toThrow("boolean")
    expect(toggled).toHaveLength(1)
  })

  test("a first-party mod lists as not installed until installed, and only its ids are accepted", async () => {
    const ops = createSettingsOps(settingsDeps().deps)
    const listed = async () =>
      (await run<{ mods: { id: string; installed: boolean }[] }>(ops, "builtinMods.list", {})).result.mods
    expect(await listed()).toMatchObject([
      { id: "kanban", installed: false },
      { id: "issues", installed: false },
      { id: "magpie", installed: false },
    ])
    await run(ops, "builtinMod.setInstalled", { id: "kanban", installed: true })
    expect((await listed()).map((m) => [m.id, m.installed])).toEqual([
      ["kanban", true],
      ["issues", false],
      ["magpie", false],
    ])
    await expect(run(ops, "builtinMod.setInstalled", { id: "notes", installed: true })).rejects.toThrow(
      "not a first-party mod",
    )
  })

  test("a mod installs from an owner/repo spec only, and only an installed one can be removed", async () => {
    const installed: string[] = []
    const removed: string[] = []
    const { deps } = settingsDeps({
      installMod: async (spec) => void installed.push(spec),
      removeMod: (id) => {
        removed.push(id)
        return { linked: true }
      },
    })
    const ops = createSettingsOps(deps)
    await run(ops, "plugin.install", { spec: "you/mods/board" })
    await expect(run(ops, "plugin.install", { spec: "--yes" })).rejects.toThrow("owner/repo")
    await expect(run(ops, "plugin.install", { spec: "you/mods; rm -rf ~" })).rejects.toThrow("owner/repo")
    expect(installed).toEqual(["you/mods/board"])
    expect((await run(ops, "plugin.remove", { id: "notes" })).result).toEqual({ id: "notes", linked: true })
    await expect(run(ops, "plugin.remove", { id: "ghost" })).rejects.toThrow("not an installed mod")
    expect(removed).toEqual(["notes"])
  })

  test("the market marks what is already installed and says when GitHub was unreachable", async () => {
    const deps = settingsDeps({
      listMods: () => [{ id: "rove.notify", linked: false, source: "Sma1lboy/rove-mods/notify" } as ModRowView],
      market: async () => ({
        offline: true,
        entries: [
          { ref: "sma1lboy/rove-mods/notify", desc: "Notifications", firstParty: true },
          { ref: "you/board", desc: "A board", stars: 3 },
        ],
      }),
    }).deps
    expect((await run(createSettingsOps(deps), "plugins.market", {})).result).toEqual({
      offline: true,
      entries: [
        { ref: "sma1lboy/rove-mods/notify", desc: "Notifications", stars: null, firstParty: true, installed: true },
        { ref: "you/board", desc: "A board", stars: 3, firstParty: false, installed: false },
      ],
    })
  })

  test("the mod list drops install paths and manifest settings", async () => {
    const row: ModRowView = {
      id: "notes",
      name: "Notes",
      description: "Keeps notes",
      icon: "",
      version: "1.0.0",
      enabled: true,
      linked: true,
      source: "/Users/me/secret/path",
      declares: { actions: 1, events: 0, panes: 0, engines: 0, pages: 0, widgets: 0 },
      platformOk: true,
      hooksDeclared: true,
      lastRun: { at: 1, label: "startup", exitCode: 0, ok: true, running: false },
      settings: [],
      updateAvailable: false,
      pageErrors: [],
      builtIn: false,
    }
    const ops = createSettingsOps(settingsDeps({ listMods: () => [row] }).deps)
    const wire = JSON.stringify((await run(ops, "plugins.list", {})).result)
    expect(wire).toContain('{"plugins":[{"id":"notes"')
    expect(wire).not.toContain("secret")
  })

  test("feedback files one issue through the verb; kind must be bug, idea or question", async () => {
    const ops = createSettingsOps(settingsDeps().deps)
    expect(ops["feedback.send"]?.destructive).toBe(true)
    const { calls } = await run(ops, "feedback.send", { title: " slow board ", body: "it lags", kind: "idea" })
    expect(calls).toEqual([
      { kind: "verb", name: "feedback", payload: ["--title=slow board", "--body=it lags", "--kind=idea"] },
    ])
    await expect(run(ops, "feedback.send", { title: "t", body: "b", kind: "../x" })).rejects.toThrow("kind")
    await expect(run(ops, "feedback.send", { title: "", body: "b" })).rejects.toThrow("title")
  })
})

function engineHarness(initial: Record<string, unknown> = {}, installed: string[] = ["gemini"]) {
  const state: Record<string, unknown> = { ...initial }
  const touched: string[] = []
  const deps: EngineDeps = {
    load: () => ({ ...state }),
    update: (compute) => {
      for (const [key, value] of Object.entries(compute({ ...state }))) {
        if (value === undefined) delete state[key]
        else state[key] = value
      }
    },
    installed: async () => installed,
    programFound: async (program) => !program.includes("nope"),
    statuses: async (ids) =>
      ids.map(
        (vendor): EngineStatus => ({
          vendor,
          binary:
            vendor === "bob" ? { found: false, error: "not found on PATH" } : { found: true, path: `/bin/${vendor}` },
          account: vendor === "claude" ? { kind: "oauth", email: "me@example.com", organization: "acme" } : null,
        }),
      ),
    integrations: () => [],
    engineName: (id) => id,
    defaultCommand: (id) => [id, "--sandbox=none"],
    setUpState: async (id) => ({ state: id === "codex" ? "out" : "in" }),
    setUp: async (id) => void touched.push(`in ${id}`),
    takeOut: async (id) => void touched.push(`out ${id}`),
    setUpAll: async () => void touched.push("in all"),
    takeAllOut: async () => {
      touched.push("out all")
      return ["/left"]
    },
  }
  return { state, touched, ops: createEngineOps(deps) }
}

const ALL = ["claude", "codex", "copilot", "kimi", "pi", "omp", "bob"]

describe("engines.settings", () => {
  test("says how Rove is set up in each engine, and takes it out of or puts it into the one named", async () => {
    const { ops, touched } = engineHarness()
    const { result } = await run<{ engines: { id: string; setUp: { state: string } }[] }>(ops, "engines.settings", {})
    expect(result.engines.filter((e) => e.setUp.state === "out").map((e) => e.id)).toEqual(["codex"])
    await run(ops, "engine.takeOut", { id: "claude" })
    await run(ops, "engine.setUp", { id: "codex" })
    await expect(run(ops, "engine.takeOut", { id: "../x" })).rejects.toThrow()
    expect((await run(ops, "engine.takeOut", { all: true })).result).toEqual({ left: ["/left"] })
    await run(ops, "engine.setUp", { all: true })
    expect(touched).toEqual(["out claude", "in codex", "out all", "in all"])
  })

  test("lists built-ins, custom and detected engines with their launch command; no email", async () => {
    const { ops } = engineHarness({
      customEngineIds: ["mine"],
      "engineCommand.mine": "/opt/mine --api-key=SECRET",
      "engineProtocol.mine": "claude",
    })
    const { result } = await run<{ defaultId: string; engines: { id: string; binary: string; login: string }[] }>(
      ops,
      "engines.settings",
      {},
    )
    expect(result.engines.map((e) => e.id)).toEqual([...ALL, "mine", "gemini"])
    expect(result.defaultId).toBe("claude")
    const wire = JSON.stringify(result)
    expect(wire).not.toContain("me@example.com")
    expect(result.engines.find((e) => e.id === "mine")).toMatchObject({
      binary: "/opt/mine",
      command: "/opt/mine --api-key=SECRET",
      commandIsOwn: true,
      custom: true,
      protocol: "claude",
    })
    expect(result.engines.find((e) => e.id === "claude")?.login).toBe("yes")
    expect(result.engines.find((e) => e.id === "codex")?.login).toBe("unknown")
  })

  test("every built-in engine carries the command that installs it; other engines carry none", async () => {
    const { ops } = engineHarness({ customEngineIds: ["mine"] })
    const { result } = await run<{ engines: { id: string; install: string | null }[] }>(ops, "engines.settings", {})
    expect(result.engines.filter((e) => e.install === null).map((e) => e.id)).toEqual(["mine", "gemini"])
    expect(result.engines.find((e) => e.id === "bob")?.install).toBe("npm install -g @ibm/bob")
  })

  test("names what a renamed engine was called, and nothing for a seeded custom name", async () => {
    const { ops } = engineHarness({
      customEngineIds: ["my-agent"],
      "engineName.my-agent": "My Agent",
      "engineName.codex": "Work Codex",
    })
    const { result } = await run<{ engines: { id: string; renamedFrom: string | null }[] }>(ops, "engines.settings", {})
    const by = (id: string) => result.engines.find((e) => e.id === id)?.renamedFrom
    expect(by("codex")).toBe("Codex")
    expect(by("claude")).toBeNull()
    expect(by("my-agent")).toBeNull()
  })

  test("an order dragged in Settings puts those engines first and is what the list returns", async () => {
    const { ops, state } = engineHarness({})
    await run(ops, "engine.setOrder", { ids: ["gemini", "claude"] })
    expect((state.engineOrder as string[]).slice(0, 2)).toEqual(["gemini", "claude"])
    const { result } = await run<{ defaultId: string; engines: { id: string }[] }>(ops, "engines.settings", {})
    expect(result.engines.slice(0, 2).map((e) => e.id)).toEqual(["gemini", "claude"])
    await run(ops, "engine.setOrder", { ids: ["codex"] })
    const reordered = await run<{ defaultId: string }>(ops, "engines.settings", {})
    expect(reordered.result.defaultId).toBe("claude")
    await expect(run(ops, "engine.setOrder", { ids: ["nope"] })).rejects.toThrow("not a listed engine")
  })
})

describe("engine switches keep the section's invariants", () => {
  test("switching the default off hands it to the next enabled engine", async () => {
    const { ops, state } = engineHarness({ defaultVendor: "claude" })
    await run(ops, "engine.setEnabled", { id: "claude", enabled: false })
    expect(state.disabledEngineIds).toEqual(["claude"])
    expect(state.defaultVendor).toBe("codex")
  })

  test("two clients switching different engines off at once both stick", async () => {
    const { ops, state } = engineHarness({ defaultVendor: "claude" })
    await Promise.all([
      run(ops, "engine.setEnabled", { id: "codex", enabled: false }),
      run(ops, "engine.setEnabled", { id: "gemini", enabled: false }),
    ])
    expect(new Set(state.disabledEngineIds as string[])).toEqual(new Set(["codex", "gemini"]))
  })

  test("the last enabled engine stays on", async () => {
    const off = ALL.filter((id) => id !== "bob")
    const { ops, state } = engineHarness({ disabledEngineIds: [...off, "gemini"], defaultVendor: "bob" })
    await expect(run(ops, "engine.setEnabled", { id: "bob", enabled: false })).rejects.toThrow("last enabled engine")
    expect(state.disabledEngineIds).toEqual([...off, "gemini"])
  })

  test("uninstalled built-ins never count as a remaining enabled engine or take over as default", async () => {
    const off = ALL.filter((id) => id !== "claude" && id !== "bob")
    const { ops, state } = engineHarness({ disabledEngineIds: [...off, "gemini"], defaultVendor: "claude" })
    await expect(run(ops, "engine.setEnabled", { id: "claude", enabled: false })).rejects.toThrow("last enabled engine")
    expect(state.defaultVendor).toBe("claude")
  })

  test("a detected engine can go off while another default stays, but never the only one that can be default", async () => {
    const { ops, state } = engineHarness({ defaultVendor: "claude" })
    await run(ops, "engine.setEnabled", { id: "gemini", enabled: false })
    expect(state.disabledEngineIds).toEqual(["gemini"])
    const lone = engineHarness({ disabledEngineIds: ALL.filter((id) => id !== "pi"), defaultVendor: "pi" })
    await expect(run(lone.ops, "engine.setEnabled", { id: "pi", enabled: false })).rejects.toThrow("default")
  })

  test("choosing a switched-off engine as default switches it back on", async () => {
    const { ops, state } = engineHarness({ disabledEngineIds: ["codex", "kimi"] })
    await run(ops, "engine.setDefault", { id: "codex" })
    expect(state.defaultVendor).toBe("codex")
    expect(state.disabledEngineIds).toEqual(["kimi"])
  })

  test("a detected-only engine cannot be the default, an unlisted id is refused", async () => {
    const { ops, state } = engineHarness()
    await expect(run(ops, "engine.setDefault", { id: "gemini" })).rejects.toThrow("cannot be the default")
    await expect(run(ops, "engine.setEnabled", { id: "evil; rm", enabled: false })).rejects.toThrow(
      "not a listed engine",
    )
    expect(state).toEqual({})
  })

  test("rename trims, blank clears, control characters and long names are refused", async () => {
    const { ops, state } = engineHarness()
    await run(ops, "engine.rename", { id: "codex", name: "  Fast one " })
    expect(state["engineName.codex"]).toBe("Fast one")
    await run(ops, "engine.rename", { id: "codex", name: "   " })
    expect("engineName.codex" in state).toBe(false)
    await expect(run(ops, "engine.rename", { id: "codex", name: "a\nb" })).rejects.toThrow("printable")
    await expect(run(ops, "engine.rename", { id: "codex", name: "x".repeat(61) })).rejects.toThrow("printable")
  })

  test("add lists a custom agent whose program is on this computer, names it after the program when no name is given, and refuses one that is not there", async () => {
    const { ops, state } = engineHarness()
    const { result } = await run<{ id: string }>(ops, "engine.add", {
      name: " My Agent ",
      command: " my-agent   --fast ",
    })
    expect(result.id).toBe("my-agent")
    expect(state).toMatchObject({
      customEngineIds: ["my-agent"],
      "engineCommand.my-agent": "my-agent --fast",
      "engineName.my-agent": "My Agent",
    })
    const icon = "data:image/png;base64,iVBORw0KGgo="
    const bare = await run<{ id: string; name: string }>(ops, "engine.add", {
      command: "/opt/tools/aider.sh --yes",
      image: icon,
    })
    expect(bare.result).toMatchObject({ id: "aider", name: "aider" })
    expect(state["engineIcon.aider"]).toBe(icon)
    expect((await run<{ id: string }>(ops, "engine.add", { name: "Codex", command: "codex2" })).result.id).toBe(
      "codex-2",
    )
    await expect(run(ops, "engine.add", { command: "nope --x" })).rejects.toMatchObject({
      code: "NO_PROGRAM",
      detail: { program: "nope" },
    })
    await expect(run(ops, "engine.add", { command: '"/no where/nope" -x' })).rejects.toMatchObject({
      detail: { program: "/no where/nope" },
    })
    await run(ops, "engine.add", { command: "~/tools/mine --yes" })
    expect(state["engineCommand.mine"]).toBe(`${homedir()}/tools/mine --yes`)
    await expect(run(ops, "engine.add", { command: "~/tools/nope" })).rejects.toMatchObject({
      detail: { program: "~/tools/nope" },
    })
    expect(state.customEngineIds).toEqual(["my-agent", "aider", "codex-2", "mine"])
    await expect(run(ops, "engine.add", { name: "x", command: " " })).rejects.toThrow("command")
  })

  test("setCommand keeps a launch command, blank or the default clears, control characters are refused", async () => {
    const { ops, state } = engineHarness()
    await run(ops, "engine.setCommand", { id: "codex", command: "  codex   --model  fast " })
    expect(state["engineCommand.codex"]).toBe("codex --model fast")
    const { result } = await run<{ engines: { id: string; command: string; commandIsOwn: boolean }[] }>(
      ops,
      "engines.settings",
      {},
    )
    expect(result.engines.find((e) => e.id === "codex")).toMatchObject({
      command: "codex --model fast",
      commandIsOwn: true,
    })
    await run(ops, "engine.setCommand", { id: "codex", command: "codex --sandbox=none" })
    expect("engineCommand.codex" in state).toBe(false)
    await run(ops, "engine.setCommand", { id: "codex", command: "x" })
    await run(ops, "engine.setCommand", { id: "codex", command: "  " })
    expect("engineCommand.codex" in state).toBe(false)
    await expect(run(ops, "engine.setCommand", { id: "codex", command: "codex\u0007rm" })).rejects.toThrow("printable")
    await expect(run(ops, "engine.setCommand", { id: "nope", command: "x" })).rejects.toThrow("not a listed engine")
  })

  test("setIcon keeps a PNG data URL, blank clears, anything else is refused", async () => {
    const { ops, state } = engineHarness()
    await run(ops, "engine.setIcon", { id: "codex", image: "data:image/png;base64,iVBORw0KGgo=" })
    expect(state["engineIcon.codex"]).toBe("data:image/png;base64,iVBORw0KGgo=")
    await run(ops, "engine.setIcon", { id: "codex", image: "" })
    expect("engineIcon.codex" in state).toBe(false)
    await expect(run(ops, "engine.setIcon", { id: "codex", image: "javascript:alert(1)" })).rejects.toThrow("PNG")
    await expect(
      run(ops, "engine.setIcon", { id: "codex", image: `data:image/png;base64,${"A".repeat(200_000)}` }),
    ).rejects.toThrow("PNG")
  })

  test("reset on a built-in drops its overrides only; on a custom engine it removes it everywhere", async () => {
    const { ops, state } = engineHarness({
      customEngineIds: ["mine"],
      disabledEngineIds: ["mine", "kimi"],
      defaultVendor: "mine",
      "engineCommand.codex": "/opt/codex",
      "engineName.codex": "Fast",
      "engineCommand.mine": "/opt/mine",
      "engineName.mine": "Mine",
      "engineProtocol.mine": "claude",
    })
    expect((await run(ops, "engine.reset", { id: "codex" })).result).toEqual({ id: "codex", removed: false })
    expect(state["engineCommand.codex"]).toBeUndefined()
    expect(state.customEngineIds).toEqual(["mine"])
    expect((await run(ops, "engine.reset", { id: "mine" })).result).toEqual({ id: "mine", removed: true })
    expect(state).not.toHaveProperty(["engineCommand.mine"])
    expect(state).not.toHaveProperty(["engineName.mine"])
    expect(state).not.toHaveProperty(["engineProtocol.mine"])
    expect(state.customEngineIds).toEqual([])
    expect(state.disabledEngineIds).toEqual(["kimi"])
  })

  test("removing the default custom engine hands the default on; removing the only enabled engine is refused", async () => {
    const handoff = engineHarness({ customEngineIds: ["mine"], defaultVendor: "mine" })
    await run(handoff.ops, "engine.reset", { id: "mine" })
    expect(handoff.state.defaultVendor).toBe("claude")
    const only = engineHarness({
      customEngineIds: ["mine"],
      disabledEngineIds: [...ALL, "gemini"],
      defaultVendor: "mine",
    })
    await expect(run(only.ops, "engine.reset", { id: "mine" })).rejects.toThrow("last enabled engine")
    expect(only.state.customEngineIds).toEqual(["mine"])
  })

  test("a profile is saved under its engine, keeps hand-written env on edit, and is listed and removed by name", async () => {
    const { ops, state } = engineHarness({
      engineProfiles: { work: { vendor: "claude", env: { ANTHROPIC_BASE_URL: "http://x" } } },
    })
    await run(ops, "engine.profile.save", { id: "claude", name: "work", description: "team seat" })
    await run(ops, "engine.profile.save", { id: "codex", name: "side" })
    expect(state.engineProfiles).toEqual({
      work: { vendor: "claude", env: { ANTHROPIC_BASE_URL: "http://x" }, description: "team seat" },
      side: { vendor: "codex" },
    })
    const listed = (await run(ops, "engines.settings", {})).result as {
      engines: { id: string; profilable: boolean; profiles: unknown[] }[]
    }
    expect(listed.engines.find((e) => e.id === "claude")?.profiles).toEqual([
      { name: "work", description: "team seat" },
    ])
    await expect(run(ops, "engine.profile.save", { id: "codex", name: "work" })).rejects.toThrow("belongs to claude")
    await expect(run(ops, "engine.profile.save", { id: "claude", name: "../x" })).rejects.toThrow("profile name")
    await run(ops, "engine.profile.remove", { name: "work" })
    await run(ops, "engine.profile.remove", { name: "side" })
    expect(state).not.toHaveProperty(["engineProfiles"])
  })

  test("every engine write is destructive", () => {
    const { ops } = engineHarness()
    const harmless = Object.entries(ops)
      .filter(([, spec]) => !spec.destructive)
      .map(([name]) => name)
      .sort()
    expect(harmless).toEqual(["engines.settings"])
  })
})

test("a failed mod install says why, not the usage hint printed after it", () => {
  const hint = "Run rove mod --help for usage."
  const why = "git could not clone github.com/o/r; check the name, your network and that you can read it"
  expect(installFailure(`fatal: could not read Username\nrove mod: ${why}\n${hint}\n`)).toBe(why)
  expect(installFailure("spawn rove ENOENT")).toBe("spawn rove ENOENT")
})

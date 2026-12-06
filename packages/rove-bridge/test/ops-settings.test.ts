import { describe, expect, test } from "bun:test"
import type { PluginRowView } from "@sma1lboy/rove-client/lib/plugins-core.ts"
import type { EngineStatus } from "@sma1lboy/rove-core/engine/engine-status.ts"
import type { BuiltinModId } from "@sma1lboy/rove-daemon/plugins/builtin-mods"
import { insightOps } from "../src/ops/insight.ts"
import { type EngineDeps, createEngineOps } from "../src/ops/settings-engines.ts"
import { type SettingsDeps, createSettingsOps } from "../src/ops/settings.ts"
import type { Args, BridgeApi, OpTable } from "../src/ops/types.ts"
import { UsageStore } from "../src/usage-store.ts"

type Call = { kind: "verb" | "rpc"; name: string; payload: unknown }

function fakeApi(replies: Record<string, unknown> = {}): { api: BridgeApi; calls: Call[] } {
  const calls: Call[] = []
  const api: BridgeApi = {
    async verb(name, argv) {
      calls.push({ kind: "verb", name, payload: argv })
      return (replies[name] ?? {}) as never
    },
    async rpc(name, payload) {
      calls.push({ kind: "rpc", name, payload })
      return (replies[name] ?? {}) as never
    },
  }
  return { api, calls }
}

async function run<T = unknown>(table: OpTable, op: string, args: Args, replies: Record<string, unknown> = {}) {
  const spec = table[op]
  if (!spec) throw new Error(`no op ${op}`)
  const { api, calls } = fakeApi(replies)
  const result = (await spec.run(args, { api })) as T
  return { result, calls }
}

function settingsDeps(over: Partial<SettingsDeps> = {}): { deps: SettingsDeps; toggled: [string, boolean][] } {
  const toggled: [string, boolean][] = []
  const mods = new Set<BuiltinModId>()
  const deps: SettingsDeps = {
    usage: new UsageStore(),
    bridgeVersion: "0.9.240",
    engineName: (id) => id.toUpperCase(),
    listPlugins: () => [],
    pluginIds: () => ["notes"],
    setPluginEnabled: (id, enabled) => toggled.push([id, enabled]),
    installPlugin: async () => {},
    market: async () => ({ entries: [], offline: false }),
    removePlugin: () => ({ linked: false }),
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
    deps.usage.setContext(
      new Map([["t1::tab-1", { contextTokens: 50_000, contextWindowTokens: 200_000, inputTokens: 900 }]]),
    )
    const ops = createSettingsOps(deps)
    expect((await run(ops, "usage.get", { taskId: "t1", tabId: "tab-1" })).result).toEqual({
      usage: null,
      context: { contextTokens: 50_000, contextWindowTokens: 200_000, inputTokens: 900 },
    })
    expect((await run(ops, "usage.get", { taskId: "t1", tabId: "tab-2" })).result).toEqual({
      usage: null,
      context: null,
    })
  })
})

describe("daemon.info", () => {
  test("a daemon on another build than the bridge is stale; the same build is not", async () => {
    const ops = createSettingsOps(settingsDeps().deps)
    const old = await run<{ stale: boolean; daemonVersion: string }>(
      ops,
      "daemon.info",
      {},
      {
        "daemon.status": { roveVersion: "0.9.100", uptimeMs: 5, taskCount: 3 },
      },
    )
    expect(old.result).toMatchObject({ stale: true, daemonVersion: "0.9.100", bridgeVersion: "0.9.240", taskCount: 3 })
    const same = await run<{ stale: boolean }>(ops, "daemon.info", {}, { "daemon.status": { roveVersion: "0.9.240" } })
    expect(same.result.stale).toBe(false)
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

describe("plugins and feedback", () => {
  test("only an installed plugin id can be switched, and the switch is destructive", async () => {
    const { deps, toggled } = settingsDeps()
    const ops = createSettingsOps(deps)
    expect(ops["plugin.setEnabled"]?.destructive).toBe(true)
    await run(ops, "plugin.setEnabled", { id: "notes", enabled: false })
    expect(toggled).toEqual([["notes", false]])
    await expect(run(ops, "plugin.setEnabled", { id: "ghost", enabled: true })).rejects.toThrow(
      "not an installed plugin",
    )
    await expect(run(ops, "plugin.setEnabled", { id: "../notes", enabled: true })).rejects.toThrow(
      "not an installed plugin",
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
    ])
    await run(ops, "builtinMod.setInstalled", { id: "kanban", installed: true })
    expect((await listed()).map((m) => [m.id, m.installed])).toEqual([
      ["kanban", true],
      ["issues", false],
    ])
    await expect(run(ops, "builtinMod.setInstalled", { id: "notes", installed: true })).rejects.toThrow(
      "not a first-party mod",
    )
  })

  test("a mod installs from an owner/repo spec only, and only an installed one can be removed", async () => {
    const installed: string[] = []
    const removed: string[] = []
    const { deps } = settingsDeps({
      installPlugin: async (spec) => void installed.push(spec),
      removePlugin: (id) => {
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
    await expect(run(ops, "plugin.remove", { id: "ghost" })).rejects.toThrow("not an installed plugin")
    expect(removed).toEqual(["notes"])
  })

  test("the market marks what is already installed and says when GitHub was unreachable", async () => {
    const deps = settingsDeps({
      listPlugins: () => [
        { id: "rove.notify", linked: false, source: "Sma1lboy/rove-plugins/notify" } as PluginRowView,
      ],
      market: async () => ({
        offline: true,
        entries: [
          { ref: "sma1lboy/rove-plugins/notify", desc: "Notifications", firstParty: true },
          { ref: "you/board", desc: "A board", stars: 3 },
        ],
      }),
    }).deps
    expect((await run(createSettingsOps(deps), "plugins.market", {})).result).toEqual({
      offline: true,
      entries: [
        { ref: "sma1lboy/rove-plugins/notify", desc: "Notifications", stars: null, firstParty: true, installed: true },
        { ref: "you/board", desc: "A board", stars: 3, firstParty: false, installed: false },
      ],
    })
  })

  test("the plugin list drops install paths and manifest settings", async () => {
    const row: PluginRowView = {
      id: "notes",
      name: "Notes",
      description: "Keeps notes",
      icon: "",
      version: "1.0.0",
      enabled: true,
      linked: true,
      source: "/Users/me/secret/path",
      declares: { actions: 1, events: 0, panes: 0, engines: 0, pages: 0 },
      platformOk: true,
      hooksDeclared: true,
      lastRun: { at: 1, label: "startup", exitCode: 0, ok: true, running: false },
      settings: [],
      updateAvailable: false,
      pageErrors: [],
      builtIn: false,
    }
    const ops = createSettingsOps(settingsDeps({ listPlugins: () => [row] }).deps)
    const wire = JSON.stringify((await run(ops, "plugins.list", {})).result)
    expect(wire).toContain('"id":"notes"')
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
  const deps: EngineDeps = {
    load: () => ({ ...state }),
    update: (compute) => {
      for (const [key, value] of Object.entries(compute({ ...state }))) {
        if (value === undefined) delete state[key]
        else state[key] = value
      }
    },
    installed: async () => installed,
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
    installSkill: () => null,
    skillMissing: async () => [],
  }
  return { state, ops: createEngineOps(deps) }
}

const ALL = ["claude", "codex", "copilot", "kimi", "pi", "omp", "bob"]

describe("engines.settings", () => {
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

  test("every engine write is destructive", () => {
    const { ops } = engineHarness()
    const harmless = Object.entries(ops)
      .filter(([, spec]) => !spec.destructive)
      .map(([name]) => name)
      .sort()
    expect(harmless).toEqual(["engines.settings", "skill.missing"])
  })
})

describe("insight ops", () => {
  test("read-output builds one verb call; a tab, cursor and limit pass validation", async () => {
    const { calls } = await run(insightOps, "output.read", {
      taskId: "T1",
      tab: "tab-2",
      source: "terminal",
      cursor: "abc.DEF-1_2",
      limit: 20,
    })
    expect(calls).toEqual([
      {
        kind: "verb",
        name: "read-output",
        payload: ["--task-id=T1", "--tab=tab-2", "--source=terminal", "--cursor=abc.DEF-1_2", "--limit=20"],
      },
    ])
  })

  test("read-output refuses a flag-like task, a foreign cursor, a bad source and an over-large page", async () => {
    await expect(run(insightOps, "output.read", { taskId: "--task-id=x" })).rejects.toThrow("not a task id")
    await expect(run(insightOps, "output.read", { taskId: "T1", cursor: "a b;c" })).rejects.toThrow("cursor")
    await expect(run(insightOps, "output.read", { taskId: "T1", source: "shell" })).rejects.toThrow(
      "auto|history|terminal",
    )
    await expect(run(insightOps, "output.read", { taskId: "T1", limit: 51 })).rejects.toThrow("1..50")
    await expect(run(insightOps, "output.read", { taskId: "T1", tab: "tab-1; x" })).rejects.toThrow("not a tab id")
  })

  test("digest and agent-turns take their filters as --name=value", async () => {
    const digest = await run(insightOps, "repo.digest", { repo: "/r", sinceDays: 14 })
    expect(digest.calls[0]).toEqual({ kind: "verb", name: "digest", payload: ["--repo=/r", "--since-days=14"] })
    const turns = await run(insightOps, "turns.list", { repo: "/r", limit: 50 })
    expect(turns.calls[0]).toEqual({ kind: "verb", name: "agent-turns", payload: ["--repo=/r", "--limit=50"] })
    expect(turns.result).toMatchObject({ readers: expect.arrayContaining(["claude"]) })
    const all = await run(insightOps, "turns.list", {})
    expect(all.calls[0]?.payload).toEqual([])
    await expect(run(insightOps, "repo.digest", { repo: "r" })).rejects.toThrow("absolute path")
    await expect(run(insightOps, "turns.list", { taskId: "--x" })).rejects.toThrow("not a task id")
  })
})

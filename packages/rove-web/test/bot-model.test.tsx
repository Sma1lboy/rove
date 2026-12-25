import { afterEach, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import { botModelOptimistic, knownEngines, resolveBotRuntime, sessionModels } from "../src/bots/bot-model.ts"
import { BotPanel } from "../src/bots/bot-panel.tsx"
import type { PickerEngine } from "../src/engine-pick/engine-set.ts"
import { formatModelLabel } from "../src/engine-pick/model-name.ts"
import { locale } from "../src/i18n/index.ts"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"
import { ChatEngineChip } from "../src/transcript/chat-engine-chip.tsx"
import { headlessLive, liveKey } from "../src/transcript/headless-live.ts"

const prevLocale = locale.get()
const ENGINES: readonly PickerEngine[] = [
  { id: "claude", name: "Claude", models: [{ id: "opus" }] },
  {
    id: "codex",
    name: "Codex",
    models: [{ id: "gpt-5.6-luna" }],
  },
  {
    id: "antigravity",
    name: "Antigravity",
    models: [{ id: "gemini-4-neon-high", label: "Gemini 4 Neon (High)" }],
  },
]

afterEach(() => {
  locale.set(prevLocale)
  headlessLive.set({})
  sessionModels.set({})
  botModelOptimistic.set({})
  knownEngines.set([])
})

test("formatModelLabel prefers engine/live labels, formats Claude IDs cleanly, and keeps unknown IDs verbatim", () => {
  expect(formatModelLabel("claude", "claude-opus-5-5", [{ id: "claude-opus-5-5", label: "Opus 5.5" }])).toBe("Opus 5.5")
  expect(formatModelLabel("claude", "claude-opus-5-5")).toBe("Opus 5.5")
  expect(formatModelLabel("claude", "claude/claude-fable-5-2")).toBe("Fable 5.2")
  expect(formatModelLabel("claude", "claude-opus-4-7[1m]")).toBe("Opus 4.7 [1m]")
  expect(formatModelLabel("claude", "claude-sonnet-4-5-20250929")).toBe("Sonnet 4.5")
  expect(formatModelLabel("claude", "opus")).toBe("Opus")
  expect(formatModelLabel("codex", "gpt-5.6-luna")).toBe("gpt-5.6-luna")
  expect(formatModelLabel("antigravity", "gemini-4-neon-high", ENGINES[2]?.models ?? [])).toBe("Gemini 4 Neon (High)")
  expect(formatModelLabel("claude", "group/tonight-fable-5-2")).toBe("group/tonight-fable-5-2")
  expect(formatModelLabel("claude", "<synthetic>")).toBe("")
})

test("resolveBotRuntime covers live, history fallback, non-Claude engines, and explicit engine-default fallback", () => {
  locale.set("zh")
  const claudeBot = { engine: { id: "claude", name: "Claude" } } as Pick<TaskRow, "engine" | "model">

  const defaultOnly = resolveBotRuntime({ task: claudeBot, engines: ENGINES })
  expect(defaultOnly.isDefault).toBe(true)
  expect(defaultOnly.summary).toBe("Claude · 引擎默认")
  expect(defaultOnly.compactSummary).toBe("Claude")

  const fromHistory = resolveBotRuntime({
    task: claudeBot,
    live: {
      pid: 1,
      engine: "claude",
      working: false,
      mode: "bypassPermissions",
      modes: ["default"],
      text: "",
      settled: "",
      tool: null,
      ask: null,
      model: null,
    },
    observed: { engine: "claude", model: "claude-opus-5-5", source: "history" },
    engines: ENGINES,
  })
  expect(fromHistory.isDefault).toBe(false)
  expect(fromHistory.summary).toBe("Claude · Opus 5.5")
  expect(fromHistory.compactSummary).toBe("Opus 5.5")
  expect(fromHistory.title).toBe("Claude · Opus 5.5 (claude-opus-5-5)")

  const codexBot = { engine: { id: "codex", name: "Codex" } } as Pick<TaskRow, "engine" | "model">
  const codexHistory = resolveBotRuntime({
    task: codexBot,
    observed: { engine: "codex", model: "gpt-5.6-luna", source: "history" },
    engines: ENGINES,
  })
  expect(codexHistory.summary).toBe("Codex · gpt-5.6-luna")
  expect(codexHistory.compactSummary).toBe("gpt-5.6-luna")

  const agyBot = { engine: { id: "antigravity", name: "Antigravity" } } as Pick<TaskRow, "engine" | "model">
  const agyHistory = resolveBotRuntime({
    task: agyBot,
    observed: { engine: "antigravity", model: "gemini-4-neon-high", source: "history" },
    engines: ENGINES,
  })
  expect(agyHistory.summary).toBe("Antigravity · Gemini 4 Neon (High)")
  expect(agyHistory.compactSummary).toBe("Gemini 4 Neon (High)")

  locale.set("en")
  const staleOtherEngine = resolveBotRuntime({
    task: codexBot,
    observed: { engine: "claude", model: "claude-opus-5-5", source: "history" },
    engines: ENGINES,
  })
  expect(staleOtherEngine.isDefault).toBe(true)
  expect(staleOtherEngine.summary).toBe("Codex · Engine default")
  expect(staleOtherEngine.compactSummary).toBe("Codex")
})

test("BotEngineChip and BotPanel both render live/observed model and engine-default fallback", () => {
  locale.set("zh")
  knownEngines.set(ENGINES)
  const task = {
    id: "BOT-42",
    label: "帮助我测试",
    title: "帮助我测试",
    repo: "/bots/test",
    connector: "bot",
    engine: { id: "claude", name: "Claude" },
    rowStatus: { kind: "idle", since: 0 },
  } as TaskRow
  const model = {
    tasks: createStore({ tasks: [task], gates: [] }),
    tabs: createStore({ "BOT-42": [{ id: "tab-1", kind: "engine" }] }),
    selection: createStore({ taskId: "BOT-42", tabId: "tab-1" }),
    client: { conn: createStore({ state: "connecting", hello: null, failures: 0 }) },
  } as unknown as AppModel

  const defaultChip = renderToStaticMarkup(<ChatEngineChip model={model} task={task} tabId="tab-1" label="Claude" />)
  const defaultPanel = renderToStaticMarkup(<BotPanel model={model} task={task} />)
  expect(defaultChip).toContain("Claude · 引擎默认")
  expect(defaultChip).toContain(">Claude<")
  expect(defaultChip).toContain("border-none")
  expect(defaultChip).not.toContain("narrow:border-line")
  expect(defaultPanel).toContain("Claude · 引擎默认")

  sessionModels.set({
    [liveKey("BOT-42", "tab-1")]: { engine: "claude", model: "claude-opus-5-5", source: "history" },
  })
  const historyChip = renderToStaticMarkup(<ChatEngineChip model={model} task={task} tabId="tab-1" label="Claude" />)
  const historyPanel = renderToStaticMarkup(<BotPanel model={model} task={task} />)
  expect(historyChip).toContain("Claude · Opus 5.5")
  expect(historyChip).toContain(">Opus 5.5<")
  expect(historyChip).toContain('title="Claude · Opus 5.5 (claude-opus-5-5)"')
  expect(historyPanel).toContain("Claude · Opus 5.5")

  knownEngines.set([{ id: "claude", name: "Claude", icon: { viewBox: "0 0 12 12", paths: [{ d: "M1 1H8V8Z" }] } }])
  const iconChip = renderToStaticMarkup(<ChatEngineChip model={model} task={task} tabId="tab-1" label="Claude" />)
  expect(iconChip).toContain('d="M1 1H8V8Z"')
  expect(iconChip).toContain('class="sr-only">Claude · Opus 5.5<')
  expect(iconChip).not.toContain(">Opus 5.5<")
})

test("resolveBotRuntime deduplicates Claude alias and versioned models and checks the active row accurately", () => {
  const claudeBot = { engine: { id: "claude", name: "Claude" } } as Pick<TaskRow, "engine" | "model">
  const aliasEngines: readonly PickerEngine[] = [
    { id: "claude", name: "Claude", models: [{ id: "fable" }, { id: "opus" }, { id: "sonnet" }] },
  ]

  const fromHistory = resolveBotRuntime({
    task: claudeBot,
    observed: { engine: "claude", model: "claude-opus-5-5", source: "history" },
    engines: aliasEngines,
  })
  expect(fromHistory.summary).toBe("Claude · Opus 5.5")
  expect(fromHistory.modelOptions).toEqual([
    { id: "fable", label: "Fable" },
    { id: "opus", label: "Opus" },
    { id: "sonnet", label: "Sonnet" },
  ])
  expect(fromHistory.selectedModelId).toBe("opus")

  const liveModels = [
    { id: "claude-fable-5-2", label: "Fable 5.2" },
    { id: "claude-opus-5-5", label: "Opus 5.5" },
    { id: "claude-sonnet-5-5", label: "Sonnet 5.5" },
  ]
  const aliasOnLive = resolveBotRuntime({
    task: { ...claudeBot, model: "opus" },
    live: {
      pid: 1,
      engine: "claude",
      working: false,
      mode: "bypassPermissions",
      modes: ["default"],
      text: "",
      settled: "",
      tool: null,
      ask: null,
      model: null,
      models: liveModels,
    },
    engines: aliasEngines,
  })
  expect(aliasOnLive.modelOptions).toEqual(liveModels)
  expect(aliasOnLive.selectedModelId).toBe("claude-opus-5-5")

  const olderExplicit = resolveBotRuntime({
    task: claudeBot,
    observed: { engine: "claude", model: "claude-opus-4-6", source: "history", models: liveModels },
    engines: aliasEngines,
  })
  expect(olderExplicit.modelOptions.map((m) => m.label)).toEqual(["Opus 4.6", "Fable 5.2", "Opus 5.5", "Sonnet 5.5"])
  expect(olderExplicit.selectedModelId).toBe("claude-opus-4-6")

  const datedMatch = resolveBotRuntime({
    task: claudeBot,
    observed: { engine: "claude", model: "claude-opus-5-5-20251101", source: "history", models: liveModels },
    engines: aliasEngines,
  })
  expect(datedMatch.modelOptions).toEqual(liveModels)
  expect(datedMatch.selectedModelId).toBe("claude-opus-5-5")

  const mixedSource = resolveBotRuntime({
    task: claudeBot,
    observed: {
      engine: "claude",
      model: "claude-opus-5-5",
      source: "live",
      models: [
        { id: "opus" },
        { id: "claude-opus-5-5", label: "Opus 5.5" },
        { id: "claude-sonnet-5-5", label: "Sonnet 5.5" },
      ],
    },
    engines: aliasEngines,
  })
  expect(mixedSource.modelOptions).toEqual([
    { id: "claude-opus-5-5", label: "Opus 5.5" },
    { id: "claude-sonnet-5-5", label: "Sonnet 5.5" },
  ])
  expect(mixedSource.selectedModelId).toBe("claude-opus-5-5")

  const oneMillion = resolveBotRuntime({
    task: claudeBot,
    observed: { engine: "claude", model: "claude-opus-4-7[1m]", source: "history" },
    engines: aliasEngines,
  })
  expect(oneMillion.modelOptions.map((m) => m.id)).toEqual(["claude-opus-4-7[1m]", "fable", "opus", "sonnet"])
  expect(oneMillion.selectedModelId).toBe("claude-opus-4-7[1m]")
})

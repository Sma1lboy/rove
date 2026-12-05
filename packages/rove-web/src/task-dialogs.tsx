import { useEffect, useRef, useState } from "react"
import { ChipRow } from "./chip-row.tsx"
import { useEnginesVersion } from "./engine-icons.ts"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { type ComposerEngine, defaultEngineId, offeredEngines } from "./new-session.ts"
import { lastReply, remember, requestRemembered } from "./remembered.ts"
import { streamKey } from "./term-contract.ts"
import { termFor } from "./term-control.ts"
import { toast } from "./ui.ts"

export interface EngineRow extends ComposerEngine {
  readonly name: string
  readonly protocol?: string
}

export interface EngineChoice {
  readonly engines: readonly EngineRow[]
  readonly engine: string
  readonly setEngine: (id: string) => void
}

type EnginesReply = { engines: EngineRow[]; preferred?: string }

const ENGINES_KEY = "rove.web.engines"

export function parseSavedEngines(raw: unknown): EnginesReply | undefined {
  if (Array.isArray(raw)) return { engines: raw as EngineRow[] }
  if (raw && typeof raw === "object" && Array.isArray((raw as { engines?: unknown }).engines)) {
    const { engines, preferred } = raw as { engines: EngineRow[]; preferred?: unknown }
    return { engines, ...(typeof preferred === "string" ? { preferred } : {}) }
  }
  return undefined
}

function savedEngines(): EnginesReply | undefined {
  try {
    return parseSavedEngines(JSON.parse(localStorage.getItem(ENGINES_KEY) ?? "null"))
  } catch {
    return undefined
  }
}

function saveEngines(reply: EnginesReply): void {
  try {
    localStorage.setItem(ENGINES_KEY, JSON.stringify({ engines: reply.engines, preferred: reply.preferred }))
  } catch {}
}

export function rememberPreferredEngine(model: AppModel, engineId: string): void {
  if (!engineId) return
  const cached = lastReply<EnginesReply>(model, "engines.list") ?? savedEngines()
  if (!cached) return
  const next: EnginesReply = { ...cached, preferred: engineId }
  remember(model, "engines.list", undefined, next)
  saveEngines(next)
}

export function useEngineChoice(
  model: AppModel,
  wanted?: string,
  avoidProtocol?: string,
  refresh?: unknown,
): EngineChoice {
  const [seed] = useState(() => {
    const last = lastReply<EnginesReply>(model, "engines.list") ?? savedEngines()
    const offered = last ? offeredEngines(last.engines) : []
    return { offered, engine: last ? pickEngine(offered, wanted ?? last.preferred, avoidProtocol) : "" }
  })
  const [engines, setEngines] = useState<readonly EngineRow[]>(seed.offered)
  const [engine, setEngineState] = useState(seed.engine)
  const version = useEnginesVersion()
  const userPicked = useRef(false)
  const prevRefresh = useRef(refresh)
  if (prevRefresh.current !== refresh) {
    prevRefresh.current = refresh
    userPicked.current = false
  }
  const setEngine = (id: string): void => {
    userPicked.current = true
    setEngineState(id)
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: preselected per open; version and refresh signal a refetch
  useEffect(() => {
    let live = true
    const fetchEngines = () => {
      void requestRemembered<EnginesReply>(model, "engines.list")
        .then((res) => {
          if (!live) return
          saveEngines(res)
          const offered = offeredEngines(res.engines)
          setEngines(offered)
          setEngineState((cur) =>
            userPicked.current && offered.some((e) => e.id === cur)
              ? cur
              : pickEngine(offered, wanted ?? res.preferred, avoidProtocol),
          )
        })
        .catch(() => {})
    }
    const offOpen = model.client.onOpen(fetchEngines)
    const onVisible = () => {
      if (document.visibilityState === "visible" && model.client.conn.get().state === "open") fetchEngines()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      live = false
      offOpen()
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [model, version, refresh])
  return { engines, engine, setEngine }
}

function pickEngine(offered: readonly EngineRow[], preferred?: string, avoidProtocol?: string): string {
  const others = avoidProtocol ? offered.filter((e) => e.protocol !== avoidProtocol && e.ready !== false) : []
  return defaultEngineId(others.length > 0 ? others : offered, preferred)
}

export function EnginePicker(props: {
  engines: readonly EngineRow[]
  value: string
  onChange: (id: string) => void
}) {
  return (
    <ChipRow
      label={t("newTask.engine")}
      field="engine"
      value={props.value}
      onChange={props.onChange}
      choices={props.engines.map((engine) => ({
        id: engine.id,
        label: engine.name,
        dim: "ready" in engine && engine.ready === false,
        title: "ready" in engine && engine.ready === false ? t("newTask.notReady") : undefined,
      }))}
    />
  )
}

export function newChatHere(model: AppModel, taskId: string): Promise<void> {
  return openTab(model, taskId, { kind: "engine", latest: true }).catch((e) => toast(String(e), "error"))
}

export async function openTab(
  model: AppModel,
  taskId: string,
  args: { kind: "engine" | "shell"; engine?: string; prompt?: string; latest?: boolean; replaceTab?: string },
): Promise<void> {
  const { tabId, taskId: child } = await model.client.request<{ tabId: string; taskId?: string }>("tab.new", {
    taskId,
    kind: args.kind,
    ...(args.engine ? { engine: args.engine } : {}),
    ...(args.prompt ? { prompt: args.prompt } : {}),
    ...(args.latest ? { latest: true } : {}),
    ...(args.replaceTab ? { replaceTab: args.replaceTab } : {}),
  })
  if (args.kind === "engine" && args.engine) rememberPreferredEngine(model, args.engine)
  if (child) {
    model.selectWhenListed(child)
    return
  }
  await model.refreshTabsNow(taskId)
  if (args.replaceTab) await termFor(streamKey(taskId, tabId))?.reattach()
  model.select(taskId, tabId)
}

export async function openScratchShell(model: AppModel): Promise<void> {
  const made = await model.client.request<{ taskId: string }>("task.openScratch", {})
  await openTab(model, made.taskId, { kind: "shell" })
}

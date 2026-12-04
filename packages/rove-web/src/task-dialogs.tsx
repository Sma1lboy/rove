import { useEffect, useRef, useState } from "react"
import { ChipRow } from "./chip-row.tsx"
import { useEnginesVersion } from "./engine-icons.ts"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { type ComposerEngine, defaultEngineId, offeredEngines } from "./new-session.ts"
import { lastReply, requestRemembered } from "./remembered.ts"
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

const ENGINES_KEY = "rove.web.engines"

function savedEngines(): { engines: EngineRow[]; preferred?: string } | undefined {
  try {
    const engines: unknown = JSON.parse(localStorage.getItem(ENGINES_KEY) ?? "null")
    return Array.isArray(engines) ? { engines } : undefined
  } catch {
    return undefined
  }
}

function saveEngines(engines: readonly EngineRow[]): void {
  try {
    localStorage.setItem(ENGINES_KEY, JSON.stringify(engines))
  } catch {}
}

export function useEngineChoice(model: AppModel, wanted?: string, avoidProtocol?: string): EngineChoice {
  type Reply = { engines: EngineRow[]; preferred?: string }
  const [seed] = useState(() => {
    const last = lastReply<Reply>(model, "engines.list") ?? savedEngines()
    const offered = last ? offeredEngines(last.engines) : []
    return { offered, engine: last ? pickEngine(offered, wanted ?? last.preferred, avoidProtocol) : "" }
  })
  const [engines, setEngines] = useState<readonly EngineRow[]>(seed.offered)
  const [engine, setEngine] = useState(seed.engine)
  const version = useEnginesVersion()
  const picked = useRef(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: preselected once per dialog; version only signals a refetch
  useEffect(() => {
    return model.client.onOpen(() => {
      void requestRemembered<Reply>(model, "engines.list")
        .then((res) => {
          saveEngines(res.engines)
          const offered = offeredEngines(res.engines)
          setEngines(offered)
          const keep = picked.current
          picked.current = true
          setEngine((cur) =>
            keep && offered.some((e) => e.id === cur)
              ? cur
              : pickEngine(offered, wanted ?? res.preferred, avoidProtocol),
          )
        })
        .catch(() => {})
    })
  }, [model, version])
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

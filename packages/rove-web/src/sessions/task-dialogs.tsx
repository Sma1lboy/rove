import { useEffect, useState } from "react"
import type { PickerEngine } from "../engine-pick/engine-set.ts"
import { t } from "../i18n/index.ts"
import { leaveField } from "../keys/esc-interrupt.ts"
import { once } from "../lib/press/once.ts"
import { lastReply, remember, requestRemembered } from "../lib/remembered.ts"
import { requestErrorText } from "../lib/request-error.ts"
import type { AppModel } from "../model.ts"
import { defaultEngineId, offeredEngines } from "../new-session/new-session.ts"
import { streamKey } from "../terminal/term-contract.ts"
import { termFor } from "../terminal/term-control.ts"
import { toast } from "../ui.ts"
import { useEnginesVersion } from "./engine-icons.ts"
import { addOpeningTab, dropOpeningTab } from "./tabs/opening-tabs.ts"

export interface EngineRow extends PickerEngine {
  readonly protocol?: string
}

export interface EngineChoice {
  readonly engines: readonly EngineRow[]
  readonly engine: string
  readonly wanted?: string
  readonly setEngine: (id: string) => void
}

type EnginesReply = { engines: EngineRow[]; preferred?: string; replyKey?: string; modelsPending?: boolean }

const ALL = { all: true }
const MODELS_AGAIN_MS = 2_000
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
  const next: EnginesReply = { ...cached, preferred: engineId, replyKey: undefined }
  remember(model, "engines.list", undefined, next)
  saveEngines(next)
}

export function useEngineChoice(
  model: AppModel,
  wanted?: string,
  avoidProtocol?: string,
  refresh?: unknown,
): EngineChoice {
  const [listed, setListed] = useState(() => {
    const last = lastReply<EnginesReply>(model, "engines.list") ?? savedEngines()
    return { engines: last ? offeredEngines(last.engines) : [], preferred: last?.preferred }
  })
  const [picked, setPicked] = useState<string>()
  const version = useEnginesVersion()
  // biome-ignore lint/correctness/useExhaustiveDependencies: version and refresh signal a refetch
  useEffect(() => {
    let live = true
    let again: ReturnType<typeof setTimeout> | undefined
    const fetchEngines = () => {
      clearTimeout(again)
      void requestRemembered<EnginesReply>(model, "engines.list")
        .then(async (res) => {
          if (!live) return
          saveEngines(res)
          const offered = offeredEngines(res.engines)
          const all = offered.length > 0 ? null : await requestRemembered<EnginesReply>(model, "engines.list", ALL)
          if (!live) return
          setListed({ engines: all ? all.engines.filter((e) => e.installable) : offered, preferred: res.preferred })
          if (res.modelsPending) again = setTimeout(fetchEngines, MODELS_AGAIN_MS)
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
      clearTimeout(again)
      offOpen()
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [model, version, refresh])
  const { engines, preferred } = listed
  const engine =
    picked !== undefined && engines.some((e) => e.id === picked)
      ? picked
      : pickEngine(engines, wanted ?? preferred, avoidProtocol)
  return { engines, engine, wanted: picked ?? wanted, setEngine: setPicked }
}

function pickEngine(offered: readonly EngineRow[], preferred?: string, avoidProtocol?: string): string {
  const pool = avoidProtocol
    ? offered.filter((e) => (e.protocol ?? e.id) !== avoidProtocol && e.ready !== false)
    : offered
  return defaultEngineId(pool, preferred)
}

export function newChatHere(model: AppModel, taskId: string, leaf?: string): Promise<void> {
  return openTab(model, taskId, { kind: "engine", latest: true, ...(leaf ? { leaf } : {}) }).catch((e) =>
    toast(requestErrorText(e), "error"),
  )
}

export async function openTab(
  model: AppModel,
  taskId: string,
  args: {
    kind: "engine" | "shell" | "handoff"
    model?: string
    effort?: string
    engine?: string
    prompt?: string
    latest?: boolean
    replaceTab?: string
    active?: () => boolean
    leaf?: string
  },
): Promise<void> {
  const opening = args.replaceTab ? undefined : addOpeningTab(taskId, args.kind, args.leaf)
  try {
    // act-ok: 2 opening placeholder in opening-tabs.ts
    const { tabId, taskId: child } = await model.client.request<{ tabId: string; taskId?: string }>("tab.new", {
      taskId,
      kind: args.kind,
      ...(args.engine ? { engine: args.engine } : {}),
      ...(args.model === undefined ? {} : { model: args.model }),
      ...(args.effort === undefined ? {} : { effort: args.effort }),
      ...(args.prompt ? { prompt: args.prompt } : {}),
      ...(args.latest ? { latest: true } : {}),
      ...(args.replaceTab ? { replaceTab: args.replaceTab } : {}),
    })
    if (args.active && !args.active()) return
    if (args.kind === "engine" && args.engine) rememberPreferredEngine(model, args.engine)
    if (child) {
      model.selectWhenListed(child)
      return
    }
    await model.refreshTabsNow(taskId)
    if (args.replaceTab) await termFor(streamKey(taskId, tabId))?.reattach()
    if (args.active && !args.active()) return
    leaveField()
    model.select(taskId, tabId)
  } finally {
    if (opening !== undefined) dropOpeningTab(taskId, opening)
  }
}

export async function openScratchShell(model: AppModel): Promise<void> {
  await once("scratch", t("menu.newShell"), async () => {
    const made = await model.client.request<{ taskId: string }>("task.openScratch", { shell: true })
    await openTab(model, made.taskId, { kind: "shell" })
  })
}

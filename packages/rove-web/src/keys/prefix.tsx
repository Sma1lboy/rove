import { CTRL_HOLD_THRESHOLD_MS } from "@sma1lboy/rove-client/keys/ctrl-hold.ts"
import { useEffect } from "react"
import { isBot } from "../bots/bots.ts"
import { MAC_DESKTOP } from "../browser/desktop-browser.ts"
import { searchAsked } from "../files/text-search.ts"
import { t } from "../i18n/index.ts"
import { everyRow } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { launchPanel, showPanel } from "../panels/panel-state.ts"
import { toggleMoveMode } from "../rail/move-mode.ts"
import { aimedTask } from "../rail/rail-aim.ts"
import { codeHost, ownsCode } from "../review/code-home.ts"
import { fixChecksFlow, openEditorFlow, syncBaseFlow } from "../sessions/task-flows.tsx"
import {
  type WebCommand,
  allCommands,
  appliesOn,
  currentSurface,
  registerCommands,
  specificity,
} from "../shell/commands.ts"
import { daemonHealth, refreshRove } from "../shell/daemon-health.tsx"
import { enterWorkspace, openPage } from "../shell/layout.ts"
import { openCommandPalette, openInbox, openQuickOpen, openSettings } from "../shell/open-actions.ts"
import { focusPane } from "../shell/pane-focus.ts"
import { isSplit } from "../split/split-model.ts"
import { dialog, openNewSessionFrom, startNewTask, toast } from "../ui.ts"
import { dictateCode } from "../voice/dictate-key.ts"
import { chordCandidates, strokeText } from "./chord.ts"
import { focusOwner } from "./esc-interrupt.ts"
import { hud, hudPush } from "./prefix-state.ts"
import { defaultPrefixKeys, prefixKey, userKeys } from "./user-keys.ts"

interface PrefixAction {
  readonly id: string
  readonly live: (model: AppModel) => boolean
  readonly run: (model: AppModel) => void
}

const selectedTask = (model: AppModel) => {
  const { taskId } = model.selection.get()
  return everyRow(model).find((task) => task.id === taskId) ?? null
}

const forkable = (model: AppModel) => {
  const task = selectedTask(model)
  return task && !task.machine && !isBot(task) ? task : null
}

const unsplit = (model: AppModel): boolean => {
  const { taskId, tabId } = model.selection.get()
  const tab = taskId ? model.tabs.get()[taskId]?.find((row) => row.id === tabId) : undefined
  return !!tab && !isSplit(tab.split)
}

export const ACTIONS: readonly PrefixAction[] = [
  {
    id: "app.refresh",
    live: () => daemonHealth.get().stale,
    run: (model) => refreshRove(model.client),
  },
  {
    id: "palette.open",
    live: () => true,
    run: (model) => openCommandPalette(model),
  },
  {
    id: "task.new.global",
    live: () => true,
    run: () => startNewTask(),
  },
  {
    id: "chat.tab.fork",
    live: (m) => !!forkable(m),
    run: (model) => {
      const task = forkable(model)
      if (task) openNewSessionFrom({ handoff: { taskId: task.id, tabId: model.selection.get().tabId ?? "tab-1" } })
    },
  },
  {
    id: "chat.fork.new",
    live: (m) => !!selectedTask(m) && !isBot(selectedTask(m)),
    run: (model) => {
      const task = selectedTask(model)
      const host = task && codeHost(task)
      if (host) toast(t("elsewhere.fork", { host }))
      else if (task) openNewSessionFrom({ forkOf: task.id })
    },
  },
  {
    id: "settings.open",
    live: () => true,
    run: (model) => openSettings(model),
  },
  { id: "inbox.show", live: () => true, run: (model) => openInbox(model) },
  { id: "focus.previous", live: () => true, run: () => focusPane(-1) },
  { id: "focus.next", live: () => true, run: () => focusPane(1) },
  {
    id: "workspace.filesToggle",
    live: (m) => !!selectedTask(m),
    run: (model) => {
      const task = selectedTask(model)
      if (task) launchPanel(task.id, "files")
    },
  },
  {
    id: "files.quickOpen",
    live: (m) => !!selectedTask(m),
    run: (model) => {
      const task = selectedTask(model)
      if (task) openQuickOpen(model, task.id)
    },
  },
  {
    id: "files.searchText",
    live: (m) => !!selectedTask(m),
    run: (model) => {
      const task = selectedTask(model)
      if (!task) return
      model.select(task.id, model.selection.get().tabId)
      enterWorkspace()
      showPanel(task.id, "files")
      searchAsked.set(task.id)
    },
  },
  {
    id: "files.createPR",
    live: (m) => !!selectedTask(m),
    run: (model) => {
      const task = selectedTask(model)
      if (!task) return
      void model.client
        .request("tab.requestPR", model.engineTarget(task.id))
        .then(() => toast(t("files.prRequested")))
        .catch((e) => toast(e instanceof Error ? e.message : String(e), "error"))
    },
  },
  {
    id: "chat.tab.close",
    live: (m) => !!m.selection.get().tabId && unsplit(m),
    run: (model) => {
      const { taskId, tabId } = model.selection.get()
      if (!taskId || !tabId) return
      void model.closeTab(taskId, tabId).catch((e) => toast(e instanceof Error ? e.message : String(e), "error"))
    },
  },
  { id: "kanban.open", live: (m) => m.installedMods.get().has("kanban"), run: () => openPage("kanban") },
  { id: "automations.open", live: () => true, run: () => openPage("routines") },
  { id: "workItems.open", live: (m) => m.installedMods.get().has("issues"), run: () => openPage("issues") },
  {
    id: "task.moveMode",
    live: (m) => !!aimedTask(m) && !aimedTask(m)?.machine,
    run: () => toggleMoveMode(),
  },
  {
    id: "files.syncBase",
    live: (m) => {
      const task = aimedTask(m)
      return !!task && ownsCode(task) && !!task.branch
    },
    run: (model) => {
      const task = aimedTask(model)
      if (task && ownsCode(task) && task.branch) void syncBaseFlow(model, task.id)
    },
  },
  {
    id: "files.fixChecks",
    live: (m) => !!aimedTask(m),
    run: (model) => {
      const task = aimedTask(model)
      if (task) void fixChecksFlow(model, task.id)
    },
  },
  {
    id: "task.openEditor",
    live: (m) => !!aimedTask(m) && !isBot(aimedTask(m)),
    run: (model) => {
      const task = aimedTask(model)
      if (task && !isBot(task)) void openEditorFlow(model, task)
    },
  },
]

registerCommands(() =>
  ACTIONS.map((action) => ({
    id: action.id,
    chords: defaultPrefixKeys(action.id),
    prefix: true,
    live: action.live,
    run: action.run,
  })),
)

function strokeLabel(candidates: readonly string[]): string {
  return strokeText(candidates[0] ?? "")
}

function resolve(model: AppModel, candidates: readonly string[]): WebCommand | undefined {
  const surface = currentSurface()
  const commands = allCommands().filter((c) => c.prefix && appliesOn(c, surface) && c.live?.(model) !== false)
  for (const candidate of candidates) {
    const hit = commands
      .filter((c) => c.chords.includes(candidate))
      .sort((a, b) => specificity(a, surface) - specificity(b, surface))[0]
    if (hit) return hit
  }
  return undefined
}

let armedAt: number | null = null
let terminalPrefix: string | null = null
let armTimer: number | null = null

function disarm(): void {
  terminalPrefix = null
  armedAt = null
  if (armTimer !== null) window.clearTimeout(armTimer)
  armTimer = null
  const state = hud.get()
  if (state.guide?.kind === "prefix") hud.set({ ...state, guide: null })
}

export function armPrefix(terminalStroke: string | null = null): void {
  if (armedAt !== null) {
    disarm()
    return
  }
  if (dialog.get() || prefixKey() === null) return
  terminalPrefix = terminalStroke
  armedAt = Date.now()
  hud.set({ ...hud.get(), guide: { kind: "prefix", armedAt } })
  if (armTimer !== null) window.clearTimeout(armTimer)
  armTimer = window.setTimeout(disarm, userKeys.get().prefix.timeoutMs)
}

export function runPrefixStroke(model: AppModel, stroke: string | readonly string[]): void {
  disarm()
  const candidates = typeof stroke === "string" ? [stroke] : stroke
  const command = resolve(model, candidates)
  if (!command) return
  hudPush(strokeLabel(candidates), command.id)
  command.run(model)
}

let holdTimer: number | null = null
const HOLD_KEY = MAC_DESKTOP ? "Meta" : "Control"

function cancelHold(): void {
  if (holdTimer !== null) window.clearTimeout(holdTimer)
  holdTimer = null
  const state = hud.get()
  if (state.guide?.kind === "direct") hud.set({ ...state, guide: null })
}

function startHold(): void {
  if (holdTimer !== null || dialog.get()) return
  holdTimer = window.setTimeout(() => {
    disarm()
    hud.set({ ...hud.get(), guide: { kind: "direct" } })
  }, CTRL_HOLD_THRESHOLD_MS)
}

export function usePrefixLayer(model: AppModel): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === HOLD_KEY) {
        if (!e.repeat && e.code !== dictateCode.get()) startHold()
        return
      }
      cancelHold()
      if (["Shift", "Alt", "Meta", "Control"].includes(e.key)) return
      const candidates = chordCandidates(e)
      const { firstStrokes, timeoutMs } = userKeys.get().prefix
      const focused = document.activeElement
      const owner = focusOwner(focused instanceof HTMLElement ? focused : null)
      if (armedAt !== null && Date.now() - armedAt <= timeoutMs) {
        if (
          owner === "terminal" &&
          terminalPrefix &&
          candidates.includes(terminalPrefix) &&
          !resolve(model, candidates)
        ) {
          return disarm()
        }
        e.preventDefault()
        e.stopImmediatePropagation()
        if (e.key === "Escape") return disarm()
        runPrefixStroke(model, candidates)
        return
      }
      disarm()
      const first = firstStrokes.find((key) => candidates.includes(key))
      if (!dialog.get() && owner !== "field" && first) {
        e.preventDefault()
        e.stopImmediatePropagation()
        armPrefix(owner === "terminal" ? first : null)
      }
    }
    const onKeyUp = (e: KeyboardEvent) => e.key === HOLD_KEY && cancelHold()
    const onPointer = (e: PointerEvent) => {
      if (armedAt === null) return
      if (e.target instanceof Element && e.target.closest(".prefix-guide, .shortcut-badge, [data-prefix-arm]")) return
      disarm()
    }
    window.addEventListener("keydown", onKey, { capture: true })
    window.addEventListener("keyup", onKeyUp, { capture: true })
    window.addEventListener("pointerdown", onPointer, { capture: true })
    window.addEventListener("blur", cancelHold)
    return () => {
      window.removeEventListener("keydown", onKey, { capture: true })
      window.removeEventListener("keyup", onKeyUp, { capture: true })
      window.removeEventListener("pointerdown", onPointer, { capture: true })
      window.removeEventListener("blur", cancelHold)
      cancelHold()
      disarm()
    }
  }, [model])
}

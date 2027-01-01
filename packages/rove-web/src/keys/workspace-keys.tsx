import { useEffect } from "react"
import { blockTabs, gotoBlockTab, stepBlockTab } from "../blocks/block-keys.ts"
import { MAC_DESKTOP } from "../browser/desktop-browser.ts"
import { t } from "../i18n/index.ts"
import { openRoutineEpisode, updateEpisode } from "../inbox/inbox-open.ts"
import { availableAttention, isRoutineState, nextAttention } from "../inbox/inbox.ts"
import { everyRow } from "../lib/every-row.ts"
import { requestErrorText } from "../lib/request-error.ts"
import type { AppModel } from "../model.ts"
import { tabLabel } from "../rail/rail.ts"
import { openTab } from "../sessions/task-dialogs.tsx"
import {
  type WebCommand,
  allCommands,
  appliesOn,
  currentSurface,
  keyInit,
  registerCommands,
  specificity,
} from "../shell/commands.ts"
import { openHelp } from "../shell/help-view.tsx"
import { openCommandPalette } from "../shell/open-actions.ts"
import { focusPane } from "../shell/pane-focus.ts"
import { selectPane } from "../split/split-actions.tsx"
import { jumpToAlertPane, jumpToNextAlertPane, splitAlertsOf } from "../split/split-attention-store.ts"
import { isSplit } from "../split/split-model.ts"
import { composing } from "../terminal/composer/ime.ts"
import { TERMINAL } from "../terminal/xterm/term-focus.ts"
import { dialog, newSession, openNewSessionFor, page, toast } from "../ui.ts"
import { TextDialog } from "../ui/controls/dialogs.tsx"
import { chordCandidates } from "./chord.ts"
import { leaveField } from "./esc-interrupt.ts"
import { keysOf } from "./user-keys.ts"

export function typingInField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.closest(TERMINAL)) return false
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
}

const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

export function keyIsForText(e: KeyboardEvent, mac = MAC): boolean {
  if (composing(e) || e.altKey || !(e.ctrlKey || e.metaKey)) return true
  if (!/^(?:[^a-z\s]|Tab)$/i.test(e.key)) return true
  const indents = (e.key === "[" || e.key === "]") && (mac ? e.metaKey : e.ctrlKey)
  return indents && e.target instanceof Element && e.target.closest("[data-text-editor]") !== null
}

function inRail(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && !!target.closest(".rail, button, a")
}

const tabsOf = (model: AppModel) => model.tabs.get()[model.selection.get().taskId ?? ""] ?? []

function current(model: AppModel) {
  const { taskId, tabId } = model.selection.get()
  const tabs = tabsOf(model)
  return { taskId, tabs, at: tabs.findIndex((tab) => tab.id === tabId) }
}

function go(model: AppModel, index: number): void {
  const { taskId, tabs } = current(model)
  const tab = tabs[index]
  if (!taskId || !tab) return
  leaveField()
  model.select(taskId, tab.id)
}

function renameTab(model: AppModel): void {
  const { taskId, tabs, at } = current(model)
  const tab = tabs[at]
  if (!taskId || !tab) return
  dialog.set(
    <TextDialog
      title={t("menu.renameTab")}
      initial={tabLabel(tab)}
      submitLabel={t("dialog.save")}
      onSubmit={async (title) => {
        await model.renameTab(taskId, tab.id, title)
      }}
    />,
  )
}

const inTask = (model: AppModel): boolean => !!model.selection.get().taskId
const selectedRow = (model: AppModel) =>
  model.tasks.get()?.tasks.find((task) => task.id === model.selection.get().taskId)
const hasTabs = (model: AppModel): boolean => tabsOf(model).length > 0
const tabsInSight = (model: AppModel): boolean => newSession.get() === null && hasTabs(model)
const unsplit = (model: AppModel): boolean => {
  const { tabs, at } = current(model)
  return !!tabs[at] && !isSplit(tabs[at]?.split)
}

const tabSlot = (chord: string): number =>
  allCommands()
    .find((c) => c.id === "chat.tab.goto" && !c.prefix)
    ?.chords.indexOf(chord) ?? -1

const COMMANDS: readonly WebCommand[] = [
  { id: "palette.open", chords: ["cmd+k", "ctrl+k"], prefix: false, run: (model) => openCommandPalette(model) },
  { id: "help.open", chords: ["f1"], prefix: false, run: openHelp },
  { id: "focus.next", chords: ["f4"], prefix: false, run: () => focusPane(1) },
  {
    id: "chat.tab.new",
    chords: ["ctrl+t"],
    prefix: false,
    run: (model) => openNewSessionFor(selectedRow(model)),
  },
  { id: "chat.tab.rename", chords: ["f2"], prefix: false, surface: "workspace", live: unsplit, run: renameTab },
  {
    id: "chat.tab.cycle-next",
    chords: ["ctrl+]"],
    prefix: false,
    surface: "workspace",
    live: tabsInSight,
    whileTyping: tabsInSight,
    run: (model) => stepBlockTab(model, 1) || go(model, (current(model).at + 1) % tabsOf(model).length),
  },
  {
    id: "chat.tab.cycle-prev",
    chords: ["ctrl+["],
    prefix: false,
    surface: "workspace",
    live: tabsInSight,
    whileTyping: tabsInSight,
    run: (model) =>
      stepBlockTab(model, -1) || go(model, (current(model).at - 1 + tabsOf(model).length) % tabsOf(model).length),
  },
  {
    id: "chat.tab.goto",
    chords: ["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => `ctrl+${digit}`),
    prefix: false,
    surface: "workspace",
    live: tabsInSight,
    whileTyping: (model, chord) => tabSlot(chord) < (blockTabs(model) ?? tabsOf(model)).length,
    run: (model, chord = "") => {
      const slot = tabSlot(chord)
      if (slot >= 0 && !gotoBlockTab(model, slot)) go(model, slot)
    },
  },
  ...(["up", "down"] as const).map((way) => ({
    id: `chat.effort.${way}`,
    chords: [`shift+${way}`],
    prefix: false,
    surface: "workspace" as const,
    native: true,
    live: inTask,
    run: () => {
      const [chord] = keysOf(`chat.effort.${way}`)
      const box = document.querySelector<HTMLElement>(".workspace form textarea")
      if (!chord || !box) return
      box.focus()
      box.dispatchEvent(new KeyboardEvent("keydown", keyInit(chord)))
    },
  })),
  { id: "attention.next", chords: ["f7"], prefix: false, run: (model) => jumpToNextAttention(model) },
  {
    id: "sidebar.search.enter",
    chords: [],
    prefix: false,
    held: true,
    run: () => {
      const rail = document.querySelector<HTMLElement>(".rail")
      rail?.focus()
      rail?.dispatchEvent(new KeyboardEvent("keydown", keyInit("/")))
    },
  },
]

registerCommands(() => COMMANDS)

export function useWorkspaceKeys(model: AppModel): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = typingInField(e.target)
      const paletteChord = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k"
      const forText = typing && keyIsForText(e)
      const pageWide = !typing || (MAC_DESKTOP && e.metaKey) || paletteChord
      if (dialog.get() || (forText && !pageWide)) return
      const open = page.get()
      if (open === "worktrees" && !paletteChord) return
      const surface = currentSurface() ?? (inTask(model) && !typing ? "workspace" : "sidebar")
      const { taskId: taskNow } = model.selection.get()
      if (
        !open &&
        taskNow &&
        !e.ctrlKey &&
        !e.shiftKey &&
        !e.metaKey &&
        !e.altKey &&
        e.key === "Enter" &&
        !hasTabs(model) &&
        !inRail(e.target)
      ) {
        e.preventDefault()
        e.stopPropagation()
        void openTab(model, taskNow, { kind: "engine" }).catch((err) => toast(requestErrorText(err), "error"))
        return
      }
      const candidates = chordCandidates(e)
      const fits = (c: WebCommand): boolean => {
        if (!c.surface) return pageWide
        if (open) return false
        const chord = candidates.find((candidate) => c.chords.includes(candidate))
        return !typing || (!forText && !!chord && c.whileTyping?.(model, chord) === true)
      }
      const command = allCommands()
        .filter(
          (c) =>
            !c.prefix &&
            !c.native &&
            c.chords.some((chord) => candidates.includes(chord)) &&
            appliesOn(c, surface) &&
            c.live?.(model) !== false &&
            fits(c),
        )
        .sort((a, b) => specificity(a, surface) - specificity(b, surface))[0]
      if (!command) return
      e.preventDefault()
      e.stopPropagation()
      command.run(
        model,
        candidates.find((candidate) => command.chords.includes(candidate)),
      )
    }
    window.addEventListener("keydown", onKey, { capture: true })
    return () => window.removeEventListener("keydown", onKey, { capture: true })
  }, [model])
}

export function jumpToNextAttention(model: AppModel): void {
  const payload = model.tasks.get()
  if (!payload) return
  const selected = model.selection.get()
  const deferred = payload.attention.filter((row) => row.later)
  const eligible = (item: { taskId: string; tabId: string }) =>
    !deferred.some((row) => row.taskId === item.taskId && row.tabId === item.tabId)
  const activeTabAlert = splitAlertsOf(model)
    .filter(eligible)
    .find((item) => item.taskId === selected.taskId && item.tabId === selected.tabId)
  if (activeTabAlert) {
    jumpToAlertPane(model, activeTabAlert)
    return
  }
  const row = nextAttention(
    availableAttention(payload, model.tabs.get()),
    everyRow(model).map((task) => task.id),
    selected,
  )
  if (!row) {
    if (!jumpToNextAlertPane(model, eligible)) toast(t("inbox.empty"))
    return
  }
  if (isRoutineState(row.state)) {
    openRoutineEpisode(model, row)
    return
  }
  if (row.taskId === null) return
  const targetAlert = splitAlertsOf(model).find(
    (item) => item.taskId === row.taskId && (row.tabId === null || item.tabId === row.tabId),
  )
  if (targetAlert) jumpToAlertPane(model, targetAlert)
  else selectPane(model, row.taskId, row.tabId, row.pane)
  void updateEpisode(model, row)
}

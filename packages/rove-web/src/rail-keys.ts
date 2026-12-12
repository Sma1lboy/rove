import type { KeyboardEvent, PointerEvent } from "react"
import { useEffect, useRef, useState } from "react"
import { listedBotTab } from "./bot-replies.ts"
import { isBot } from "./bots.ts"
import { chordCandidates } from "./chord.ts"
import { t } from "./i18n/index.ts"
import { enterWorkspace, isNarrow, openCompare, openPage } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { moveMode, moveRow, setMoveMode } from "./move-mode.ts"
import { offeredEngines } from "./new-session.ts"
import { focusActiveTerminal } from "./pane-focus.ts"
import { narrowView } from "./panel-layout.ts"
import { railCursorTask } from "./rail-aim.ts"
import { openPane } from "./rail-pane-row.tsx"
import { cycleRailSort, railSort } from "./rail-sort.ts"
import type { NavRow } from "./rail.ts"
import { taskMenu } from "./row-actions.tsx"
import { useStore } from "./store.ts"
import { tc } from "./tui-copy.ts"
import { findBinding, toast } from "./ui.ts"
import { keysOf } from "./user-keys.ts"
import { talksFirst } from "./voice/dictation-button.tsx"

const COLLAPSED_KEY = "rove.collapsedProjects"
const FOLDED_TASKS_KEY = "rove.foldedTasks"
const OPENED_TASKS_KEY = "rove.openedTasks"
const GG_MS = 600

function loadSet(key: string): ReadonlySet<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]")
    return new Set(Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : [])
  } catch {
    return new Set()
  }
}

function saveSet(key: string, ids: ReadonlySet<string>): void {
  try {
    localStorage.setItem(key, JSON.stringify([...ids]))
  } catch {}
}

const toggled = (now: ReadonlySet<string>, id: string): ReadonlySet<string> => {
  const next = new Set(now)
  if (!next.delete(id)) next.add(id)
  return next
}

export function useRailFilters() {
  const sort = useStore(railSort)
  const [search, setSearch] = useState({ active: false, query: "" })
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => loadSet(COLLAPSED_KEY))
  const toggleProject = (id: string) =>
    setCollapsed((now) => {
      const next = toggled(now, id)
      saveSet(COLLAPSED_KEY, next)
      return next
    })
  const [hand, setHand] = useState(() => ({
    folded: loadSet(FOLDED_TASKS_KEY),
    opened: loadSet(OPENED_TASKS_KEY),
  }))
  const toggleTaskFold = (id: string, collapsed: boolean) =>
    setHand((now) => {
      const folded = new Set(now.folded)
      const opened = new Set(now.opened)
      if (collapsed) {
        folded.delete(id)
        opened.add(id)
      } else {
        opened.delete(id)
        folded.add(id)
      }
      saveSet(FOLDED_TASKS_KEY, folded)
      saveSet(OPENED_TASKS_KEY, opened)
      return { folded, opened }
    })
  return {
    sort,
    cycleSort: cycleRailSort,
    search,
    setSearch,
    collapsed,
    toggleProject,
    hand,
    toggleTaskFold,
  }
}

export type RailFilters = ReturnType<typeof useRailFilters>

type Stop = Exclude<NavRow, { kind: "project" | "state" }>

const RAIL_IDS = [
  "sidebar.nav",
  "sidebar.goto",
  "sidebar.select",
  "sidebar.tree.open",
  "sidebar.rename",
  "sidebar.pin",
  "sidebar.localMerge",
  "sidebar.delete",
  "sidebar.sort",
  "sidebar.search.enter",
  "tasks.renameBranch",
  "tasks.cycleEngine",
  "tasks.openWorktree",
  "tasks.update",
  "tasks.focusEngine",
  "task.new",
  "settings.open.sidebar",
  "worktrees.open.sidebar",
] as const

type RailId = (typeof RAIL_IDS)[number]

function railAction(candidates: readonly string[]): { id: RailId; slot: number } | null {
  for (const candidate of candidates) {
    for (const id of RAIL_IDS) {
      const slot = keysOf(id).indexOf(candidate)
      if (slot >= 0) return { id, slot }
    }
  }
  return null
}

export function selectListedTask(model: AppModel, taskId: string): void {
  const tabId = isNarrow() ? listedBotTab(model.tasks.get(), model.tabs.get(), taskId) : undefined
  model.select(taskId, tabId)
  if (tabId) narrowView.set("terminal")
}

export function openTaskRow(model: AppModel, taskId: string): void {
  const open = model.selection.get().taskId === taskId
  selectListedTask(model, taskId)
  enterWorkspace()
  if (open && !talksFirst(model.client)) focusActiveTerminal()
}

export function useRailKeys(
  model: AppModel,
  allRows: readonly NavRow[],
  filters: RailFilters,
  opts: { onNewTask: (repo?: string, machine?: string) => void; onSettings: () => void; selectedId: string | null },
): {
  cursor: string | null
  setCursor: (id: string) => void
  onKeyDown: (e: KeyboardEvent) => void
  onPress: (e: PointerEvent) => void
} {
  const { search, setSearch } = filters
  const [cursor, setCursor] = useState<string | null>(null)
  const gAt = useRef(0)
  const rows = allRows.filter((row): row is Stop => row.kind !== "project" && row.kind !== "state")

  const at = rows.findIndex((row) => row.id === cursor)
  useEffect(() => {
    if (at < 0)
      setCursor(opts.selectedId && rows.some((r) => r.id === opts.selectedId) ? opts.selectedId : (rows[0]?.id ?? null))
  }, [at, rows, opts.selectedId])
  const cursorRow = rows[at]
  const cursorTaskId = cursorRow?.kind === "task" || cursorRow?.kind === "pane" ? cursorRow.task.id : null
  useEffect(() => railCursorTask.set(cursorTaskId), [cursorTaskId])
  const firstId = rows[0]?.id ?? null
  useEffect(() => {
    void search.query
    if (search.active) setCursor(firstId)
  }, [search.active, search.query, firstId])

  const move = (to: number) => {
    const row = rows[Math.max(0, Math.min(rows.length - 1, to))]
    if (row) setCursor(row.id)
  }
  const open = (row: Stop | undefined) => {
    if (row?.kind === "task") selectListedTask(model, row.task.id)
    if (row?.kind === "round" && !row.tasks[0]?.groupTitle) openCompare(row.groupId)
    if (row?.kind === "pane") openPane(model, row)
    if (row) enterWorkspace()
  }
  const verb = (row: Stop | undefined, id: RailId) => {
    if (row?.kind !== "task") return
    findBinding(taskMenu(model, row.task, null), id)?.run?.()
  }
  const cycleEngine = async (row: Stop | undefined) => {
    if (row?.kind !== "task" || row.machine !== undefined || isBot(row.task)) return
    try {
      const { engines } = await model.client.request<{
        engines: Array<{ id: string; name: string; ready?: boolean; enabled?: boolean }>
      }>("engines.list")
      const usable = offeredEngines(engines).filter((e) => e.ready !== false)
      const i = usable.findIndex((e) => e.id === row.task.engine?.id)
      const next = usable[(i + 1) % usable.length]
      if (!next || next.id === row.task.engine?.id) return
      await model.client.request("task.setCommand", { taskId: row.task.id, engine: next.id })
      toast(t("rail.engineSwitched", { engine: next.name }))
    } catch (e) {
      toast(t("rail.engineSwitchFailed", { error: e instanceof Error ? e.message : String(e) }), "error")
    }
  }

  const onKeyDown = (e: KeyboardEvent) => {
    const row = rows[at]
    const typing = e.target instanceof HTMLInputElement
    if (search.active) {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === "Escape") setSearch({ active: false, query: "" })
      else if (e.key === "Enter") {
        open(row)
        setSearch({ active: false, query: "" })
      } else if (e.key === "ArrowDown") move(at + 1)
      else if (e.key === "ArrowUp") move(at - 1)
      else if (e.key === "Backspace" && !typing) setSearch((s) => ({ ...s, query: s.query.slice(0, -1) }))
      else if (e.key.length === 1 && !typing) setSearch((s) => ({ ...s, query: s.query + e.key }))
      else return
      e.preventDefault()
      return
    }
    const hit = railAction(chordCandidates(e))
    if (moveMode.get()) {
      const movable = row?.kind === "task" && row.machine === undefined
      if (hit?.id === "sidebar.nav") {
        if (movable) void moveRow(model, row, hit.slot % 2 === 0 ? 1 : -1)
      } else if (hit?.id === "sidebar.localMerge" || e.key === "Enter" || e.key === "Escape") setMoveMode(false)
      else return
      e.preventDefault()
      return
    }
    switch (hit?.id) {
      case "sidebar.nav":
        move(hit.slot % 2 === 0 ? at + 1 : at - 1)
        break
      case "sidebar.goto":
        if (hit.slot % 2 === 1) move(rows.length - 1)
        else if (Date.now() - gAt.current < GG_MS) {
          move(0)
          gAt.current = 0
        } else gAt.current = Date.now()
        break
      case "sidebar.select":
      case "sidebar.tree.open":
        open(row)
        break
      case "tasks.focusEngine":
        focusActiveTerminal()
        break
      case "sidebar.rename":
      case "sidebar.pin":
      case "sidebar.delete":
      case "tasks.renameBranch":
      case "tasks.openWorktree":
        verb(row, hit.id)
        break
      case "tasks.cycleEngine":
        void cycleEngine(row)
        break
      case "sidebar.localMerge":
        if (row?.machine === undefined) setMoveMode(true)
        break
      case "sidebar.sort":
        filters.cycleSort()
        toast(tc("tasks", "sort.label", { mode: tc("tasks", `sort.modes.${railSort.get()}`) }))
        break
      case "sidebar.search.enter":
        setSearch({ active: true, query: "" })
        break
      case "task.new":
        opts.onNewTask(
          (row?.kind === "task" || row?.kind === "pane") && !isBot(row.task) ? row.task.repo : undefined,
          row?.machine,
        )
        break
      case "settings.open.sidebar":
        opts.onSettings()
        break
      case "worktrees.open.sidebar":
        openPage("worktrees")
        break
      case "tasks.update":
        openPage("update")
        break
      default:
        return
    }
    e.preventDefault()
  }

  const onPress = (e: PointerEvent) => {
    const id = (e.target as Element).closest<HTMLElement>("[data-row]")?.dataset.row
    if (id) setCursor(id)
  }
  return { cursor, setCursor, onKeyDown, onPress }
}

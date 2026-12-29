import { useLayoutEffect, useRef } from "react"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { type AppModel, selectedRow } from "../model.ts"
import { columnOf } from "../panels/panel-model.ts"
import { parkedBrowserOf, useParkedBrowser, useTaskPanel } from "../panels/panel-state.ts"
import { AttemptsStrip } from "../review/attempts-strip.tsx"
import { useMode } from "../sessions/task-colors.ts"
import { PinnedDock } from "../spaces/pinned/pinned-dock.tsx"
import { StackStrip } from "../split/stack-strip.tsx"
import { createStore, useStore } from "../store.ts"
import { sessionSlotData } from "../terminal/tab-strip.tsx"
import { ThemeSlot } from "../theme-package/declarative.tsx"
import { packageView } from "../theme-package/package-view.ts"
import { useActiveThemePackage } from "../theme-package/runtime.ts"
import { sendPlain } from "../transcript/outbox-store.ts"
import { tpPaneCardClass } from "../ui/pages/theme-package.ts"
import { BLOCKS_FRAME } from "../ui/shell/blocks.ts"
import { WORKSPACE, WORKSPACE_FRAME } from "../ui/shell/shell.ts"
import { nextKeepAliveTasks } from "./block-keep.ts"
import { BlockWorkspace } from "./block-view.tsx"

const shown = createStore<string | null>(null)
const NO_TABS: readonly TabRow[] = []

export function ShowBlocks({ taskId }: { taskId: string }) {
  useLayoutEffect(() => {
    shown.set(taskId)
    return () => {
      if (shown.get() === taskId) shown.set(null)
    }
  }, [taskId])
  return null
}

export function SessionBlocks({ model }: { model: AppModel }) {
  const on = useStore(shown)
  const selection = useStore(model.selection)
  const allTabs = useStore(model.tabs)
  const payload = useStore(model.tasks)
  const remote = useStore(model.remote)
  const pack = useActiveThemePackage()
  const mode = useMode()
  const ownView = useStore(packageView)
  const task = on ? (selectedRow(payload, on) ?? remote.find((row) => row.id === on) ?? null) : null
  const panel = useTaskPanel(task?.id ?? "")
  const parked = useParkedBrowser(task?.id ?? "")
  const kept = useRef<TaskRow[]>([])
  const hasPages = (id: string) =>
    id === task?.id
      ? Boolean(columnOf(panel, "browser") || parked)
      : Boolean(parkedBrowserOf(id) || kept.current.some((row) => row.id === id))
  kept.current = nextKeepAliveTasks(kept.current, task, hasPages, payload?.tasks)
  const list = [...kept.current]
  if (task && !list.some((row) => row.id === task.id)) list.push(task)
  list.sort((a, b) => (a.id < b.id ? -1 : 1))
  const layers = list.map((row) => (
    <BlockWorkspace
      key={row.id}
      model={model}
      task={row.id === task?.id ? task : row}
      tabs={allTabs[row.id] ?? NO_TABS}
      tabsKnown={row.id in allTabs}
      active={row.id === task?.id}
    />
  ))
  const slots = pack?.manifest.slots
  const session = task
    ? {
        ...sessionSlotData(
          model,
          task,
          allTabs[task.id] ?? NO_TABS,
          selection.tabId,
          pack?.manifest,
          mode,
          false,
          ownView,
        ),
        onSend: (prompt: string) =>
          void sendPlain(model.client, { ...model.engineTarget(task.id), aside: true }, prompt),
      }
    : null
  return (
    <main
      data-tp-region={task ? "workspace" : undefined}
      data-session-blocks=""
      aria-hidden={!task || undefined}
      className={
        task
          ? `${WORKSPACE} ${WORKSPACE_FRAME} ${BLOCKS_FRAME} ${tpPaneCardClass(pack?.manifest.layout?.frame)}`
          : "hidden"
      }
    >
      {session && slots?.["session.header"] && <ThemeSlot slot="session.header" data={session} fallback={null} />}
      {task && !task.groupId && <StackStrip model={model} taskId={task.id} />}
      {task?.groupId && <AttemptsStrip model={model} taskId={task.id} groupId={task.groupId} />}
      {task && <PinnedDock model={model} session={task.id} />}
      {session && slots?.["session.body"] ? <ThemeSlot slot="session.body" data={session} fallback={layers} /> : layers}
      {session && <ThemeSlot slot="session.footer" data={session} fallback={null} />}
    </main>
  )
}

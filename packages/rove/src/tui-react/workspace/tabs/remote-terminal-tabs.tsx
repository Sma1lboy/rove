import { prefixAction } from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"
import { forwardVerb, requireMachine } from "@sma1lboy/rove-core/machines/forward.ts"
import type { TaskTabRow } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { useEffect, useMemo, useState } from "react"
import { bindByIds } from "../../context/keybindings"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { useBindings } from "../../lib/keymap"
import { useLatest } from "../../lib/use-latest"
import { Terminal } from "../../panes/terminal/Terminal"
import { useFarTabStatus } from "../hub-singleton"
import type { HeldQueue } from "../queued/held-queue"
import { QueuedLine } from "../queued/queued-line"
import { tabActivationListeners, takeNewTab } from "./terminal-tabs-shared"

const POLL_MS = 2000

async function verbOn<T>(machine: string, verb: string, params: Record<string, string>): Promise<T> {
  const envelope = await forwardVerb(requireMachine(machine), verb, params)
  if (!envelope.ok) throw new Error(envelope.error.message)
  return envelope.result as T
}

const queueOn = (machine: string): HeldQueue => ({
  list: (taskId) => verbOn(machine, "queue-list", { "task-id": taskId }),
  edit: (id, prompt) => verbOn(machine, "queue-edit", { id, prompt }),
  cancel: (id) => verbOn(machine, "queue-cancel", { id }),
  send: (id) => verbOn(machine, "queue-send", { id }),
})

function sessionKey(taskId: string, tab: TaskTabRow & { viewOf?: string }): string {
  return tab.viewOf ? `${tab.viewOf}::tab-1` : `${taskId}::${tab.id}`
}

function tabLabel(tab: TaskTabRow): string {
  return tab.title ?? tab.autoTitle ?? tab.lastTitle ?? tab.liveVendor ?? tab.vendor ?? tab.id
}

export const farTabLabel = (tab: TaskTabRow, index: number): string =>
  `${index + 1} ${tabLabel(tab)}${tab.alive === false && !tab.evicted ? " ✕" : ""}`

export function RemoteTerminalTabs(props: {
  readonly taskId: string
  readonly machine: string
  readonly host: string
  readonly worktree: string
  readonly focused: boolean
  readonly onNewTask?: () => void
}) {
  const { theme } = useTheme()
  const t = useT()
  const [tabs, setTabs] = useState<readonly TaskTabRow[] | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)

  // biome-ignore lint/correctness/useExhaustiveDependencies: tick is a refetch trigger
  useEffect(() => {
    let live = true
    const load = () =>
      verbOn<{ tabs?: TaskTabRow[] }>(props.machine, "get-task", { "task-id": props.taskId }).then(
        (res) => {
          if (!live) return
          const rows = (res.tabs ?? []).filter((tab) => tab.kind !== "content")
          setTabs(rows)
          setError(null)
          setActiveId((cur) => (cur && rows.some((tab) => tab.id === cur) ? cur : (rows[0]?.id ?? null)))
        },
        (err: unknown) => live && setError(err instanceof Error ? err.message : String(err)),
      )
    void load()
    const timer = setInterval(load, POLL_MS)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [props.machine, props.taskId, tick])

  const queue = useMemo(() => queueOn(props.machine), [props.machine])
  const refresh = () => setTick((n) => n + 1)
  const list = tabs ?? []
  const index = Math.max(
    0,
    list.findIndex((tab) => tab.id === activeId),
  )
  const active = list[index] ?? null
  const status = useFarTabStatus(props.taskId, active?.id ?? "")
  const step = (dir: 1 | -1) => {
    if (list.length === 0) return
    setActiveId(list[(index + dir + list.length) % list.length]?.id ?? null)
  }
  const run = (verb: string, params: Record<string, string>) =>
    void verbOn<{ tabId?: string }>(props.machine, verb, { "task-id": props.taskId, ...params })
      .then((res) => {
        if (res?.tabId) setActiveId(res.tabId)
        refresh()
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))

  const runRef = useLatest(run)
  useEffect(() => {
    const consume = () => {
      if (takeNewTab(props.taskId) === "shell") runRef.current("tab-new", { kind: "shell" })
    }
    consume()
    tabActivationListeners.add(consume)
    return () => {
      tabActivationListeners.delete(consume)
    }
  }, [props.taskId])

  useBindings(() => ({
    enabled: props.focused,
    bindings: bindByIds({
      "chat.tab.new": prefixAction(() => props.onNewTask?.()),
      "chat.tab.cycle-next": prefixAction(() => step(1)),
      "chat.tab.cycle-prev": prefixAction(() => step(-1)),
      "chat.tab.goto": (_evt, slot) => setActiveId(list[slot ?? 0]?.id ?? activeId),
      "chat.tab.close": prefixAction(() => active && run("tab-close", { tab: active.id })),
    }),
  }))

  return (
    <box flexDirection="column" flexGrow={1}>
      <box flexDirection="row" gap={2} paddingLeft={1} flexShrink={0}>
        <text fg={theme.textMuted}>{t("tasks.machine.runsOn", { host: props.host })}</text>
        {list.map((tab, i) => (
          <text key={tab.id} fg={tab.id === active?.id ? theme.focusAccent : theme.textMuted}>
            {farTabLabel(tab, i)}
          </text>
        ))}
      </box>
      {error ? (
        <text fg={theme.textMuted} paddingLeft={1}>
          {error}
        </text>
      ) : null}
      {active ? (
        <QueuedLine key={active.id} taskId={props.taskId} tabId={active.id} queue={queue} status={status} />
      ) : null}
      {tabs === null && error ? null : tabs === null ? (
        <text fg={theme.textMuted} paddingLeft={1}>
          {t("terminal.restoring")}
        </text>
      ) : active ? (
        <Terminal
          key={sessionKey(props.taskId, active)}
          taskId={sessionKey(props.taskId, active)}
          machine={props.machine}
          cwd={props.worktree}
          command={[]}
          focused={props.focused}
        />
      ) : (
        <text fg={theme.textMuted} paddingLeft={1}>
          {t("tasks.machine.noTabs", { host: props.host })}
        </text>
      )}
    </box>
  )
}

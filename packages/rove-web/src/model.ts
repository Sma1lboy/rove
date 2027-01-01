import { type ModPaneView, parseModUiPayload } from "@sma1lboy/rove-core/lib/pure/mods-core.ts"
import type { InboxChannelRow, TabRow, TaskRow, TasksPayload } from "rove-bridge/protocol"
import { applyTasksPatch, isStampPatch, isTasksPatch } from "rove-bridge/tasks-patch"
import { type BridgeClient, BridgeRequestError } from "./bridge.ts"
import { nextSky } from "./celestial/visits.ts"
import { onAttended } from "./inbox/attended.ts"
import { ViewingReport } from "./inbox/viewing.ts"
import { type TasksEdit, needsWorktree, provisioned, rowAdded, taskEdit } from "./lib/optimistic.ts"
import { markPerf, markSessionSwitch, startPerf } from "./lib/perf-marks.ts"
import { requestRemembered } from "./lib/remembered.ts"
import { type WithMods, fetchInstalledMods, installedMods, keepInstalledMods } from "./mods/installed-mods.ts"
import { heldForStart, tabCame } from "./new-session/start/starting.ts"
import { requestRows } from "./relay/rows.ts"
import { beforeLayer, layerDepth, layersSuppressed } from "./shell/back/layers.ts"
import { ArchivedSync } from "./shell/boot/archived-rows.ts"
import {
  type StoredSelection,
  type StoredVisit,
  addStoredVisit,
  canPersistBoot,
  changedTaskIds,
  createBootPersister,
  isTasksPayload,
  loadBootSnapshot,
  loadStoredSelection,
  loadStoredVisits,
  saveSelection,
  scheduleIdle,
} from "./shell/boot/boot-cache.ts"
import { tabSnapshots } from "./shell/boot/tab-snapshots.ts"
import { isNarrow, narrowPane } from "./shell/layout.ts"
import { type Store, createStore } from "./store.ts"
import { SELECTION_KEY, newSession, page, temporarySession } from "./ui.ts"

export type Selection = StoredSelection
export type Visit = StoredVisit

export interface Provision {
  readonly error: string | null
}

interface StandIn {
  readonly edit: TasksEdit
  readonly tab: TabRow
  readonly unmark: () => void
  came: boolean
}

const NO_TASKS: TasksPayload = { tasks: [], attention: [], gates: [] }
const TAB_READ_GAP_MS = 300
const VISITS_KEY = "rove.web.visits"
const SUBSCRIBE = { patches: true, archived: "later", builtinMods: true }

export function selectedRow(payload: TasksPayload | null, taskId: string | null): TaskRow | undefined {
  if (!taskId) return undefined
  return payload?.tasks.find((row) => row.id === taskId) ?? payload?.archived?.find((row) => row.id === taskId)
}

export function selectedLeft(before: readonly TaskRow[], after: readonly TaskRow[], taskId: string | null): boolean {
  const live = (rows: readonly TaskRow[], id: string) => rows.some((task) => task.id === id && !task.deleting)
  return taskId !== null && live(before, taskId) && !live(after, taskId)
}

const pageHidden = () => typeof document !== "undefined" && document.visibilityState === "hidden"

export class AppModel {
  readonly tasks: Store<TasksPayload | null> = createStore<TasksPayload | null>(null)
  readonly inboxChannels: Store<readonly InboxChannelRow[]> = createStore<readonly InboxChannelRow[]>([])
  readonly remote: Store<readonly TaskRow[]> = createStore<readonly TaskRow[]>([])
  readonly tabs: Store<Readonly<Record<string, readonly TabRow[]>>> = createStore({})
  readonly refreshTabsNow = (taskId: string) => this.refreshTabs([taskId])
  private readonly receiveTabs = tabSnapshots(this)
  readonly tabsSettled: Store<boolean> = createStore(false)
  readonly mods: Store<readonly ModPaneView[]> = createStore<readonly ModPaneView[]>([])
  readonly installedMods: Store<ReadonlySet<string>>
  readonly selection: Store<Selection> = createStore(loadStoredSelection(SELECTION_KEY))
  readonly visits: Store<readonly Visit[]> = createStore(loadStoredVisits(VISITS_KEY))
  private tabTimer: number | null = null
  private tabsReadAt = Number.NEGATIVE_INFINITY
  private tabScope: Set<string> | null = new Set()
  private readonly tabSets = new Map<string, string>()
  private readonly tabReads = new Map<string, number>()
  private readonly tabsTaken = new Map<string, number>()
  private readonly tabsReading = new Set<string>()
  private firstReadAt = Number.NEGATIVE_INFINITY
  private readonly lastTabByTask = new Map<string, string>()
  private batchTabsSupported = true
  private syncing: Promise<void> | null = null
  private served: TasksPayload | null = null
  private readonly archived: ArchivedSync
  hasLiveTasks = () => this.served !== null
  private readonly edits = new Map<TasksEdit, boolean>()
  private pendingSelect: string | null = null
  readonly opening = createStore<ReadonlySet<string>>(new Set())
  readonly provisioning = createStore<Readonly<Record<string, Provision>>>({})
  private readonly standIns = new Map<string, StandIn>()
  fillingTab = false
  readonly viewing: ViewingReport
  private taskShown = true
  private readonly bootPersist: { readonly schedule: () => void; readonly flush: () => void }
  private cancelIdleMods: (() => void) | null = null
  private cancelIdleRepos: (() => void) | null = null
  viewingExtras: () => Readonly<Record<string, unknown>> = () => ({})

  constructor(
    readonly client: BridgeClient,
    opts?: { readonly cacheBoot?: boolean },
  ) {
    client.holds = heldForStart
    const cacheBoot = opts?.cacheBoot ?? true
    this.viewing = new ViewingReport(client)
    this.archived = new ArchivedSync(client, cacheBoot, {
      get: () => this.served,
      hold: (payload) => {
        this.served = payload
      },
      accept: (payload) => this.acceptTasks(payload),
    })
    this.bootPersist = createBootPersister(cacheBoot, () => ({
      boot: { tasks: this.tasks.get(), remote: this.remote.get(), tabs: this.tabs.get() },
      selectedTaskId: this.selection.get().taskId,
      recentTaskIds: this.visits.get().map((v) => v.taskId),
    }))
    this.installedMods = createStore(installedMods(client))
    if (cacheBoot) {
      const endHydrate = startPerf("boot:swr-hydrate")
      const boot = loadBootSnapshot()
      this.tasks.set(boot.tasks)
      this.remote.set(boot.remote)
      this.tabs.set(boot.tabs)
      const count = (boot.tasks?.tasks.length ?? 0) + boot.remote.length
      endHydrate({ source: boot.tasks ? "swr" : "miss", detail: { tasks: count } })
    }
    client.onOpen(() => {
      void this.resync()
      this.viewing.reset()
      this.reportViewing()
      if (canPersistBoot()) {
        this.cancelIdleMods?.()
        this.cancelIdleRepos?.()
        this.cancelIdleMods = scheduleIdle(() => void this.refreshMods(), 1000)
        this.cancelIdleRepos = scheduleIdle(() => {
          requestRemembered(client, "github.repos").catch(() => {})
        }, 2500)
      }
    })
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", () => {
        this.reportViewing()
        if (document.visibilityState === "visible") void this.refreshMods()
        else this.bootPersist.flush()
      })
    }
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      onAttended(() => this.reportViewing())
      window.addEventListener("pagehide", () => {
        this.reportViewing(true)
        this.bootPersist.flush()
      })
    }
    client.on("tasks", (data) => isTasksPayload(data) && this.acceptTasks(data))
    client.on("tasks.patch", (data) => {
      const base = this.served
      if (!base || !isTasksPatch(data) || data.from !== base.rev) return void this.resync()
      const next = applyTasksPatch(base, data)
      if (isStampPatch(data)) this.served = next
      else this.acceptTasks(next)
    })
    client.on("tabs", (data) => this.scheduleTabRefresh(changedTaskIds(data)))
    client.on("mods", (data) => this.mods.set(parseModUiPayload(data) ?? []))
  }

  private resync(): Promise<void> {
    this.syncing ??= requestRows<WithMods<TasksPayload>>(this.client, "tasks.subscribe", SUBSCRIBE)
      .then(({ builtinMods: mods, ...payload }) => {
        if (mods) this.installedMods.set(keepInstalledMods(this.client, { mods }))
        this.archived.snapshot(payload, this.selection.get().taskId, this.tasks.get())
      })
      .catch(() => {})
      .finally(() => {
        this.syncing = null
      })
    return this.syncing
  }

  async refreshMods(): Promise<void> {
    this.installedMods.set(await fetchInstalledMods(this.client).catch(() => this.installedMods.get()))
  }

  onSelect: () => void = () => {}

  setTaskShown(shown: boolean): void {
    if (this.taskShown === shown) return
    this.taskShown = shown
    this.reportViewing()
  }

  select(taskId: string, tabId: string | null = null, reopen = false): void {
    if (isNarrow() && !layersSuppressed()) {
      const depth = layerDepth()
      if (depth === 0 || (depth === 1 && (page.get() === "inbox" || page.get() === "more"))) beforeLayer()
    }
    markSessionSwitch(taskId)
    this.onSelect()
    this.commitSelection(taskId, tabId)
    if (!this.opening.get().has(taskId) && needsWorktree(this.tasks.get()?.tasks, taskId, reopen))
      void this.provision(taskId)
  }

  private rememberedTab(taskId: string, tabs: readonly TabRow[]): string | null {
    const has = (id: string | null) => tabs.some((tab) => tab.id === id)
    const last = this.lastTabByTask.get(taskId)
    if (last && has(last)) return last
    return this.visits.get().find((v) => v.taskId === taskId && has(v.tabId))?.tabId ?? null
  }

  private commitSelection(taskId: string, tabId: string | null, filling = false): void {
    this.fillingTab = filling
    const tabs = this.tabs.get()[taskId] ?? []
    const next = { taskId, tabId: tabId ?? this.rememberedTab(taskId, tabs) ?? preferredTab(tabs)?.id ?? null }
    if (next.tabId) this.lastTabByTask.set(taskId, next.tabId)
    this.selection.set(next)
    saveSelection(SELECTION_KEY, next)
    this.visits.set(addStoredVisit(VISITS_KEY, next))
    this.reportViewing()
    this.bootPersist.schedule()
    if (!(taskId in this.tabs.get())) this.readFirstTabs(taskId)
  }

  reportViewing(leaving = false): void {
    const { taskId, tabId } = this.selection.get()
    const hidden = leaving || pageHidden()
    const shown = !hidden && taskId && this.taskShown
    this.viewing.send(shown ? { taskId, ...(tabId ? { tabId } : {}), ...this.viewingExtras() } : null, leaving)
  }

  private async provision(taskId: string): Promise<void> {
    const say = (now: Provision | null) => {
      const { [taskId]: _, ...rest } = this.provisioning.get()
      this.provisioning.set(now ? { ...rest, [taskId]: now } : rest)
    }
    if (this.provisioning.get()[taskId]?.error === null) return
    say({ error: null })
    try {
      await this.client.request("task.ensureWorktree", { taskId })
      say(null)
      const payload = this.tasks.get()
      if (payload) this.tasks.set(provisioned(taskId)(payload))
    } catch (err) {
      say({ error: err instanceof Error ? err.message : String(err) })
    }
  }

  standIn(row: TaskRow, tab: TabRow): void {
    this.standOut(row.id, false)
    const edit = rowAdded(row)
    this.standIns.set(row.id, { edit, tab, unmark: this.markOpening(row.id), came: false })
    this.edits.set(edit, false)
    if (this.served) this.acceptTasks(this.served, true)
    else this.tasks.set(edit(this.tasks.get() ?? NO_TASKS))
    this.tabs.set({ ...this.tabs.get(), [row.id]: [tab] })
  }

  standOut(taskId: string, came: boolean): void {
    const one = this.standIns.get(taskId)
    if (!one) return
    this.standIns.delete(taskId)
    one.unmark()
    if (came && !this.serves(taskId)) this.edits.set(one.edit, true)
    else this.edits.delete(one.edit)
    if (came) void this.refreshTabsNow(taskId)
    else if (this.served) this.acceptTasks(this.served, true)
  }

  serves = (taskId: string): boolean => this.served?.tasks.some((task) => task.id === taskId) === true
  hasFirstTab = (taskId: string): boolean => this.standIns.get(taskId)?.came === true

  selectWhenListed(taskId: string): void {
    if ([...(this.tasks.get()?.tasks ?? []), ...this.remote.get()].some((t) => t.id === taskId)) this.select(taskId)
    else this.pendingSelect = taskId
  }

  markOpening(taskId: string): () => void {
    this.opening.set(new Set(this.opening.get()).add(taskId))
    return () => this.opening.set(new Set([...this.opening.get()].filter((id) => id !== taskId)))
  }

  isOpen(taskId: string): boolean {
    if (!this.taskShown || pageHidden()) return false
    return this.selection.get().taskId === taskId || this.pendingSelect === taskId || this.opening.get().has(taskId)
  }

  engineTarget(taskId: string): { taskId: string; tabId?: string } {
    const { taskId: selectedTask, tabId } = this.selection.get()
    const tab = selectedTask === taskId ? this.tabs.get()[taskId]?.find((row) => row.id === tabId) : undefined
    return tab?.kind === "engine" ? { taskId, tabId: tab.id } : { taskId }
  }

  private tabbedTasks(): readonly TaskRow[] {
    const payload = this.tasks.get()
    const open = payload?.archived?.find((task) => task.id === this.selection.get().taskId)
    return [
      ...(payload?.tasks ?? []),
      ...(open ? [open] : []),
      ...this.remote.get().filter((task) => !task.machine?.stale),
    ]
  }

  act<T = unknown>(op: string, args: Readonly<Record<string, unknown>>): Promise<T> {
    const edit = taskEdit(op, args, [...(this.tasks.get()?.tasks ?? []), ...this.remote.get()])
    const send = () => this.client.request<T>(op, args)
    return edit ? this.optimistic(edit, send) : send()
  }

  closeTab(taskId: string, tabId: string): Promise<void> {
    return this.tabAct(taskId, "tab.close", { taskId, tabId }, (tabs) => tabs.filter((tab) => tab.id !== tabId))
  }

  renameTab(taskId: string, tabId: string, title: string): Promise<void> {
    return this.tabAct(taskId, "tab.rename", { taskId, tabId, title }, (tabs) =>
      tabs.map((tab) => (tab.id === tabId ? { ...tab, title } : tab)),
    )
  }

  private async tabAct(
    taskId: string,
    op: string,
    args: Readonly<Record<string, unknown>>,
    edit: (tabs: readonly TabRow[]) => readonly TabRow[],
  ): Promise<void> {
    const shown = this.tabs.get()[taskId]
    if (shown) {
      this.tabsTaken.set(taskId, this.tabReads.get(taskId) ?? 0)
      this.tabs.set({ ...this.tabs.get(), [taskId]: edit(shown) })
      this.reselectIfClosed(taskId)
    }
    try {
      await this.client.request(op, args)
    } finally {
      await this.refreshTabs([taskId])
    }
  }

  async optimistic<T>(edit: TasksEdit, request: () => Promise<T>): Promise<T> {
    this.edits.set(edit, false)
    const open = this.selection.get()
    if (this.served) this.acceptTasks(this.served, true)
    try {
      const result = await request()
      void Promise.resolve(this.syncing).then(() => this.edits.has(edit) && this.edits.set(edit, true))
      return result
    } catch (err) {
      this.edits.delete(edit)
      if (this.served) this.acceptTasks(this.served, true)
      const back = open.taskId !== null && this.selection.get().taskId === null
      if (back && selectedRow(this.tasks.get(), open.taskId)) this.commitSelection(open.taskId as string, open.tabId)
      throw err
    }
  }

  private acceptTasks(served: TasksPayload, redraw = false): void {
    const firstLive = this.served === null
    this.served = served
    const channels = served.inboxChannels ?? []
    if (JSON.stringify(channels) !== JSON.stringify(this.inboxChannels.get())) this.inboxChannels.set(channels)
    let payload = served
    for (const [edit, confirmed] of this.edits) {
      const next = edit(payload)
      if (confirmed && !redraw && next.tasks.length === payload.tasks.length) this.edits.delete(edit)
      else payload = next
    }
    const before = [...(this.tasks.get()?.tasks ?? []), ...this.remote.get()]
    const nextRemote = payload.tasks.filter((task) => task.machine)
    const prevRemote = this.remote.get()
    if (nextRemote.length !== prevRemote.length || nextRemote.some((task, i) => task !== prevRemote[i])) {
      this.remote.set(nextRemote)
    }
    const archived = payload.archived ?? (payload.archivedKey ? this.tasks.get()?.archived : undefined)
    this.tasks.set({ ...payload, archived, tasks: payload.tasks.filter((task) => !task.machine) })
    this.archived.keep(served)
    if (firstLive) markPerf("boot:tasks-live", { detail: { tasks: payload.tasks.length } })
    this.bootPersist.schedule()
    if (selectedLeft(before, payload.tasks, this.selection.get().taskId)) this.leaveForNewTask()
    if (this.pendingSelect && payload.tasks.some((task) => task.id === this.pendingSelect)) {
      this.select(this.pendingSelect)
      this.pendingSelect = null
    }
    const listed = this.tabbedTasks()
    const kept = new Set(listed.map((task) => task.id))
    const known = this.tabs.get()
    if (Object.keys(known).some((id) => !kept.has(id))) {
      this.tabs.set(Object.fromEntries(Object.entries(known).filter(([id]) => kept.has(id))))
    }
    for (const id of this.tabSets.keys()) if (!kept.has(id)) this.tabSets.delete(id)
    for (const id of this.lastTabByTask.keys()) if (!kept.has(id)) this.lastTabByTask.delete(id)
    const changed = listed.filter((task) => {
      const set = Object.entries(task.tabStatus ?? {})
        .map(([id, tab]) => `${id}:${tab.alive}:${tab.tracked}:${tab.engine ?? ""}`)
        .sort()
        .join(" ")
      if (this.tabSets.get(task.id) === set) return false
      this.tabSets.set(task.id, set)
      return true
    })
    if (changed.length > 0) this.scheduleTabRefresh(changed.map((task) => task.id))
  }

  private leaveForNewTask(): void {
    const composing = newSession.get()
    const pane = narrowPane.get()
    const none = { taskId: null, tabId: null }
    saveSelection(SELECTION_KEY, none, this.selection.get().taskId)
    this.selection.set(none)
    this.reportViewing()
    if (!temporarySession(composing)) newSession.set(composing ?? { ungrouped: true, sky: nextSky() })
    narrowPane.set(composing || page.get() ? pane : "sidebar")
  }

  private scheduleTabRefresh(taskIds?: readonly string[]): void {
    if (!taskIds) this.tabScope = null
    else for (const id of taskIds) this.tabScope?.add(id)
    if (this.tabTimer !== null) return
    const delay = Math.max(0, this.tabsReadAt + TAB_READ_GAP_MS - Date.now())
    this.tabTimer = window.setTimeout(() => {
      this.tabTimer = null
      this.tabsReadAt = Date.now()
      const scope = this.tabScope
      this.tabScope = new Set()
      const ids = scope ? [...scope] : this.tabbedTasks().map((task) => task.id)
      const open = this.selection.get().taskId
      const far = new Set(this.remote.get().map((task) => task.id))
      const rest = ids.filter((id) => id !== open)
      for (const group of [
        ids.filter((id) => id === open),
        rest.filter((id) => !far.has(id)),
        rest.filter((id) => far.has(id)),
      ])
        if (group.length > 0) void this.refreshTabs(group)
    }, delay)
  }

  private readFirstTabs(taskId: string): void {
    if (this.tabsReading.has(taskId)) return
    const soon = Date.now() - this.firstReadAt < TAB_READ_GAP_MS
    if (soon) this.scheduleTabRefresh([taskId])
    else {
      this.firstReadAt = Date.now()
      if (this.tasks.get()) this.tabScope ??= new Set(this.tabbedTasks().map((task) => task.id))
      this.tabScope?.delete(taskId)
      void this.refreshTabs([taskId])
    }
  }

  private async refreshTabs(taskIds: readonly string[]): Promise<void> {
    for (const id of taskIds) this.tabsReading.add(id)
    await this.readTabs(taskIds)
    for (const id of taskIds) this.tabsReading.delete(id)
  }

  private applyTabs(rows: readonly (readonly [string, readonly TabRow[]])[]): void {
    if (rows.length === 0) return
    this.receiveTabs(rows.map(([id, tabs]) => [id, this.tabsOrStandIn(id, tabs)] as const))
    for (const [taskId] of rows) this.reselectIfClosed(taskId)
    this.bootPersist.schedule()
  }

  private tabsOrStandIn(taskId: string, tabs: readonly TabRow[]): readonly TabRow[] {
    const one = this.standIns.get(taskId)
    if (!one) return tabs
    if (tabs.length === 0) return [one.tab]
    one.came = true
    tabCame(taskId)
    return tabs
  }

  private nextTabRead(taskId: string): number {
    const read = (this.tabReads.get(taskId) ?? 0) + 1
    this.tabReads.set(taskId, read)
    return read
  }

  private takesTabs(taskId: string, read: number): boolean {
    if (read <= (this.tabsTaken.get(taskId) ?? 0)) return false
    this.tabsTaken.set(taskId, read)
    return true
  }

  private async readTabs(asked: readonly string[]): Promise<void> {
    const taskIds = asked.filter((id) => !this.standIns.has(id) || this.serves(id))
    if (taskIds.length > 1 && this.batchTabsSupported) {
      const reads = new Map<string, number>()
      for (const taskId of taskIds) reads.set(taskId, this.nextTabRead(taskId))
      try {
        const res = await this.client.request<{ tabsByTask?: Record<string, TabRow[]> }>("tasks.tabs", { taskIds })
        if (res && typeof res.tabsByTask === "object" && res.tabsByTask !== null) {
          const current = ([id, tabs]: [string, unknown]) =>
            Array.isArray(tabs) && this.takesTabs(id, reads.get(id) ?? 0)
          this.applyTabs(Object.entries(res.tabsByTask).filter(current))
          if (!this.tabsSettled.get()) this.tabsSettled.set(true)
          return
        }
        this.batchTabsSupported = false
      } catch (err) {
        if (
          err instanceof BridgeRequestError &&
          (err.code === "UNKNOWN_OP" || err.code === "BAD_ARGS" || err.code === "BAD_FRAME")
        ) {
          this.batchTabsSupported = false
        } else {
          if (!this.tabsSettled.get()) this.tabsSettled.set(true)
          return
        }
      }
    }
    const batched: [string, readonly TabRow[], number][] = []
    await Promise.all(
      taskIds.map(async (taskId) => {
        const read = this.nextTabRead(taskId)
        const reply = await this.client.request<{ tabs: TabRow[] }>("task.tabs", { taskId }).catch(() => null)
        if (!reply || !this.takesTabs(taskId, read)) return
        if (taskIds.length === 1 || this.selection.get().taskId === taskId) {
          this.applyTabs([[taskId, reply.tabs]])
        } else {
          batched.push([taskId, reply.tabs, read])
        }
      }),
    )
    this.applyTabs(
      batched.filter(([id, , read]) => this.tabsTaken.get(id) === read).map(([id, tabs]) => [id, tabs] as const),
    )
    if (!this.tabsSettled.get()) this.tabsSettled.set(true)
  }

  private reselectIfClosed(taskId: string): void {
    const selected = this.selection.get()
    if (selected.taskId !== taskId) return
    const tabs = this.tabs.get()[taskId] ?? []
    if (tabs.some((tab) => tab.id === selected.tabId) || (selected.tabId === null && !preferredTab(tabs))) return
    this.commitSelection(taskId, null, true)
  }
}

export function preferredTab(tabs: readonly TabRow[]): TabRow | undefined {
  return tabs.find((tab) => tab.alive !== false) ?? tabs[0]
}

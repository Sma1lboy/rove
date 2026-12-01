/**
 * What a slot's `"data"` list adds to its data (`SlotExtras`): the session list, and the selected session's
 * commits, changed files, conversation, context, PR checks; plus every engine's usage and every session's
 * recent engine events. Each reader does nothing until a slot of the active package asks for its kind.
 */

import { narrowUsageChip } from "@sma1lboy/rove-core/lib/usage-core.ts"
import type {
  SlotActivityEvent,
  SlotChangedFile,
  SlotCheck,
  SlotCommit,
  SlotContext,
  SlotDataKind,
  SlotExtras,
  SlotSession,
  SlotTranscriptEntry,
  SlotUsageReading,
  ThemePackageManifest,
} from "@sma1lboy/rove-core/theme/package/index.ts"
import { useEffect, useMemo, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { everyVisible } from "../every-visible.ts"
import { answerGate } from "../inbox-peek.ts"
import { type AppModel, selectedRow } from "../model.ts"
import type { Mode } from "../prefs-theme.ts"
import { stateOf } from "../rail-states.ts"
import { lastReply, requestRemembered } from "../remembered.ts"
import { useStore } from "../store.ts"
import { EMPTY, type ReadReply, addPage } from "../transcript-data.ts"
import { useTranscript } from "../transcript-load.ts"
import { engineColorForPack } from "./apply.ts"

const POLL_MS = 15_000
const ACTIVITY_SESSIONS = 24
/** After an engine event, how long a session stays quiet before its activity is read again. */
const LIVE_REREAD_MS = 1_200
/** `output.read` hands out 50 messages a page. */
const ACTIVITY_PAGES = 3

const aheadOf = (task: TaskRow): number | undefined =>
  task.changes && !("unreadable" in task.changes) ? task.changes.ahead : undefined

const repoName = (task: TaskRow): string | undefined => (task.repo ? task.repo.split("/").pop() : undefined)

/** The session's directory by its last segment; nothing for one that runs in the repo's own checkout. */
export const ownWorktree = (task: TaskRow): string | undefined =>
  task.workspace && task.workspace !== task.repo ? task.workspace.split("/").pop() : undefined

const ms = (iso: string | undefined): number => (iso ? Date.parse(iso) || 0 : 0)

export function slotSession(
  row: TaskRow,
  model: AppModel,
  manifest: ThemePackageManifest | undefined,
  mode: Mode,
  selectedId: string | null,
): SlotSession {
  const changes = row.changes && !("unreadable" in row.changes) ? row.changes : undefined
  return {
    id: row.id,
    title: row.label,
    repo: repoName(row),
    branch: row.branch || undefined,
    worktree: ownWorktree(row),
    engineId: row.engine?.id ?? undefined,
    engineName: row.engine?.name,
    engineColor: engineColorForPack(manifest, row.engine, mode),
    model: row.model,
    engineFamily: row.engine?.protocol,
    baseRef: row.baseRef,
    statusKind: row.rowStatus?.kind ?? "idle",
    state: stateOf(row),
    since: row.rowStatus?.since ?? 0,
    ahead: aheadOf(row),
    diffStats: changes ? { files: 0, added: changes.added, removed: changes.deleted } : undefined,
    pr: row.pr?.number
      ? { number: row.pr.number, state: row.pr.lifecycle, url: row.pr.url, checkState: row.pr.checkState }
      : undefined,
    parentId: row.parentTaskId,
    createdAt: ms(row.createdAt) || undefined,
    selected: row.id === selectedId,
    onSelect: () => model.select(row.id),
  }
}

/** One remembered read, repeated when `stamp` moves and every `pollMs` while the page shows. */
function useRead<T>(
  model: AppModel,
  op: string,
  params: Record<string, unknown> | null,
  stamp: unknown = 0,
  pollMs = 0,
): T | undefined {
  const key = params ? JSON.stringify(params) : null
  const [, redraw] = useState(0)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` is `params` by value; `stamp` is the reread signal
  useEffect(() => {
    if (!params) return
    let live = true
    const read = () =>
      requestRemembered<T>(model, op, params).then(
        () => live && redraw((n) => n + 1),
        () => {},
      )
    void read()
    const stop = pollMs > 0 ? everyVisible(pollMs, read) : undefined
    return () => {
      live = false
      stop?.()
    }
  }, [model, op, key, stamp, pollMs])
  return params ? lastReply<T>(model, op, params) : undefined
}

interface UsageRow {
  readonly vendor: string
  readonly name: string
  readonly capturedAt: number
  readonly windows: readonly { kind: string; label: string; percent: number; resetsAt: number | null }[]
}

function usageReadings(
  rows: readonly UsageRow[],
  manifest: ThemePackageManifest | undefined,
  mode: Mode,
): SlotUsageReading[] {
  const now = Date.now()
  return rows.flatMap((row) =>
    row.windows.map((window) => ({
      label: row.name,
      pct: window.percent,
      tone: narrowUsageChip({ capturedAt: row.capturedAt, windows: [window] }, now)?.tone ?? "ok",
      detail: window.label,
      engineId: row.vendor,
      engineColor: engineColorForPack(manifest, { id: row.vendor, protocol: row.vendor }, mode),
      window: window.kind,
      resetsAt: window.resetsAt ?? undefined,
    })),
  )
}

interface EventRow {
  readonly kind: string
  readonly at: number
  readonly detail?: string
}

/** One session's tool calls (from its conversation) and engine lifecycle events (from the daemon's recent ring). */
async function readActivity(model: AppModel, taskId: string): Promise<SlotActivityEvent[]> {
  const history = async () => {
    let page = EMPTY
    let cursor: string | null | undefined
    for (let n = 0; n < ACTIVITY_PAGES && cursor !== null; n++) {
      const reply = await model.client
        .request<ReadReply>("output.read", { taskId, limit: 50, ...(cursor ? { cursor, source: "history" } : {}) })
        .catch(() => null)
      page = addPage(page, reply?.history?.messages ?? [], reply?.history?.firstIndex ?? 0)
      cursor = reply?.olderCursor ?? null
    }
    return page
  }
  const [page, ring] = await Promise.all([
    history(),
    model.client.request<{ events: readonly EventRow[] }>("task.events", { taskId, limit: 100 }).catch(() => null),
  ])
  const tools = page.entries.flatMap((entry) =>
    entry.tools.map((tool) => ({
      sessionId: taskId,
      kind: page.failed.has(tool.callId) ? "tool-failed" : "tool",
      at: ms(entry.at),
      detail: tool.name,
      summary: tool.summary,
      endedAt: ms(page.ended.get(tool.callId)) || undefined,
    })),
  )
  const thoughts = [...page.thoughts.values()].map((thought) => ({
    sessionId: taskId,
    kind: "thinking",
    at: ms(thought.at),
    detail: "",
    summary: thought.text.slice(0, 200),
  }))
  const lifecycle = (ring?.events ?? []).map((e) => ({
    sessionId: taskId,
    kind: e.kind,
    at: e.at,
    detail: e.detail ?? "",
  }))
  return [...tools, ...thoughts, ...lifecycle].filter((e) => e.at > 0)
}

/**
 * Recent activity of the sessions that moved last. A session is reread when its row changes, and a running one on a timer.
 * ponytail: up to four requests per session, capped at ACTIVITY_SESSIONS; one batched op if lists outgrow it.
 */
function useActivity(model: AppModel, rows: readonly TaskRow[] | null): readonly SlotActivityEvent[] | undefined {
  const [bySession, setBySession] = useState<ReadonlyMap<string, readonly SlotActivityEvent[]>>(new Map())
  const read = useRef(new Map<string, string>())
  const recent = rows ? [...rows].sort((a, b) => ms(b.updatedAt) - ms(a.updatedAt)).slice(0, ACTIVITY_SESSIONS) : null
  const stamps = recent?.map((row) => `${row.id}@${row.updatedAt}:${row.rowStatus?.since ?? 0}`).join(",") ?? null
  const running =
    recent
      ?.filter((row) => row.rowStatus?.kind === "running")
      .map((row) => row.id)
      .join(",") ?? ""
  useEffect(() => {
    if (!stamps) return
    let live = true
    const load = (ids: readonly string[]) =>
      void Promise.all(ids.map(async (id) => [id, await readActivity(model, id)] as const)).then(
        (loaded) => live && loaded.length > 0 && setBySession((prev) => new Map([...prev, ...loaded])),
      )
    const stale = stamps.split(",").filter((stamp) => {
      const [id = "", at = ""] = stamp.split("@")
      const fresh = read.current.get(id) === at
      read.current.set(id, at)
      return !fresh
    })
    load(stale.map((stamp) => stamp.split("@")[0] ?? ""))
    const stop = running ? everyVisible(POLL_MS, () => load(running.split(","))) : undefined
    // An engine event as it happens: the package sees it at once, then the session's reread brings the call's
    // arguments and replaces it.
    const rereads = new Map<string, ReturnType<typeof setTimeout>>()
    const off = model.client.on("engine.event", (data) => {
      const event = data as { taskId?: unknown; kind?: unknown; at?: unknown; detail?: unknown }
      if (typeof event?.taskId !== "string" || typeof event.kind !== "string" || typeof event.at !== "number") return
      const { taskId, kind, at } = event
      if (!read.current.has(taskId)) return
      const now: SlotActivityEvent = {
        sessionId: taskId,
        kind,
        at,
        detail: typeof event.detail === "string" ? event.detail : "",
      }
      setBySession((prev) => new Map(prev).set(taskId, [...(prev.get(taskId) ?? []), now]))
      clearTimeout(rereads.get(taskId))
      rereads.set(
        taskId,
        setTimeout(() => load([taskId]), LIVE_REREAD_MS),
      )
    })
    return () => {
      live = false
      stop?.()
      off()
      for (const timer of rereads.values()) clearTimeout(timer)
    }
  }, [model, stamps, running])
  return useMemo(
    () => (stamps ? [...bySession.values()].flat().sort((a, b) => a.at - b.at) : undefined),
    [bySession, stamps],
  )
}

/** The kinds the active package's slots ask for. A `panel.section` component always got the first two. */
export function slotDataKinds(manifest: ThemePackageManifest | undefined, slot: string): readonly SlotDataKind[] {
  const spec = manifest?.slots?.[slot as keyof NonNullable<ThemePackageManifest["slots"]>]
  if (!spec?.component) return []
  return spec.data ?? (slot === "panel.section" ? ["commits", "sessions"] : [])
}

/** `kinds` read for the selected session. Every reader idles on a kind that is not listed. */
export function useSlotExtras(
  model: AppModel,
  kinds: readonly SlotDataKind[],
  manifest: ThemePackageManifest | undefined,
  mode: Mode,
): SlotExtras {
  const want = (kind: SlotDataKind) => kinds.includes(kind)
  const payload = useStore(model.tasks)
  const selection = useStore(model.selection)
  const tabs = useStore(model.tabs)
  const task = selectedRow(payload, selection.taskId) ?? null
  const taskId = task?.id ?? null
  const ahead = (task && aheadOf(task)) ?? 0
  const changed = task?.changes && !("unreadable" in task.changes) ? task.changes.added + task.changes.deleted : 0

  const refs = useRead<{ commits: readonly SlotCommit[] }>(
    model,
    "diff.refs",
    want("commits") && taskId && ahead > 0 ? { taskId } : null,
    ahead,
  )
  const diff = useRead<{
    files: readonly { path: string; status: string; added: number | null; deleted: number | null }[]
  }>(model, "diff.files", want("files") && taskId ? { taskId } : null, `${ahead}:${changed}`)
  const usage = useRead<{ usage: readonly UsageRow[] | null }>(model, "usage.get", want("usage") ? {} : null, 0, 60_000)
  const engineTab = taskId ? (tabs[taskId] ?? []).find((tab) => tab.kind === "engine")?.id : undefined
  const meter = useRead<{ meter: SlotContext | null }>(
    model,
    "context.usage",
    want("context") && taskId && engineTab ? { taskId, tabId: engineTab, probe: false } : null,
    0,
    POLL_MS,
  )
  const checks = useRead<{ checks?: readonly SlotCheck[] }>(
    model,
    "pr.checks",
    want("checks") && taskId && task?.pr?.number ? { taskId } : null,
    task?.pr?.checkState,
    60_000,
  )
  const loaded = useTranscript(model, want("transcript") && taskId ? taskId : "", want("transcript"))
  const transcript = useMemo((): readonly SlotTranscriptEntry[] | undefined => {
    if (loaded.state.kind !== "ready") return undefined
    const { entries, failed, outputs, ended, thoughts } = loaded.state.transcript
    const drawn = new Set(entries.map((entry) => entry.index))
    // A message that was only reasoning has no entry of its own: it becomes one with no text.
    const alone = [...thoughts].flatMap(([index, thought]) =>
      drawn.has(index) ? [] : [{ index, role: "assistant" as const, at: thought.at, text: "", tools: [] }],
    )
    return [...entries, ...alone]
      .sort((x, y) => x.index - y.index)
      .map((entry) => ({
        index: entry.index,
        role: entry.role,
        at: ms(entry.at),
        text: entry.text,
        thinking: thoughts.get(entry.index)?.text,
        tools: entry.tools.map((tool) => ({
          id: tool.callId,
          name: tool.name,
          summary: tool.summary,
          failed: failed.has(tool.callId),
          input: tool.input,
          output: outputs.get(tool.callId),
          endedAt: ms(ended.get(tool.callId)) || undefined,
        })),
      }))
  }, [loaded.state])

  const rows = payload?.tasks ?? []
  const activity = useActivity(model, want("activity") ? rows : null)

  return {
    ...(want("sessions") ? { sessions: rows.map((row) => slotSession(row, model, manifest, mode, taskId)) } : {}),
    ...(want("commits") ? { commits: refs?.commits.slice(0, ahead) ?? [] } : {}),
    ...(want("files")
      ? {
          files: (diff?.files ?? []).map(
            (f): SlotChangedFile => ({ path: f.path, status: f.status, added: f.added ?? 0, removed: f.deleted ?? 0 }),
          ),
        }
      : {}),
    ...(want("transcript") ? { transcript: transcript ?? [] } : {}),
    ...(want("usage") ? { usage: usageReadings(usage?.usage ?? [], manifest, mode) } : {}),
    ...(want("context") ? { context: meter?.meter ?? null } : {}),
    ...(want("checks") ? { checks: checks?.checks ?? [] } : {}),
    ...(want("activity") ? { activity: activity ?? [] } : {}),
    ...(want("decisions")
      ? {
          decisions: (payload?.gates ?? [])
            .filter((gate) => gate.status === "open")
            .map((gate) => ({
              id: gate.id,
              sessionId: gate.taskId,
              question: gate.question,
              options: gate.options,
              recommended: gate.recommended,
              at: ms(gate.createdAt),
              onAnswer: (answer: { option: string } | { text: string }) => void answerGate(model, gate.id, answer),
            })),
        }
      : {}),
  }
}

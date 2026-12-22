import { readFile } from "node:fs/promises"
import { type AttentionInboxItem, isAttentionInboxState, isRoutineInboxState } from "../../contracts/contracts.ts"
import { logDaemonError } from "../../infra/crash-log.ts"
import { writeJsonAtomic } from "../../infra/json-file.ts"

export type StatusMarks = ReadonlyMap<string, number>

interface AttentionInboxFile {
  readonly version: 1
  readonly items: AttentionInboxItem[]
  readonly restoresSeen?: string[]
  readonly statusMark?: number
  readonly statusMarks?: Record<string, number>
}

function normalizeItem(value: unknown): AttentionInboxItem | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const item = value as Partial<AttentionInboxItem>
  const taskless = item.taskId === null || item.taskId === undefined
  if (taskless ? !isRoutineInboxState(item.state) : typeof item.taskId !== "string" || item.taskId.length === 0) {
    return null
  }
  if (item.tabId !== null && typeof item.tabId !== "string") return null
  if (!isAttentionInboxState(item.state)) return null
  if (typeof item.at !== "number" || !Number.isFinite(item.at)) return null
  return {
    taskId: taskless ? null : (item.taskId as string),
    tabId: item.tabId,
    state: item.state,
    ...(item.detail ? { detail: item.detail } : {}),
    ...(item.later === true ? { later: true } : {}),
    ...(item.movedOn === true ? { movedOn: true } : {}),
    unread: item.unread !== false,
    at: item.at,
  }
}

export async function readStore(
  path: string,
): Promise<{ items: AttentionInboxItem[]; restoresSeen: string[]; statusMark: number; statusMarks: StatusMarks }> {
  const empty = { items: [], restoresSeen: [], statusMark: 0, statusMarks: new Map() }
  try {
    const parsed = JSON.parse(await readFile(path, "utf8")) as Partial<AttentionInboxFile>
    if (!Array.isArray(parsed.items)) return empty
    return {
      items: parsed.items.map(normalizeItem).filter((item): item is AttentionInboxItem => item !== null),
      restoresSeen: Array.isArray(parsed.restoresSeen)
        ? parsed.restoresSeen.filter((g): g is string => typeof g === "string")
        : [],
      statusMark: typeof parsed.statusMark === "number" && Number.isFinite(parsed.statusMark) ? parsed.statusMark : 0,
      statusMarks: new Map(Object.entries(parsed.statusMarks ?? {}).filter(([, at]) => Number.isFinite(at))),
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === "ENOENT" || code === "ENOTDIR") return empty
    if (code !== undefined) throw err
    logDaemonError("attention-inbox-load", err)
    return empty
  }
}

export async function writeStore(
  path: string,
  items: readonly AttentionInboxItem[],
  restoresSeen: ReadonlySet<string>,
  statusMark: number,
  statusMarks: StatusMarks,
): Promise<void> {
  const body: AttentionInboxFile = {
    version: 1,
    items: [...items],
    ...(restoresSeen.size > 0 ? { restoresSeen: [...restoresSeen] } : {}),
    ...(statusMark > 0 ? { statusMark } : {}),
    ...(statusMarks.size > 0 ? { statusMarks: Object.fromEntries(statusMarks) } : {}),
  }
  await writeJsonAtomic(path, body)
}

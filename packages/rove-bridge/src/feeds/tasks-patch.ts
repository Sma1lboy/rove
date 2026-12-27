import type { TaskRow, TasksPayload } from "../transport/protocol.ts"

export interface RowsPatch {
  readonly upsert: readonly TaskRow[]
  readonly remove: readonly string[]
  readonly order?: readonly string[]
}

export interface TasksPatch {
  readonly from: number
  readonly rev: number
  readonly tasks?: RowsPatch
  readonly archived?: RowsPatch
  readonly archivedKey?: string
  readonly attention?: TasksPayload["attention"]
  readonly gates?: TasksPayload["gates"]
  readonly inboxChannels?: TasksPayload["inboxChannels"]
  readonly inboxStamp?: TasksPayload["inboxStamp"]
  readonly farArchives?: TasksPayload["farArchives"]
}

type PatchField = Exclude<keyof TasksPatch, "from" | "rev">

const keyOf = (value: unknown): string => JSON.stringify(value, (k, v) => (k === "forMs" ? undefined : v))

interface Section {
  readonly keys: ReadonlyMap<string, string>
  readonly order: string
}

export interface PayloadIndex {
  readonly tasks: Section
  readonly archived: Section
  readonly attention: string
  readonly gates: string
  readonly inboxChannels: string
  readonly inboxStamp: number
  readonly farArchives: string
}

const rowKey = (row: TaskRow): string =>
  JSON.stringify(row.activity ? { ...row, activity: { ...row.activity, forMs: 0 } } : row)

const section = (rows: readonly TaskRow[]): Section => ({
  keys: new Map(rows.map((row) => [row.id, rowKey(row)])),
  order: rows.map((row) => row.id).join("\n"),
})

export function indexPayload(payload: TasksPayload): PayloadIndex {
  return {
    tasks: section(payload.tasks),
    archived: section(payload.archived ?? []),
    attention: keyOf(payload.attention),
    gates: keyOf(payload.gates ?? []),
    inboxChannels: keyOf(payload.inboxChannels ?? []),
    inboxStamp: payload.inboxStamp ?? 0,
    farArchives: keyOf(payload.farArchives ?? []),
  }
}

export const archivedKeyOf = ({ archived }: PayloadIndex): string =>
  archived.keys.size === 0 ? "" : Bun.hash([...archived.keys.values()].join("\n")).toString(36)

function diffRows(before: Section, after: Section, rows: readonly TaskRow[]): RowsPatch | undefined {
  const upsert = rows.filter((row) => before.keys.get(row.id) !== after.keys.get(row.id))
  const remove = [...before.keys.keys()].filter((id) => !after.keys.has(id))
  const moved = before.order !== after.order
  if (upsert.length === 0 && remove.length === 0 && !moved) return undefined
  return { upsert, remove, ...(moved ? { order: rows.map((row) => row.id) } : {}) }
}

export function diffPayload(
  before: PayloadIndex,
  after: PayloadIndex,
  payload: TasksPayload,
  from: number,
): TasksPatch | null {
  const tasks = diffRows(before.tasks, after.tasks, payload.tasks)
  const archived = diffRows(before.archived, after.archived, payload.archived ?? [])
  const attention = before.attention !== after.attention
  const gates = before.gates !== after.gates
  const inboxChannels = before.inboxChannels !== after.inboxChannels
  const inboxStamp = before.inboxStamp !== after.inboxStamp
  const farArchives = before.farArchives !== after.farArchives
  const fields: { readonly [K in PatchField]-?: TasksPatch[K] | undefined } = {
    tasks,
    archived,
    archivedKey: archived ? archivedKeyOf(after) : undefined,
    attention: attention ? payload.attention : undefined,
    gates: gates ? (payload.gates ?? []) : undefined,
    inboxChannels: inboxChannels ? (payload.inboxChannels ?? []) : undefined,
    inboxStamp: inboxStamp ? (payload.inboxStamp ?? 0) : undefined,
    farArchives: farArchives ? (payload.farArchives ?? []) : undefined,
  }
  const present = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Partial<
    Pick<TasksPatch, PatchField>
  >
  if (Object.keys(present).length === 0) return null
  return { from, rev: from + 1, ...present }
}

function applyRows(rows: readonly TaskRow[], patch: RowsPatch | undefined): readonly TaskRow[] {
  if (!patch) return rows
  const byId = new Map(rows.map((row) => [row.id, row]))
  for (const id of patch.remove) byId.delete(id)
  for (const row of patch.upsert) byId.set(row.id, row)
  if (patch.order) return patch.order.flatMap((id) => byId.get(id) ?? [])
  return rows.map((row) => byId.get(row.id) ?? row)
}

export function applyTasksPatch(base: TasksPayload, patch: TasksPatch): TasksPayload {
  const awaitingArchived = !!base.archivedKey && !base.archived
  const fields: { readonly [K in PatchField]-?: TasksPayload[K] | undefined } = {
    tasks: applyRows(base.tasks, patch.tasks),
    archived: patch.archived && !awaitingArchived ? applyRows(base.archived ?? [], patch.archived) : undefined,
    archivedKey: patch.archivedKey,
    attention: patch.attention,
    gates: patch.gates,
    inboxChannels: patch.inboxChannels,
    inboxStamp: patch.inboxStamp,
    farArchives: patch.farArchives,
  }
  const present = Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  ) as Partial<TasksPayload>
  return { ...base, rev: patch.rev, ...present }
}

export function isTasksPatch(value: unknown): value is TasksPatch {
  return !!value && typeof value === "object" && typeof (value as TasksPatch).from === "number"
}

const STAMP_KEYS: Record<string, true> = { from: true, rev: true, inboxStamp: true }

export const isStampPatch = (patch: TasksPatch): boolean =>
  patch.inboxStamp !== undefined &&
  Object.entries(patch).every(([key, value]) => value === undefined || STAMP_KEYS[key] === true)

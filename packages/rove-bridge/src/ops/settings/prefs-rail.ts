import { BridgeError } from "../../transport/protocol.ts"

export const RAIL_SORTS = ["activity", "recent", "attention", "name", "default"] as const
const WORKSPACE_GROUPS = ["project", "state"] as const
export const MAX_RAIL_VIEWS = 200
export const MAX_PINS = 1000
const MAX_VIEW_KEY = 512
type WorkspaceViewPref = {
  readonly group?: (typeof WORKSPACE_GROUPS)[number]
  readonly sort?: (typeof RAIL_SORTS)[number]
}
export type WorkspaceViewsPref = Readonly<Record<string, WorkspaceViewPref>>

export function normalizeRailViews(raw: unknown): WorkspaceViewsPref {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  const out: Record<string, WorkspaceViewPref> = {}
  for (const [key, entry] of Object.entries(raw)) {
    if (!key || key.length > MAX_VIEW_KEY || !entry || typeof entry !== "object" || Array.isArray(entry)) continue
    const obj = entry as Record<string, unknown>
    const group = WORKSPACE_GROUPS.includes(obj.group as (typeof WORKSPACE_GROUPS)[number])
      ? (obj.group as (typeof WORKSPACE_GROUPS)[number])
      : undefined
    const sort = RAIL_SORTS.includes(obj.sort as (typeof RAIL_SORTS)[number])
      ? (obj.sort as (typeof RAIL_SORTS)[number])
      : undefined
    if (group === undefined && sort === undefined) continue
    out[key] = { ...(group ? { group } : {}), ...(sort ? { sort } : {}) }
    if (Object.keys(out).length >= MAX_RAIL_VIEWS) break
  }
  return out
}

export function checkRailViews(name: string, raw: unknown): WorkspaceViewsPref {
  const bad = (why: string): never => {
    throw new BridgeError("BAD_ARGS", `${name} ${why}`)
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) bad("must be an object")
  const entries = Object.entries(raw as Record<string, unknown>)
  if (entries.length > MAX_RAIL_VIEWS) bad(`must have at most ${MAX_RAIL_VIEWS} entries`)
  const out: Record<string, WorkspaceViewPref> = {}
  for (const [key, entry] of entries) {
    if (!key || key.length > MAX_VIEW_KEY) bad("keys must be non-empty strings")
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) bad("entries must be objects")
    const obj = entry as Record<string, unknown>
    const next: { group?: (typeof WORKSPACE_GROUPS)[number]; sort?: (typeof RAIL_SORTS)[number] } = {}
    if (obj.group !== undefined) {
      if (!WORKSPACE_GROUPS.includes(obj.group as (typeof WORKSPACE_GROUPS)[number]))
        bad(`group must be one of ${WORKSPACE_GROUPS.join("|")}`)
      next.group = obj.group as (typeof WORKSPACE_GROUPS)[number]
    }
    if (obj.sort !== undefined) {
      if (!RAIL_SORTS.includes(obj.sort as (typeof RAIL_SORTS)[number]))
        bad(`sort must be one of ${RAIL_SORTS.join("|")}`)
      next.sort = obj.sort as (typeof RAIL_SORTS)[number]
    }
    if (next.group !== undefined || next.sort !== undefined) out[key] = next
  }
  return out
}

export const pinIds = (raw: unknown): string[] | null =>
  Array.isArray(raw) &&
  raw.length <= MAX_PINS &&
  raw.every((id) => typeof id === "string" && id && id.length <= MAX_VIEW_KEY)
    ? raw
    : null

import { formatChord } from "@sma1lboy/rove-client/keys/chord-glyphs.ts"
import { type RoveBinding, RoveKeymap } from "@sma1lboy/rove-client/keys/keybindings-table.ts"
import { applyMacDesktopKeymap, macDesktopOverride } from "@sma1lboy/rove-client/keys/mac-desktop-keys.ts"
import { useEffect } from "react"
import type { BridgeClient } from "../bridge.ts"
import { MAC_DESKTOP } from "../browser/desktop-browser.ts"
import { createStore, useStore } from "../store.ts"

export interface RowOverride {
  readonly id: string
  readonly keys: readonly string[]
  readonly prefixKeys?: readonly string[]
  readonly hint?: { readonly keys: string }
}

export interface ModChord {
  readonly chord: string
  readonly kind: "pane" | "action"
  readonly target: string
}

export interface UserKeys {
  readonly path: string
  readonly exists: boolean
  readonly rows: readonly RowOverride[]
  readonly prefix: { readonly key: string | null; readonly firstStrokes: readonly string[]; readonly timeoutMs: number }
  readonly mods: readonly ModChord[]
  readonly applied: ReadonlyArray<{ id: string; keys: readonly string[]; defaultKeys: readonly string[] }>
  readonly warnings: readonly string[]
}

export const DEFAULT_USER_KEYS: UserKeys = {
  path: "",
  exists: false,
  rows: [],
  prefix: { key: "ctrl+a", firstStrokes: ["ctrl+a"], timeoutMs: 5000 },
  mods: [],
  applied: [],
  warnings: [],
}

export const userKeys = createStore<UserKeys>(DEFAULT_USER_KEYS)

const snapshot = () =>
  new Map(
    RoveKeymap.map((row) => [
      row.id,
      { keys: [...row.keys], prefixKeys: row.prefixKeys && [...row.prefixKeys], hint: row.hint && { ...row.hint } },
    ]),
  )

const SHARED = snapshot()

if (MAC_DESKTOP) applyMacDesktopKeymap(RoveKeymap)

type MutableRow = { keys: readonly string[]; prefixKeys?: readonly string[]; hint?: RoveBinding["hint"] }

const DEFAULTS = snapshot()

const sameKeys = (a: readonly string[] | undefined, b: readonly string[] | undefined): boolean =>
  (a ?? []).length === (b ?? []).length && (a ?? []).every((key, i) => key === b?.[i])

export function withUserKeysChange(
  now: UserKeys,
  id: string,
  change: { direct?: readonly string[] | "default"; prefix?: readonly string[] | "default" },
): UserKeys {
  if (id === "prefix.key") {
    if (change.direct === undefined) return now
    const keys = change.direct === "default" ? DEFAULT_USER_KEYS.prefix.firstStrokes : change.direct
    return { ...now, prefix: { ...now.prefix, key: keys[0] ?? null, firstStrokes: keys } }
  }
  const def = DEFAULTS.get(id)
  const existing = now.rows.find((row) => row.id === id)
  const keys = change.direct === "default" ? def?.keys : (change.direct ?? existing?.keys ?? def?.keys)
  const prefixKeys =
    change.prefix === "default" ? def?.prefixKeys : (change.prefix ?? existing?.prefixKeys ?? def?.prefixKeys)
  if (!keys) return now
  const unchanged = !!def && sameKeys(keys, def.keys) && sameKeys(prefixKeys, def.prefixKeys)
  const rest = now.rows.filter((row) => row.id !== id)
  const rows = unchanged
    ? rest
    : [
        ...rest,
        {
          id,
          keys: [...keys],
          ...(prefixKeys && prefixKeys.length > 0 ? { prefixKeys: [...prefixKeys] } : {}),
          ...(existing?.hint ? { hint: existing.hint } : {}),
        },
      ]
  return { ...now, rows }
}

export function setUserKeys(next: UserKeys): void {
  for (const row of RoveKeymap) {
    const def = DEFAULTS.get(row.id)
    if (!def) continue
    const mutable = row as MutableRow
    mutable.keys = [...def.keys]
    mutable.prefixKeys = def.prefixKeys && [...def.prefixKeys]
    mutable.hint = def.hint && { ...def.hint }
  }
  const rows = MAC_DESKTOP
    ? next.rows.map((over) => macDesktopOverride(over, SHARED.get(over.id), DEFAULTS.get(over.id)))
    : next.rows
  for (const over of rows) {
    const row = RoveKeymap.find((candidate) => candidate.id === over.id) as MutableRow | undefined
    if (!row) continue
    row.keys = [...over.keys]
    row.prefixKeys = over.prefixKeys && [...over.prefixKeys]
    row.hint = over.hint && { ...over.hint }
  }
  userKeys.set({ ...next, rows })
}

export async function loadUserKeys(client: BridgeClient): Promise<void> {
  try {
    setUserKeys(await client.request<UserKeys>("keybindings.get"))
  } catch {}
}

export function useUserKeys(client: BridgeClient): void {
  const hello = useStore(client.conn).hello
  useEffect(() => {
    if (!hello) return
    const reload = () => void loadUserKeys(client)
    reload()
    window.addEventListener("focus", reload)
    return () => window.removeEventListener("focus", reload)
  }, [hello, client])
}

export const prefixKey = (): string | null => userKeys.get().prefix.key

export const prefixCap = (): string => {
  const key = prefixKey()
  return key === null ? "" : formatChord(key)
}

export const keysOf = (id: string): readonly string[] => RoveKeymap.find((row) => row.id === id)?.keys ?? []

export function prefixHint(id: string): string {
  const key = prefixKey()
  const stroke = RoveKeymap.find((row) => row.id === id)?.prefixKeys?.[0]
  return key && stroke ? `${key} ${stroke}` : ""
}

export const defaultPrefixKeys = (id: string): readonly string[] => DEFAULTS.get(id)?.prefixKeys ?? []

export function userChordsOf(id: string, kind: "direct" | "prefix"): readonly string[] | undefined {
  const row = userKeys.get().rows.find((candidate) => candidate.id === id)
  const def = DEFAULTS.get(id)
  const mine = kind === "prefix" ? row?.prefixKeys : row?.keys
  const theirs = kind === "prefix" ? def?.prefixKeys : def?.keys
  return mine && JSON.stringify(mine) !== JSON.stringify(theirs ?? []) ? mine : undefined
}

export function modHit(mods: readonly ModChord[], candidates: readonly string[]): ModChord | undefined {
  for (const candidate of candidates) {
    const hit = mods.find((binding) => binding.chord === candidate)
    if (hit) return hit
  }
  return undefined
}

export function modChordsLive(open: { dialog: boolean; page: string | null }): boolean {
  return !open.dialog && open.page !== "worktrees" && open.page !== "update"
}

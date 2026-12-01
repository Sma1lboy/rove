import type { RoveBinding, RoveBindingHint } from "./keybindings-table.ts"
import { RoveKeymap } from "./keybindings-table.ts"

export { RoveKeymap } from "./keybindings-table.ts"
export type { RoveBinding, RoveBindingScope } from "./keybindings-table.ts"

const KEYMAP_DEFAULTS: ReadonlyMap<
  string,
  { keys: readonly string[]; prefixKeys?: readonly string[]; hint?: RoveBindingHint }
> = new Map(
  RoveKeymap.map((b) => [
    b.id,
    { keys: [...b.keys], prefixKeys: b.prefixKeys && [...b.prefixKeys], hint: b.hint ? { ...b.hint } : undefined },
  ]),
)

export function defaultKeymapCopy(): Array<
  Pick<RoveBinding, "id" | "scope" | "category"> & {
    keys: readonly string[]
    prefixKeys?: readonly string[]
    hint?: RoveBindingHint
  }
> {
  return RoveKeymap.map((row) => {
    const def = KEYMAP_DEFAULTS.get(row.id)
    return {
      id: row.id,
      scope: row.scope,
      category: row.category,
      ...(row.bareKeys ? { bareKeys: true } : {}),
      keys: [...(def?.keys ?? [])],
      ...(def?.prefixKeys ? { prefixKeys: [...def.prefixKeys] } : {}),
      ...(def?.hint ? { hint: { ...def.hint } } : {}),
    }
  })
}

export function defaultChordsOf(id: string): readonly string[] {
  return KEYMAP_DEFAULTS.get(id)?.keys ?? []
}

export function resetKeymapToDefaults(): void {
  for (const row of RoveKeymap) {
    const def = KEYMAP_DEFAULTS.get(row.id)
    if (!def) continue
    const mutable = row as { keys: readonly string[]; prefixKeys?: readonly string[]; hint?: RoveBindingHint }
    mutable.keys = [...def.keys]
    mutable.prefixKeys = def.prefixKeys && [...def.prefixKeys]
    mutable.hint = def.hint ? { ...def.hint } : undefined
  }
}

let keymapVersionValue = 0
const keymapVersionListeners = new Set<() => void>()

export function keymapVersion(): number {
  return keymapVersionValue
}

export function subscribeKeymapVersion(listener: () => void): () => void {
  keymapVersionListeners.add(listener)
  return () => {
    keymapVersionListeners.delete(listener)
  }
}

export function bumpKeymapVersion(): void {
  keymapVersionValue += 1
  for (const listener of [...keymapVersionListeners]) listener()
}

const KEYMAP_BY_ID: ReadonlyMap<string, RoveBinding> = new Map(RoveKeymap.map((b) => [b.id, b]))

export function findBinding(id: string): RoveBinding | undefined {
  return KEYMAP_BY_ID.get(id)
}

export { bindByIds } from "./keybindings-bindings.ts"

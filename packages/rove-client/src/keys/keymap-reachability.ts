import type { Binding, RegisteredBinding } from "./keymap-dispatch"
import type { PrefixHudOption } from "./prefix-hud"

export type BindingReachability = {
  direct: ReadonlySet<string>
  prefix: ReadonlySet<string>
  inputPassthrough: boolean
}

export interface ReachabilityScan {
  prefixReachable: boolean
  inputPassthrough: boolean
  prefixOptions: PrefixHudOption[]
  directIds: ReadonlySet<string>
  prefixIds: ReadonlySet<string>
}

function hasReachableBinding(
  snapshot: readonly RegisteredBinding[],
  predicate: (binding: Binding) => boolean,
): boolean {
  for (let i = snapshot.length - 1; i >= 0; i--) {
    const cfg = snapshot[i]?.config()
    if (!cfg || cfg.enabled === false) continue
    if (cfg.bindings.some(predicate)) return true
    if (cfg.modal) return false
  }
  return false
}

export const prefixReachable = (snapshot: readonly RegisteredBinding[]): boolean =>
  hasReachableBinding(snapshot, (binding) => binding.prefix === true)

export const inputPassthroughReachable = (snapshot: readonly RegisteredBinding[]): boolean =>
  hasReachableBinding(snapshot, (binding) => binding.passthrough === true)

export function scanReachability(snapshot: readonly RegisteredBinding[]): ReachabilityScan {
  const directIds = new Set<string>()
  const prefixIds = new Set<string>()
  let prefixReachable = false
  let inputPassthrough = false
  const yieldedDirectIds = new Set<string>()
  const prefixOptions: PrefixHudOption[] = []
  const seenPrefixKeys = new Set<string>()
  for (let i = snapshot.length - 1; i >= 0; i--) {
    const cfg = snapshot[i]?.config()
    if (!cfg || cfg.enabled === false) continue
    for (const binding of cfg.bindings) {
      if (binding.passthrough) inputPassthrough = true
      if (binding.prefix === true) {
        prefixReachable = true
        if (binding.id) prefixIds.add(binding.id)
        if (!seenPrefixKeys.has(binding.key)) {
          seenPrefixKeys.add(binding.key)
          prefixOptions.push({ stroke: binding.key, action: binding.id ?? binding.key })
        }
      } else if (binding.id) {
        directIds.add(binding.id)
        if (binding.yieldToPassthrough) yieldedDirectIds.add(binding.id)
      }
    }
    if (cfg.modal) break
  }
  if (inputPassthrough) {
    for (const id of yieldedDirectIds) directIds.delete(id)
  }
  return { prefixReachable, inputPassthrough, prefixOptions, directIds, prefixIds }
}

export function bindingReachability(snapshot: readonly RegisteredBinding[]): BindingReachability {
  const { directIds, prefixIds, inputPassthrough } = scanReachability(snapshot)
  return { direct: directIds, prefix: prefixIds, inputPassthrough }
}

/**
 * The phone's bar slots (`phone.topBar`, `phone.listHeader`, `phone.sessionHeader`, `phone.tabs`): the app works
 * out their one set of data and provides it here, and each place a bar is drawn reads it.
 */

import type { PhoneBarSlotData, SlotShellData } from "@sma1lboy/rove-core/theme/package/index.ts"
import { type ReactNode, createContext, useContext } from "react"
import { ThemeSlot } from "./declarative.tsx"
import { useActiveThemePackage, useThemePackages } from "./runtime.ts"

type PhoneBarSlot = "phone.topBar" | "phone.sessionHeader" | "phone.tabs" | "package.view"

export const PhoneBarData = createContext<PhoneBarSlotData | null>(null)

/** What every page-level slot gets, for `package.view` in the workspace. */
export const ShellData = createContext<SlotShellData | null>(null)

/** `slot` drawn by the active package, else `fallback`. Outside a phone layout it is `fallback`. */
export function PhoneSlot({ slot, fallback }: { readonly slot: PhoneBarSlot; readonly fallback: ReactNode }) {
  const data = useContext(PhoneBarData)
  if (!data) return fallback
  return <ThemeSlot slot={slot} data={data} fallback={fallback} />
}

/** The active package draws `slot` itself: it has a component there that has not crashed. */
export function usePackageDraws(slot: PhoneBarSlot): boolean {
  const pack = useActiveThemePackage()
  const { runtimeErrors } = useThemePackages()
  if (!pack?.manifest.slots?.[slot]?.component) return false
  return !runtimeErrors.some((error) => error.packId === pack.id && error.slot === slot && error.phase === "render")
}

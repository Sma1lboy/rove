import type { PhoneBarSlotData, SlotShellData } from "@sma1lboy/rove-core/theme/package/index.ts"
import { type ReactNode, createContext, useContext } from "react"
import { ThemeSlot } from "./declarative.tsx"
import { useActiveThemePackage, useThemePackages } from "./runtime.ts"

type PhoneBarSlot = "phone.topBar" | "phone.sessionHeader" | "phone.tabs" | "package.view"

export const PhoneBarData = createContext<PhoneBarSlotData | null>(null)

export const ShellData = createContext<SlotShellData | null>(null)

export function PhoneSlot({ slot, fallback }: { readonly slot: PhoneBarSlot; readonly fallback: ReactNode }) {
  const data = useContext(PhoneBarData)
  if (!data) return fallback
  return <ThemeSlot slot={slot} data={data} fallback={fallback} />
}

export function usePackageDraws(slot: PhoneBarSlot): boolean {
  const pack = useActiveThemePackage()
  const { runtimeErrors } = useThemePackages()
  if (!pack?.manifest.slots?.[slot]?.component) return false
  return !runtimeErrors.some((error) => error.packId === pack.id && error.slot === slot && error.phase === "render")
}

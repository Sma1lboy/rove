import { COLORBLIND_KEY, DEFAULT_COLORBLIND, normalizeColorblind } from "@sma1lboy/rove-core/state/prefs/colorblind.ts"
import { useMemo } from "react"
import { type DiffInks, diffInks } from "../../tui/context/theme-core"
import { useOptionalKV } from "./kv"
import { useTheme } from "./theme"

export function useDiffInks(): DiffInks {
  const { theme } = useTheme()
  const kv = useOptionalKV()
  const colorblind = normalizeColorblind(kv?.get(COLORBLIND_KEY, DEFAULT_COLORBLIND)) === "on"
  return useMemo(() => diffInks(theme, colorblind), [theme, colorblind])
}

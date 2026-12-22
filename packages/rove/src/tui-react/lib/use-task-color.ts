import type { RGBA } from "@opentui/core"
import {
  DEFAULT_TASK_COLORS,
  TASK_COLORS_KEY,
  normalizeTaskColors,
} from "@sma1lboy/rove-core/state/prefs/task-colors.ts"
import { taskColor } from "../../tui/lib/task-color"
import { useOptionalKV } from "../context/kv"
import { useTheme } from "../context/theme"

export function useTaskColor(taskId: string | null | undefined): RGBA | undefined {
  const { theme } = useTheme()
  const kv = useOptionalKV()
  if (!taskId || normalizeTaskColors(kv?.get(TASK_COLORS_KEY, DEFAULT_TASK_COLORS)) === "off") return undefined
  return taskColor(taskId, theme)
}

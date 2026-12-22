export const TASK_COLORS_KEY = "appearance.taskColors"

export const TASK_COLORS = ["on", "off"] as const
export type TaskColors = (typeof TASK_COLORS)[number]

export const DEFAULT_TASK_COLORS: TaskColors = "on"

export function normalizeTaskColors(raw: unknown): TaskColors {
  return TASK_COLORS.includes(raw as TaskColors) ? (raw as TaskColors) : DEFAULT_TASK_COLORS
}

export const WORKING_BORDER_KEY = "appearance.workingBorder"

export const WORKING_BORDERS = ["flow", "still"] as const
export type WorkingBorder = (typeof WORKING_BORDERS)[number]

export const DEFAULT_WORKING_BORDER: WorkingBorder = "flow"

export function normalizeWorkingBorder(raw: unknown): WorkingBorder {
  return WORKING_BORDERS.includes(raw as WorkingBorder) ? (raw as WorkingBorder) : DEFAULT_WORKING_BORDER
}

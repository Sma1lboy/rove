export const STATUS_MARK_KEY = "appearance.statusMark"

export const STATUS_MARKS = ["both", "engine", "dots"] as const
export type StatusMarkStyle = (typeof STATUS_MARKS)[number]

export const DEFAULT_STATUS_MARK: StatusMarkStyle = "both"

export function normalizeStatusMark(raw: unknown): StatusMarkStyle {
  return STATUS_MARKS.includes(raw as StatusMarkStyle) ? (raw as StatusMarkStyle) : DEFAULT_STATUS_MARK
}

export const STATUS_MARK_NOTICE_KEY = "hints.statusMark.seen"

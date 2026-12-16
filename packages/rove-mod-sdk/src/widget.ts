/**
 * An iPhone widget a mod declares under `[[widgets]]`: typed fields its command prints, and one layout per size
 * built from these pieces. Plain JSON with no expressions, scripts, links or markup. A layout or an output that
 * breaks a rule is refused whole with the reason; only long text is cut, because it is the person's own.
 */

export const WIDGET_FIELD_TYPES = ["number", "text", "list", "date"] as const
export type WidgetFieldType = (typeof WIDGET_FIELD_TYPES)[number]

/**
 * Where a field may be drawn. `lock`: Home Screen, and the Lock Screen once the person turns that on.
 * `home`: Home Screen. `ask`: Home Screen, only after the person allows this field by name.
 */
export const WIDGET_VISIBILITIES = ["lock", "home", "ask"] as const
export type WidgetVisibility = (typeof WIDGET_VISIBILITIES)[number]

export interface WidgetField {
  readonly name: string
  readonly type: WidgetFieldType
  readonly visibility: WidgetVisibility
  /** What the permission switch calls it; the name when absent. */
  readonly label?: string
}

/** Semantic colour; the phone picks the shade for light, dark and tinted screens. */
export const WIDGET_TONES = ["accent", "muted", "success", "warning", "error"] as const
export type WidgetTone = (typeof WIDGET_TONES)[number]

export const WIDGET_TEXT_SIZES = ["small", "body", "title", "large"] as const
export type WidgetTextSize = (typeof WIDGET_TEXT_SIZES)[number]

export const WIDGET_SYMBOLS = [
  "check",
  "star",
  "heart",
  "bell",
  "calendar",
  "clock",
  "drop",
  "leaf",
  "flame",
  "run",
  "book",
  "cart",
  "gift",
  "mail",
  "chat",
  "pin",
  "trophy",
] as const
export type WidgetSymbolName = (typeof WIDGET_SYMBOLS)[number]

interface WidgetStyled {
  readonly size?: WidgetTextSize
  readonly tone?: WidgetTone
}

export interface WidgetStack {
  readonly type: "stack"
  /** Default `column`. */
  readonly direction?: "row" | "column"
  readonly gap?: 0 | 1 | 2 | 3
  /** Across the direction; default `start` in a column, `center` in a row. */
  readonly align?: "start" | "center" | "end"
  /** A panel behind the stack. `soft` tints it with the text colour; `solid` swaps text and background, and needs `colors`. */
  readonly fill?: "soft" | "solid"
  readonly children: readonly WidgetNode[]
}

export interface WidgetText extends WidgetStyled {
  readonly type: "text"
  /** Fixed words. A text has either this or `value`. */
  readonly text?: string
  /** A `text` field. */
  readonly value?: string
  readonly bold?: boolean
  /** Default 1; the rest is cut. */
  readonly lines?: 1 | 2
}

export interface WidgetMetric extends WidgetStyled {
  readonly type: "metric"
  /** A `number` field. */
  readonly value: string
  readonly unit?: string
}

export interface WidgetSymbol extends WidgetStyled {
  readonly type: "symbol"
  readonly name: WidgetSymbolName
}

export interface WidgetDate extends WidgetStyled {
  readonly type: "date"
  /** A `date` field. */
  readonly value: string
  /** `days` is the number of calendar days left, counted by the phone, so it moves at midnight without a sync. */
  readonly style?: "relative" | "date" | "time" | "days"
  /** Words after the number; `days` only. */
  readonly unit?: string
}

export interface WidgetList {
  readonly type: "list"
  /** A `list` field. */
  readonly value: string
  /** Default 3; more than 3 only in `large`. */
  readonly max?: number
  /** Default `dot`. */
  readonly marker?: "dot" | "circle" | "none"
  /** Where a row's note goes: under its text (the default) or at the end of the line. */
  readonly note?: "below" | "end"
  /** Lines a row's text may take; default 1. */
  readonly lines?: 1 | 2
}

export interface WidgetProgress {
  readonly type: "progress"
  /** A `number` field. */
  readonly value: string
  /** A `number` field, or a fixed number. Zero draws an empty track. */
  readonly max: string | number
  /** `dots` draws one dot per unit of `max`, seven to a line, at most 42. */
  readonly shape?: "bar" | "ring" | "dots"
  readonly tone?: WidgetTone
  /** A `number` field drawn inside the ring; `ring` only. */
  readonly label?: string
  readonly unit?: string
}

export type WidgetNode =
  | WidgetStack
  | { readonly type: "spacer" }
  | { readonly type: "divider" }
  | WidgetText
  | WidgetMetric
  | WidgetSymbol
  | WidgetDate
  | WidgetList
  | WidgetProgress

/** Home Screen small, medium and large, Lock Screen rectangle. */
export const WIDGET_HOME_SIZES = ["small", "medium", "large"] as const
export const WIDGET_SIZES = [...WIDGET_HOME_SIZES, "lock"] as const
export type WidgetSize = (typeof WIDGET_SIZES)[number]

export type WidgetLayouts = { readonly [S in WidgetSize]?: WidgetNode }

/**
 * A widget's own colours, `#rrggbb`, the same in light and dark; without them it follows the phone's theme. The Lock
 * Screen and tinted Home Screens have one colour of their own and ignore these.
 */
export interface WidgetColors {
  readonly background: string
  readonly text: string
  readonly accent: string
}

export interface WidgetLayoutFile extends WidgetLayouts {
  readonly colors?: WidgetColors
  /** Layouts used instead while the `when` field is 0, "" or an empty list. */
  readonly empty?: WidgetLayouts & { readonly when: string }
}

export interface WidgetRowItem {
  readonly text: string
  readonly note: string
}
/** One row of a list, with or without a note beside it. */
export type WidgetItem = string | WidgetRowItem

/** A date is epoch milliseconds. */
export type WidgetValue = number | string | readonly WidgetItem[]
export type WidgetValues = Readonly<Record<string, WidgetValue>>

export const WIDGET_SCHEMA = 1
export const WIDGET_MAX_FIELDS = 12
export const WIDGET_MAX_NODES = 24
export const WIDGET_MAX_DEPTH = 4
/** Rows a list keeps; only `large` has room for more than `WIDGET_MAX_ROWS`. */
export const WIDGET_MAX_LIST = 8
export const WIDGET_MAX_ROWS = 3
export const WIDGET_MAX_TEXT = 48
/** The Lock Screen rectangle fits three lines, and Rove keeps the last one for the sync time. */
export const WIDGET_MAX_LOCK_LINES = 2
export const WIDGET_MAX_OUTPUT_BYTES = 4096
export const WIDGET_FIELD_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,31}$/

export type WidgetResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string }

export interface WidgetFace {
  readonly layouts: WidgetLayouts
  readonly values: WidgetValues
  readonly colors?: WidgetColors
}

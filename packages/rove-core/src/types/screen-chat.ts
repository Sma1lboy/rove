/**
 * A live conversation read off an engine's own screen: what the engine is drawing right now, as blocks a
 * client can draw again in its own style. Vendor-neutral; the engine adapter that knows the screen's
 * layout produces it (`engine/screen-chat.ts`).
 */

/** Cells of one screen row that share a style. Colours are `#rrggbb`, or `pN` for palette entry N. */
export interface ScreenRun {
  readonly text: string
  readonly bold?: true
  readonly dim?: true
  readonly fg?: string
  readonly bg?: string
}

export type ScreenRow = readonly ScreenRun[]

export interface ScreenInline {
  readonly text: string
  readonly bold?: true
  readonly code?: true
}

export type ScreenPart =
  | { readonly kind: "para"; readonly inline: readonly ScreenInline[] }
  | { readonly kind: "quote"; readonly inline: readonly ScreenInline[] }
  | { readonly kind: "item"; readonly marker: string; readonly depth: number; readonly inline: readonly ScreenInline[] }
  | { readonly kind: "code"; readonly lines: readonly string[] }
  /** Rows of cells; the first row is the head. */
  | { readonly kind: "table"; readonly rows: readonly (readonly (readonly ScreenInline[])[])[] }

export interface ScreenDiffLine {
  readonly kind: "add" | "del" | "ctx"
  readonly no: string
  readonly text: string
}

export type ScreenBlock =
  | { readonly kind: "user"; readonly parts: readonly ScreenPart[] }
  /** `partial`: its start has scrolled off the screen. */
  | { readonly kind: "text"; readonly parts: readonly ScreenPart[]; readonly partial?: true }
  /** A tool call. `name` is empty when the engine shows only what it is doing ("Reading notes.md"). */
  | {
      readonly kind: "tool"
      readonly name: string
      readonly arg: string
      readonly state: "running" | "ok" | "failed"
      readonly result: readonly string[]
      readonly diff: readonly ScreenDiffLine[]
    }
  /** A quiet one-line summary the engine wrote between blocks ("Read 2 files"). */
  | { readonly kind: "note"; readonly text: string }

export interface ScreenChat {
  readonly blocks: readonly ScreenBlock[]
  /** The engine's status line above its prompt; `working` while a turn runs. */
  readonly status: { readonly text: string; readonly working: boolean } | null
}

export type ScreenChatParser = (rows: readonly ScreenRow[]) => ScreenChat

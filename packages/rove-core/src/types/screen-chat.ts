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
  | { readonly kind: "table"; readonly rows: readonly (readonly (readonly ScreenInline[])[])[] }

export interface ScreenDiffLine {
  readonly kind: "add" | "del" | "ctx"
  readonly no: string
  readonly text: string
}

export type ScreenBlock =
  | { readonly kind: "user"; readonly parts: readonly ScreenPart[]; readonly queued?: true }
  | { readonly kind: "text"; readonly parts: readonly ScreenPart[]; readonly partial?: true }
  | {
      readonly kind: "tool"
      readonly name: string
      readonly arg: string
      readonly state: "running" | "ok" | "failed"
      readonly result: readonly string[]
      readonly diff: readonly ScreenDiffLine[]
      readonly answers?: readonly string[]
    }
  | { readonly kind: "note"; readonly text: string }

export interface ScreenMenuOption {
  readonly label: string
  readonly detail?: string
  readonly current?: true
  readonly checked?: boolean
  readonly keys: string
}

export interface ScreenMenuTab {
  readonly label: string
  readonly current?: true
  readonly done?: true
  readonly keys: string
}

export interface ScreenMenu {
  readonly id?: string
  readonly title: string
  readonly question?: boolean
  readonly tabs?: readonly ScreenMenuTab[]
  readonly body: readonly string[]
  readonly options: readonly ScreenMenuOption[]
}

export type ScreenMode = "ask" | "acceptEdits" | "plan" | "auto" | "bypass"

export interface ScreenChat {
  readonly error?: string
  readonly mode?: ScreenMode
  readonly draft?: string
  readonly blocks: readonly ScreenBlock[]
  readonly menu: ScreenMenu | null
  readonly working: boolean
  readonly status: { readonly text: string; readonly working: boolean } | null
}

export type ScreenChatParser = (rows: readonly ScreenRow[]) => ScreenChat

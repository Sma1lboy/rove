export interface PanelShowPayload {
  readonly taskId: string
  readonly view: "browser" | "files" | "diff"
  readonly url?: string
  readonly path?: string
  readonly reload?: true
  readonly at: number
}

export interface NoticeEventPayload {
  readonly title: string
  readonly body?: string
  readonly kind: string
  readonly taskId?: string
  readonly at: number
  readonly source?: string
  readonly push?: true
}

export interface SessionDeliverPayload {
  readonly taskId: string
  readonly text: string
  readonly tabId?: string
  readonly at: number
  readonly source: "note" | "dispatcher"
}

export interface EngineLifecyclePayload {
  readonly taskId: string
  readonly kind: "pre-compact" | "post-compact" | "subagent-start" | "subagent-stop"
  readonly tabId?: string
  readonly at: number
}

export interface EngineEventPayload {
  readonly taskId: string
  readonly kind: string
  readonly at: number
  readonly tabId?: string
  readonly detail?: string
}

export interface TabOpenPayload {
  readonly taskId: string
  readonly argv: readonly string[]
  readonly title: string
  readonly tabId?: string
  readonly placement?: "split" | "tab"
  readonly direction?: "right" | "down"
  readonly at: number
}

export interface PaneClosePayload {
  readonly taskId: string
  readonly title: string
  readonly tabId?: string
  readonly at: number
}

export interface TerminalTabClosePayload {
  readonly kind: "terminal-tab"
  readonly taskId: string
  readonly tabId: string
  readonly requestId: string
  readonly at: number
}

export type TabClosePayload = PaneClosePayload | TerminalTabClosePayload

export interface TabRenamePayload {
  readonly taskId: string
  readonly tabId: string
  readonly title: string
  readonly at: number
}

export interface TabAddPayload {
  readonly taskId: string
  readonly tab: Readonly<Record<string, unknown>>
  readonly at: number
}

export interface UiPromptPayload {
  readonly promptId: string
  readonly title: string
  readonly placeholder?: string
  readonly initial?: string
  readonly at: number
  readonly timeoutMs?: number
}

export interface CellPixelSize {
  readonly width: number
  readonly height: number
}

export interface GraphicsWritePayload {
  readonly taskId: string
  readonly tabId: string
  readonly imageId: number
  readonly data: string
  readonly at: number
}

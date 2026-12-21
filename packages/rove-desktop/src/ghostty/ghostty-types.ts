export interface NativeTerminalAppearance {
  readonly dark: boolean
  readonly foreground: string
  readonly background: string
  readonly fontFamily?: string
  readonly fontSize: number
  readonly scrollback: number
  readonly palette?: readonly string[]
  readonly cursor?: string
  readonly selection?: string
  readonly cursorStyle?: "block" | "bar" | "underline"
  readonly cursorBlink?: boolean
}

export interface NativeTerminalCreateOpts {
  readonly id: string
  readonly taskId: string
  readonly tabId: string
  readonly leafId?: string
  readonly width: number
  readonly height: number
  readonly scale: number
  readonly appearance: NativeTerminalAppearance
  readonly focus?: boolean
}

export interface NativeTerminalKeyEvent {
  readonly action: 0 | 1 | 2
  readonly keycode: number
  readonly mods: number
  readonly consumedMods: number
  readonly text?: string
  readonly unshiftedCodepoint: number
  readonly composing: boolean
}

export interface NativeTerminalEvent {
  readonly id: string
  readonly action:
    | "size"
    | "scrollbar"
    | "selection"
    | "cursor"
    | "title"
    | "bell"
    | "notice"
    | "exit"
    | "clipboardWrite"
  readonly cols?: number
  readonly rows?: number
  readonly total?: number
  readonly offset?: number
  readonly len?: number
  readonly selected?: boolean
  readonly cursor?: string
  readonly title?: string
  readonly text?: string
  readonly code?: number | null
  readonly notice?:
    | { readonly kind: "none" }
    | { readonly kind: "notLive" }
    | { readonly kind: "restored" }
    | { readonly kind: "exited"; readonly code: number | null }
    | { readonly kind: "failed"; readonly message: string }
}

export interface GhosttyAddon {
  load(dylibPath: string): boolean
  setEventCallback(cb: ((json: string) => void) | null): void
  setFrameCallback(cb: ((id: string, ioSurface: Buffer, width: number, height: number) => void) | null): void
  releaseIOSurface(ioSurface: Buffer): void
  create(
    id: string,
    width: number,
    height: number,
    scale: number,
    dark: boolean,
    fg: string,
    bg: string,
    fontFamily: string,
    fontSize: number,
    scrollback: number,
    paletteJson: string,
  ): boolean
  resize(id: string, width: number, height: number, scale: number): void
  setAppearance(
    id: string,
    dark: boolean,
    fg: string,
    bg: string,
    fontFamily: string,
    fontSize: number,
    scrollback: number,
    paletteJson: string,
  ): void
  setFocus(id: string, focused: boolean): void
  setVisible(id: string, visible: boolean): void
  feed(id: string, data: Buffer, isReplay: boolean): void
  sendKey(
    id: string,
    action: number,
    keycode: number,
    mods: number,
    consumedMods: number,
    text: string | null,
    unshiftedCodepoint: number,
    composing: boolean,
  ): boolean
  sendText(id: string, text: string): void
  sendPreedit(id: string, text: string | null): void
  sendPaste(id: string, text: string): void
  mousePos(id: string, x: number, y: number, mods: number): void
  mouseButton(id: string, pressed: boolean, button: number, mods: number): boolean
  mouseScroll(id: string, dx: number, dy: number, precision: boolean, momentum: number): void
  action(id: string, name: string): boolean
  hasSelection(id: string): boolean
  getSelection(id: string): string
  getImePoint(id: string): string
  readViewport(id: string): string
  destroy(id: string): void
}

export function streamKeyOf(taskId: string, tabId: string, leafId?: string): string {
  return leafId && leafId !== "leaf-1" ? `${taskId}::${tabId}::${leafId}` : `${taskId}::${tabId}`
}

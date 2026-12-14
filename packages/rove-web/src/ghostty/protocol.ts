import type {
  ClipboardWriteRequest,
  CursorStyle,
  InputSource,
  KeyInput,
  PointerInput,
  TerminalBufferRange,
  TerminalBufferSnapshot,
  TerminalBufferState,
  TerminalTheme,
  ViewportSnapshot,
} from "@gespenst/core/headless"
import type { ImageEvent } from "./images.ts"

export type RendererBackend = "webgpu" | "webgl2" | "canvas2d"

export interface GhosttyTerminalOptions {
  readonly container: HTMLElement
  readonly wasm: WebAssembly.Module
  readonly callbacksWasm: WebAssembly.Module
  readonly fontFamily?: string
  readonly fontSizePx?: number
  readonly lineHeight?: number
  readonly fontWeight?: string | number
  readonly fontWeightBold?: string | number
  readonly letterSpacingPx?: number
  readonly ligatures?: boolean
  readonly scrollbackLines?: number
  readonly defaultCursorStyle?: CursorStyle
  readonly defaultCursorBlink?: boolean
  readonly theme?: TerminalTheme
  readonly cols?: number
  readonly rows?: number
}

export interface GhosttyFontUpdate {
  readonly family?: string
  readonly sizePx?: number
  readonly lineHeight?: number
  readonly weight?: string | number
  readonly boldWeight?: string | number
  readonly letterSpacingPx?: number
}

export interface GhosttyGeometry {
  readonly cols: number
  readonly rows: number
  readonly cellWidthPx: number
  readonly cellHeightPx: number
  readonly widthPx: number
  readonly heightPx: number
}

export interface GhosttyEventMap {
  input: { readonly data: Uint8Array; readonly source: InputSource }
  resize: GhosttyGeometry
  viewportChange: { readonly revision: number; readonly state: TerminalBufferState }
  selectionChange: undefined
  clipboardWrite: ClipboardWriteRequest
  image: ImageEvent
  error: Error
}

export function sameGeometry(a: GhosttyGeometry, b: GhosttyGeometry): boolean {
  return (
    a.cols === b.cols &&
    a.rows === b.rows &&
    a.cellWidthPx === b.cellWidthPx &&
    a.cellHeightPx === b.cellHeightPx &&
    a.widthPx === b.widthPx &&
    a.heightPx === b.heightPx
  )
}

export interface RenderMetrics {
  readonly width: number
  readonly height: number
  readonly cellWidth: number
  readonly cellHeight: number
  readonly charWidth: number
  readonly charHeight: number
  readonly fontSize: number
  readonly fontFamily: string
  readonly fontWeight: string | number
  readonly fontWeightBold: string | number
  readonly letterSpacing: number
  readonly devicePixelRatio: number
}

export interface FontFacePayload {
  readonly family: string
  readonly source: string | ArrayBuffer
  readonly descriptors?: FontFaceDescriptors
}

export interface WorkerInitOptions {
  readonly backgroundCanvases: readonly OffscreenCanvas[]
  readonly textCanvas: OffscreenCanvas
  readonly metrics: RenderMetrics
  readonly cols: number
  readonly rows: number
  readonly scrollbackLines: number
  readonly theme: TerminalTheme
  readonly defaultCursorStyle: CursorStyle
  readonly defaultCursorBlink: boolean
  readonly ligatures: boolean
  readonly wasm: WebAssembly.Module
  readonly callbacksWasm: WebAssembly.Module
}

export type MainToWorker =
  | { readonly type: "init"; readonly options: WorkerInitOptions }
  | { readonly type: "write"; readonly data: ArrayBuffer; readonly requestId?: number }
  | { readonly type: "resize"; readonly cols: number; readonly rows: number; readonly metrics: RenderMetrics }
  | { readonly type: "key"; readonly input: KeyInput }
  | { readonly type: "pointer"; readonly input: PointerInput }
  | { readonly type: "wheel"; readonly input: PointerInput; readonly lines: number }
  | { readonly type: "text"; readonly data: string }
  | { readonly type: "paste"; readonly data: string }
  | { readonly type: "focus"; readonly focused: boolean }
  | { readonly type: "scroll"; readonly delta: number | "top" | "bottom" }
  | { readonly type: "scrollSmooth"; readonly delta: number }
  | { readonly type: "scrollGlide"; readonly delta: number }
  | { readonly type: "scrollSettle" }
  | { readonly type: "scrollReset" }
  | { readonly type: "clearSelection" }
  | { readonly type: "selectAll" }
  | { readonly type: "parsed"; readonly requestId: number }
  | { readonly type: "getSelection"; readonly requestId: number }
  | { readonly type: "viewport"; readonly requestId: number }
  | { readonly type: "buffer"; readonly range?: TerminalBufferRange; readonly requestId: number }
  | { readonly type: "loadFont"; readonly face: FontFacePayload; readonly requestId: number }
  | { readonly type: "theme"; readonly theme: TerminalTheme; readonly requestId: number }
  | { readonly type: "scrollback"; readonly lines: number }
  | { readonly type: "defaultCursor"; readonly style: CursorStyle; readonly blink: boolean }
  | { readonly type: "repaint" }
  | { readonly type: "ligatures"; readonly on: boolean }
  | { readonly type: "dispose" }

export type WorkerToMain =
  | { readonly type: "ready"; readonly backend: RendererBackend; readonly surfaceIndex: number }
  | { readonly type: "written"; readonly requestId: number }
  | { readonly type: "rendered"; readonly state: import("@gespenst/core/headless").TerminalBufferState }
  | { readonly type: "input"; readonly data: ArrayBuffer; readonly source: InputSource }
  | { readonly type: "clipboardWrite"; readonly request: ClipboardWriteRequest }
  | { readonly type: "selection"; readonly requestId: number; readonly value: string }
  | { readonly type: "viewport"; readonly requestId: number; readonly value: ViewportSnapshot }
  | { readonly type: "buffer"; readonly requestId: number; readonly value: TerminalBufferSnapshot }
  | { readonly type: "fontLoaded"; readonly requestId: number }
  | { readonly type: "themed"; readonly requestId: number }
  | { readonly type: "surfaceChange"; readonly surfaceIndex: number }
  | { readonly type: "image"; readonly event: ImageEvent }
  | { readonly type: "error"; readonly requestId?: number; readonly message: string }

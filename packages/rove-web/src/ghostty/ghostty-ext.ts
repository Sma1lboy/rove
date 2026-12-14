import type { CoreRuntime, CoreTerminal } from "@gespenst/core/headless"

// Reaches into @gespenst/core 0.2.0 (pinned exactly) for libghostty options it does not wrap.
interface Bindings {
  readonly exports: {
    readonly memory: WebAssembly.Memory
    readonly __indirect_function_table: WebAssembly.Table
    ghostty_terminal_set(handle: number, option: number, value: number): number
    ghostty_terminal_get(handle: number, data: number, out: number): number
  }
  readonly abi: {
    value(type: string, name: string): number
    field(type: string, name: string): { readonly offset: number }
  }
  alloc(length: number): { readonly pointer: number; readonly view: DataView; free(): void }
  check(result: number, operation: string): void
}

export interface CellGeometry {
  readonly cols: number
  readonly rows: number
  readonly cellWidth: number
  readonly cellHeight: number
}

const GRAPHEME_CLUSTER = 2027
const REPORT_COLOR_SCHEME = 2031

export interface GhosttyExt {
  /** The DSR 997 a program asked for with mode 2031, or null when it did not ask. */
  readonly colorSchemeReport: (light: boolean) => string | null
  readonly resize: (cols: number, rows: number, cellWidth: number, cellHeight: number) => void
}

const NOTHING = new Uint8Array(0)

export async function extendGhostty(
  runtime: CoreRuntime,
  terminal: CoreTerminal,
  callbacksWasm: WebAssembly.Module,
  geometry: () => CellGeometry,
): Promise<GhosttyExt> {
  const b = (runtime as unknown as { bindings: Bindings }).bindings
  const handle = (terminal as unknown as { handle: number }).handle
  const option = (name: string) => b.abi.value("GhosttyTerminalOption", name)
  const modeCfg = b.alloc(4)
  const modeAt = b.abi.field("GhosttyTerminalModeConfig", "mode").offset
  const valueAt = b.abi.field("GhosttyTerminalModeConfig", "value").offset
  const setMode = (target: "MODE" | "MODE_DEFAULT", mode: number, on: boolean) => {
    modeCfg.view.setUint16(modeAt, mode & 0x7fff, true)
    modeCfg.view.setUint8(valueAt, on ? 1 : 0)
    b.check(b.exports.ghostty_terminal_set(handle, option(target), modeCfg.pointer), `set mode ${mode}`)
  }
  // Grapheme clustering is what native Ghostty turns on at the app layer; as the reset default it survives RIS.
  setMode("MODE_DEFAULT", GRAPHEME_CLUSTER, true)

  // The callback bridge's color_scheme trampoline has the size callback's wasm signature (i32 i32 i32 -> i32),
  // so a second bridge instance routes CSI 14/16/18/19 t and mode 2048 reports here.
  const rows = b.abi.field("GhosttySizeReportSize", "rows").offset
  const columns = b.abi.field("GhosttySizeReportSize", "columns").offset
  const cellWidth = b.abi.field("GhosttySizeReportSize", "cell_width").offset
  const cellHeight = b.abi.field("GhosttySizeReportSize", "cell_height").offset
  const host: Record<string, () => number> = {}
  for (const imp of WebAssembly.Module.imports(callbacksWasm)) host[imp.name] = () => 0
  host.color_scheme = ((_term: number, _user: number, out: number) => {
    if (!out) return 0
    const g = geometry()
    const view = new DataView(b.exports.memory.buffer)
    view.setUint16(out + rows, g.rows, true)
    view.setUint16(out + columns, g.cols, true)
    view.setUint32(out + cellWidth, g.cellWidth, true)
    view.setUint32(out + cellHeight, g.cellHeight, true)
    return 1
  }) as () => number
  const bridge = await WebAssembly.instantiate(callbacksWasm, { host })
  const table = b.exports.__indirect_function_table
  const index = table.grow(1)
  table.set(index, bridge.exports.color_scheme as never)
  b.check(b.exports.ghostty_terminal_set(handle, option("SIZE"), index), "set size callback")

  return {
    resize(cols, rows, cellWidth, cellHeight) {
      terminal.resize(cols, rows, cellWidth, cellHeight)
      // gespenst flushes callbacks only after a write; this sends the mode 2048 report now.
      terminal.write(NOTHING)
    },
    colorSchemeReport(light) {
      modeCfg.view.setUint16(modeAt, REPORT_COLOR_SCHEME, true)
      modeCfg.view.setUint8(valueAt, 0)
      b.check(
        b.exports.ghostty_terminal_get(handle, b.abi.value("GhosttyTerminalData", "MODE"), modeCfg.pointer),
        "get mode",
      )
      return modeCfg.view.getUint8(valueAt) !== 0 ? `\x1b[?997;${light ? 2 : 1}n` : null
    },
  }
}

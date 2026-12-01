import type { TerminalRow } from "../../src/tui/panes/terminal/pty-types"
import { SNAPSHOT_COALESCE_MS, XtermTaskPty } from "../../src/tui/panes/terminal/pty-xterm-base"

const TIMER_DISPATCH_HEADROOM_MS = 100

export const REFRESH_WINDOW_MS = SNAPSHOT_COALESCE_MS + TIMER_DISPATCH_HEADROOM_MS

export class FakeTransportPty extends XtermTaskPty {
  protected transportWrite(_data: string): void {}
  protected transportResize(_cols: number, _rows: number): void {}
  protected transportKill(): void {}

  async pump(data: string): Promise<void> {
    this.feed(data)
    await new Promise<void>((resolve) => this.term.write("", () => resolve()))
  }
}

export function settleRefresh(ms = REFRESH_WINDOW_MS): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function rowsText(rows: readonly TerminalRow[]): string {
  return rows.map((row) => row.map((chunk) => chunk.text).join("")).join("\n")
}

import type { CursorPos, DataListener, TerminalRow, TerminalSnapshotWindow } from "./pty-types"
import type { RowWrapFlags } from "./terminal-wrap"

type TitleListener = (title: string) => void
type ExitListener = () => void
type ClipboardListener = (text: string) => void

export class PtyListeners {
  private readonly data = new Set<DataListener>()
  private readonly exits = new Set<ExitListener>()
  private readonly titles = new Set<TitleListener>()
  private readonly clipboards = new Set<ClipboardListener>()

  get dataCount(): number {
    return this.data.size
  }

  addData(listener: DataListener): () => void {
    this.data.add(listener)
    return () => this.data.delete(listener)
  }

  addExit(listener: ExitListener): () => void {
    this.exits.add(listener)
    return () => this.exits.delete(listener)
  }

  addTitle(listener: TitleListener): () => void {
    this.titles.add(listener)
    return () => this.titles.delete(listener)
  }

  addClipboard(listener: ClipboardListener): () => void {
    this.clipboards.add(listener)
    return () => this.clipboards.delete(listener)
  }

  publishClipboard(text: string): void {
    for (const listener of this.clipboards) {
      try {
        listener(text)
      } catch {}
    }
  }

  publishData(
    snapshot: readonly TerminalRow[],
    cursor: CursorPos | null,
    window: TerminalSnapshotWindow | null,
    wrapped?: RowWrapFlags,
  ): void {
    for (const listener of this.data) {
      try {
        listener(snapshot, cursor, window, wrapped)
      } catch {}
    }
  }

  publishTitle(title: string): void {
    for (const listener of this.titles) {
      try {
        listener(title)
      } catch {}
    }
  }

  drainExits(): ExitListener[] {
    const listeners = [...this.exits]
    this.exits.clear()
    return listeners
  }

  clearData(): void {
    this.data.clear()
  }

  clearAll(): void {
    this.data.clear()
    this.exits.clear()
    this.titles.clear()
    this.clipboards.clear()
  }
}

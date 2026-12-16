import { registerCommands } from "../shell/commands.ts"
import { createStore } from "../store.ts"

export interface TermControl {
  readonly stream: string
  focus(): void
  input(data: string): void
  paste(text: string): void
  scrollPages(direction: 1 | -1): void
  hasSelection(): boolean
  copySelection(): boolean
  reset(): void
  reattach(): Promise<void>
  size(): { cols: number; rows: number }
}

const registry = new Map<string, TermControl>()
export const focusedTerm = createStore<TermControl | null>(null)

export function registerTerm(control: TermControl): () => void {
  registry.set(control.stream, control)
  return () => {
    if (registry.get(control.stream) === control) registry.delete(control.stream)
    if (focusedTerm.get() === control) focusedTerm.set(null)
  }
}

export function termFor(stream: string): TermControl | undefined {
  return registry.get(stream)
}

registerCommands(() => [
  {
    id: "terminal.scroll-up",
    chords: ["ctrl+pageup"],
    prefix: false,
    surface: "terminal",
    run: () => focusedTerm.get()?.scrollPages(-1),
  },
  {
    id: "terminal.scroll-down",
    chords: ["ctrl+pagedown"],
    prefix: false,
    surface: "terminal",
    run: () => focusedTerm.get()?.scrollPages(1),
  },
  {
    id: "terminal.reset",
    chords: ["f5"],
    prefix: false,
    surface: "terminal",
    run: () => focusedTerm.get()?.reset(),
  },
])

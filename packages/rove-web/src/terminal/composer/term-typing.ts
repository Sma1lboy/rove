import type { Terminal } from "@xterm/xterm"

export function createTyping(term: Terminal) {
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of listeners) listener()
  }
  const keyed = term.onKey(notify)
  return {
    onKey(listener: () => void) {
      listeners.add(listener)
      return { dispose: () => void listeners.delete(listener) }
    },
    input(data: string) {
      notify()
      term.input(data, true)
    },
    dispose() {
      keyed.dispose()
      listeners.clear()
    },
  }
}

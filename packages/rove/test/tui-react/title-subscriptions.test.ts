import { describe, expect, it } from "vitest"
import { createTitleSubscriptions } from "../../src/tui-react/workspace/tabs/title-subscriptions"
import type { TaskPtyLike } from "../../src/tui/panes/terminal/pty-types"

function fakePty(initial?: string): TaskPtyLike & { emit(title: string): void } {
  const listeners = new Set<(t: string) => void>()
  let current = initial ?? ""
  return {
    emit(title: string) {
      current = title
      for (const l of listeners) l(title)
    },
    onTitleChange(cb: (t: string) => void) {
      listeners.add(cb)
      if (current) cb(current)
      return () => listeners.delete(cb)
    },
  } as unknown as TaskPtyLike & { emit(title: string): void }
}

describe("createTitleSubscriptions", () => {
  it("seeds the current title on attach and tracks changes", () => {
    const pty = fakePty("zsh")
    const store = createTitleSubscriptions((key) => (key === "k1" ? pty : null))
    expect(store.reconcile(["k1"])).toBe(true)
    expect(store.get("k1")).toBe("zsh")

    let notified = 0
    store.subscribe(() => notified++)
    pty.emit("vim")
    expect(store.get("k1")).toBe("vim")
    expect(notified).toBe(1)
  })

  it("re-subscribes on a same-key PTY instance swap (respawn), dropping the dead title", () => {
    const dead = fakePty("vim")
    const fresh = fakePty("zsh")
    let live: TaskPtyLike = dead
    const store = createTitleSubscriptions((key) => (key === "k1" ? live : null))

    store.reconcile(["k1"])
    expect(store.get("k1")).toBe("vim")

    live = fresh
    expect(store.reconcile(["k1"])).toBe(true)
    expect(store.get("k1")).toBe("zsh")

    dead.emit("htop")
    expect(store.get("k1")).toBe("zsh")
  })

  it.each(["✳ Claude Code", "claude", "fixing the codex tab bug", "vim", "zsh"])(
    "passes %s through raw when no live engine claims the pty",
    (raw) => {
      const pty = fakePty(raw)
      const store = createTitleSubscriptions((key) => (key === "k" ? pty : null))
      store.reconcile(["k"])
      expect(store.get("k")).toBe(raw)
    },
  )

  it("isolates titles by ptyKey — no bleed between keys", () => {
    const a = fakePty("claude")
    const b = fakePty("codex")
    const store = createTitleSubscriptions((key) => (key === "a" ? a : key === "b" ? b : null))
    store.reconcile(["a", "b"])
    expect(store.get("a")).toBe("claude")
    expect(store.get("b")).toBe("codex")
    a.emit("vim")
    expect(store.get("a")).toBe("vim")
    expect(store.get("b")).toBe("codex")
  })

  it("a PTY with no title yet reads as undefined, never an empty string", () => {
    const pty = fakePty()
    const store = createTitleSubscriptions(() => pty)
    store.reconcile(["k1"])
    expect(store.get("k1")).toBeUndefined()
    pty.emit("✳ 运行本地Codex处理图片")
    expect(store.get("k1")).toBe("✳ 运行本地Codex处理图片")
  })

  it("drops a key that is no longer requested", () => {
    const pty = fakePty("zsh")
    const store = createTitleSubscriptions((key) => (key === "k1" ? pty : null))
    store.reconcile(["k1"])
    expect(store.get("k1")).toBe("zsh")
    store.reconcile([])
    expect(store.get("k1")).toBeUndefined()
    pty.emit("vim")
    expect(store.get("k1")).toBeUndefined()
  })
})

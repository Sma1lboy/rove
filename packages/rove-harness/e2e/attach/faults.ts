export function chatFirst(ids: readonly string[]): void {
  const views = Object.fromEntries(ids.map((id) => [`${id}::tab-1`, "chat"]))
  const panels = Object.fromEntries(ids.map((id) => [id, { columns: [{ kind: "chat" }] }]))
  if (!localStorage.getItem("rove.web.phoneView")) localStorage.setItem("rove.web.phoneView", JSON.stringify(views))
  if (!localStorage.getItem("rove.web.panels")) localStorage.setItem("rove.web.panels", JSON.stringify(panels))
  if (!localStorage.getItem("rove.web.panelOpen")) localStorage.setItem("rove.web.panelOpen", "1")
}

export function visibilitySwitch(): void {
  let hidden = false
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") })
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden })
  Reflect.set(window, "__attachSetHidden", (on: boolean) => {
    hidden = on
    document.dispatchEvent(new Event("visibilitychange"))
    window.dispatchEvent(new Event(on ? "blur" : "focus"))
  })
}

export function attachFaults(): void {
  const state = {
    slowSendMs: 0,
    slowReplyMs: 0,
    dropDoneReply: false,
    corruptDone: "never" as "never" | "once" | "always",
    failPart: null as { code: string; message: string; fromOffset?: number; name?: string } | null,
    stats: {
      parts: [] as Array<{ id: number; offset: number; done: boolean; upload: string | null; at: number }>,
      corrupted: 0,
      dropped: 0,
      replies: 0,
    },
  }
  Reflect.set(window, "__attachFaults", state)
  const partIds = new Set<number>()
  const dropIds = new Set<number>()
  const assigned = new WeakMap<WebSocket, (ev: MessageEvent) => void>()
  const proto = WebSocket.prototype
  const send = proto.send
  const close = proto.close
  const desc = Object.getOwnPropertyDescriptor(proto, "onmessage")

  proto.send = function (data: string | ArrayBufferLike | Blob | ArrayBufferView) {
    let text = typeof data === "string" ? data : ""
    let frame: { id?: number; op?: string; args?: Record<string, unknown> } | null = null
    if (text) {
      try {
        frame = JSON.parse(text)
      } catch {}
    }
    if (frame?.op === "attachment.part" && typeof frame.id === "number") {
      const args = { ...(frame.args ?? {}) }
      const id = frame.id
      partIds.add(id)
      if (
        state.failPart &&
        Number(args.offset ?? 0) >= (state.failPart.fromOffset ?? 0) &&
        (state.failPart.name === undefined || args.name === state.failPart.name)
      ) {
        const socket = this
        const handler = assigned.get(socket)
        const error = { code: state.failPart.code, message: state.failPart.message }
        setTimeout(() => handler?.(new MessageEvent("message", { data: JSON.stringify({ id, ok: false, error }) })), 60)
        return
      }
      state.stats.parts.push({
        id,
        offset: Number(args.offset ?? 0),
        done: args.done === true,
        upload: typeof args.upload === "string" ? args.upload : null,
        at: performance.now(),
      })
      if (args.done === true) {
        dropIds.add(id)
        if (state.corruptDone !== "never" && (state.corruptDone === "always" || state.stats.corrupted === 0)) {
          state.stats.corrupted++
          const encoded = String(args.data ?? "")
          const at = Math.min(encoded.length - 4, 16)
          const ch = encoded[at] ?? "A"
          args.data = `${encoded.slice(0, at)}${ch === "A" ? "B" : "A"}${encoded.slice(at + 1)}`
        }
      }
      frame.args = args
      text = JSON.stringify(frame)
      if (state.slowSendMs > 0) {
        const socket = this
        const delay = state.slowSendMs
        setTimeout(() => {
          if (socket.readyState === 1) send.call(socket, text)
        }, delay)
        return
      }
    }
    send.call(this, text)
  }

  Object.defineProperty(proto, "onmessage", {
    configurable: true,
    get() {
      return assigned.get(this) ?? null
    },
    set(fn: ((ev: MessageEvent) => void) | null) {
      if (!fn) {
        assigned.delete(this)
        desc?.set?.call(this, null)
        return
      }
      assigned.set(this, fn)
      const wrapped = (ev: MessageEvent) => {
        const raw = ev?.data
        let id: unknown
        if (typeof raw === "string") {
          try {
            id = (JSON.parse(raw) as { id?: unknown }).id
          } catch {}
        }
        if (typeof id === "number" && partIds.has(id)) {
          state.stats.replies++
          if (dropIds.has(id) && state.dropDoneReply) {
            dropIds.delete(id)
            state.dropDoneReply = false
            state.stats.dropped++
            close.call(this)
            return
          }
          if (state.slowReplyMs > 0) {
            const socket = this
            const delay = state.slowReplyMs
            setTimeout(() => fn.call(socket, ev), delay)
            return
          }
        }
        fn.call(this, ev)
      }
      desc?.set?.call(this, wrapped)
    },
  })
}

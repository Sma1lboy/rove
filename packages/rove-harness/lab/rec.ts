// recorder injected in the page: every socket frame and every painted frame's visible facts
export function recorder(): void {
  const log: any[] = []
  Reflect.set(window, "__log", log)
  const now = () => performance.now()
  Reflect.set(window, "__mark", (m: string) => log.push({ t: now(), k: "mark", m }))
  const Real = window.WebSocket
  class Tap extends Real {
    constructor(url: string | URL, p?: string | string[]) {
      super(url, p)
      this.addEventListener("message", (e) => {
        if (typeof e.data !== "string") return
        if (e.data.startsWith('{"event":"term.data"') || e.data.startsWith('{"event":"term.reset"')) { const d = JSON.parse(e.data); log.push({ t: now(), k: d.event, s: d.data.stream, d: d.data.data ?? d.data.replay }) }
        else if (e.data.includes('"replay"')) { const d = JSON.parse(e.data); d.result ??= d.data ?? d.payload; if (d.result?.replay !== undefined) log.push({ t: now(), k: "attach", s: d.result.stream, d: d.result.replay, cols: d.result.cols, rows: d.result.rows }) }
        else { const id = /^\{"id":(\d+),"ok":(\w+)/.exec(e.data); log.push(id ? { t: now(), k: "rx", id: +id[1]!, ok: id[2] } : { t: now(), k: "ev", e: /^\{"event":"([^"]+)/.exec(e.data)?.[1] }) }
      })
    }
    send(d: any) {
      if (typeof d === "string") { const m = JSON.parse(d); if (m.op && m.op !== "term.ack") log.push({ t: now(), k: "tx", id: m.id, op: m.op, a: m.op === "term.resize" || m.op === "term.attach" ? m.args : undefined }) }
      super.send(d)
    }
  }
  window.WebSocket = Tap as any
  let prev = ""
  const vis = (el: Element | null) => !!el && (el as HTMLElement).offsetParent !== null
  const tick = () => {
    const thread = [...document.querySelectorAll('[data-tp-part="transcript-thread"]')].find(vis)
    const text = (thread as HTMLElement | undefined)?.textContent ?? ""
    const marks = text.match(/\(m\d\d\)/g)
    const f = {
      thread: !!thread,
      len: text.length,
      after: /PING-\d+/.test(text) ? (text.split(/PING-\d+/).at(-1)!.match(/\(m\d\d\)/g) ?? []).join("") : "",
      last: marks?.at(-1) ?? "",
      nm: marks?.length ?? 0,
      ping: /PING-\d+/g.exec(text) ? text.match(/PING-\d+/g)!.at(-1) : "",
      status: [...document.querySelectorAll('[data-tp-part="live-status"]')].some(vis),
      stop: [...document.querySelectorAll('button[aria-label="Stop"]')].some(vis),
      menu: [...document.querySelectorAll('[data-tp-part="live-menu"]')].some(vis),
      input: ([...document.querySelectorAll('[data-tp-part="composer-input"]')].find(vis) as HTMLTextAreaElement | undefined)?.value.length ?? -1,
      row: [...document.querySelectorAll("[data-row] span.inline-grid")].filter(vis).map((e) => /text-(info|warning|destructive|success|muted)/.exec(e.className)?.[1] ?? "?").join(","),
    }
    const s = JSON.stringify(f)
    if (s !== prev) { prev = s; log.push({ t: now(), k: "dom", ...f }) }
  }
  const ch = new MessageChannel()
  ch.port1.onmessage = tick
  const loop = () => { ch.port2.postMessage(0); requestAnimationFrame(loop) }
  requestAnimationFrame(loop)
}

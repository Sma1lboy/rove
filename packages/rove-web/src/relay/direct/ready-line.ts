import type { Hello } from "../../bridge/contract.ts"

const HELLOS = 3
const HELLO_WAIT_MS = 5000

export interface ReadyLine {
  readonly ws: WebSocket
  readonly hello: Hello
  readonly early: readonly string[]
  readonly direct: boolean
  readonly ms: number
}

export const helloArgs = () => ({ userAgent: navigator.userAgent, spaces: true, pieces: true })

export function readyLine(ws: WebSocket, direct: boolean): Promise<ReadyLine> {
  return new Promise((resolve, reject) => {
    const early: string[] = []
    let asked = 0
    let askedAt = 0
    let ms = Number.POSITIVE_INFINITY
    const late = window.setTimeout(() => ws.onclose?.(new Event("close") as CloseEvent), HELLO_WAIT_MS)
    const ask = () => {
      askedAt = performance.now()
      ws.send(JSON.stringify({ id: -++asked, op: "hello", args: helloArgs() }))
    }
    ws.onclose = () => {
      window.clearTimeout(late)
      ws.onopen = ws.onclose = ws.onmessage = null
      ws.close()
      reject(new Error("the line closed before it was ready"))
    }
    ws.onmessage = ({ data }) => {
      const raw = String(data)
      const frame = JSON.parse(raw) as { id?: number; ok?: boolean; result?: Hello }
      if (frame.id !== -asked) return void early.push(raw)
      ms = Math.min(ms, performance.now() - askedAt)
      if (asked < HELLOS) return ask()
      window.clearTimeout(late)
      if (!frame.ok || !frame.result) return ws.onclose?.(new Event("close") as CloseEvent)
      ws.onmessage = (ev) => void early.push(String(ev.data))
      resolve({ ws, hello: frame.result, early, direct, ms })
    }
    if (ws.readyState === 1) ask()
    else ws.onopen = ask
  })
}

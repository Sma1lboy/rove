import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { address, home } from "../docs/stand.ts"

interface Answer {
  readonly ms: number
  readonly ok: boolean
  readonly said: string
}

export async function ask(op: string, args: Record<string, unknown>, limit = 60_000): Promise<Answer> {
  const token = new URL(address()).hash.match(/token=([^&]+)/)?.[1] ?? (await readFile(join(home.home, ".rove", "web-token"), "utf8")).trim()
  const ws = new WebSocket(`ws://${new URL(address()).host}/ws`, ["rove.v1", `rove.bearer.${token}`])
  const from = Date.now()
  let batches = ""
  try {
    return await new Promise<Answer>((resolve) => {
      const done = (ok: boolean, said: string) => resolve({ ms: Date.now() - from, ok, said: (batches + said).slice(0, 420) })
      const timer = setTimeout(() => done(false, `NO REPLY in ${limit} ms`), limit)
      ws.onerror = () => done(false, "socket error")
      ws.onmessage = (ev) => {
        const frame = JSON.parse(String(ev.data))
        if (frame.id !== 2) {
          if (frame.ev === "op.progress") batches += JSON.stringify(frame)
          return
        }
        clearTimeout(timer)
        done(frame.ok === true, JSON.stringify(frame.ok ? frame.result : frame.error))
      }
      ws.onopen = () => {
        ws.send(JSON.stringify({ id: 1, op: "hello", args: {} }))
        ws.send(JSON.stringify({ id: 2, op, args }))
      }
    })
  } finally {
    ws.close()
  }
}

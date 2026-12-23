import { importOutsideBuild } from "../../lib/chunk-load.ts"
import { bridgeScriptUrl, relayed } from "../../relay/relay-transport.ts"
import { type Colors, type Drawing, type Mermaid, type Order, drawWith, reasonOf } from "./mermaid-render.ts"

export type Drawn = { readonly drawing: Drawing } | { readonly error: string }
type Draw = (order: Order) => Promise<Drawn>

export const DRAW_MS = 3_000
export const MAX_SOURCE = 50_000
export const MAX_SOURCE_ON_PAGE = 10_000
const KEPT = 80

type Answer = { ready?: boolean; id?: number; drawing?: Drawing; error?: string }

export async function workerDraw(
  file: string,
  start: () => Worker,
  tooSlow: () => string,
  limitMs = DRAW_MS,
): Promise<Draw> {
  const open = (): Promise<Worker> =>
    new Promise((resolve, reject) => {
      const worker = start()
      const fail = (why: string) => {
        worker.terminate()
        reject(new Error(why))
      }
      worker.onerror = (event) => fail(event.message || "worker")
      worker.onmessage = ({ data }: MessageEvent<Answer>) =>
        data.ready ? resolve(worker) : fail(data.error ?? "worker")
      worker.postMessage({ file })
    })
  let worker: Promise<Worker> | null = open()
  await worker
  let id = 0
  return async (order) => {
    worker ??= open()
    const live = await worker.catch((err: unknown) => {
      worker = null
      throw err
    })
    const mine = ++id
    return new Promise<Drawn>((resolve) => {
      const stop = (error: string) => {
        window.clearTimeout(timer)
        live.terminate()
        worker = null
        resolve({ error })
      }
      const timer = window.setTimeout(() => stop(tooSlow()), limitMs)
      live.onerror = (event) => stop(event.message || "worker")
      live.onmessage = ({ data }: MessageEvent<Answer>) => {
        if (data.id !== mine) return
        window.clearTimeout(timer)
        resolve(data.drawing ? { drawing: data.drawing } : { error: data.error ?? "" })
      }
      live.postMessage({ id: mine, order })
    })
  }
}

async function pageDraw(file: string): Promise<Draw> {
  const url = await bridgeScriptUrl(file)
  await importOutsideBuild(url)
  if (url !== file) URL.revokeObjectURL(url)
  const mermaid = Reflect.get(globalThis, "mermaid") as Mermaid
  return (order) =>
    drawWith(mermaid, { ...order, maxSource: Math.min(order.maxSource, MAX_SOURCE_ON_PAGE) }).then(
      (drawing) => ({ drawing }),
      (err: unknown) => ({ error: reasonOf(err) }),
    )
}

async function open(tooSlow: () => string): Promise<Draw> {
  const { MERMAID_FILE } = await import("./mermaid-file.ts")
  if (relayed) return pageDraw(MERMAID_FILE)
  const start = () => new Worker(new URL("./mermaid-worker.ts", import.meta.url), { type: "module" })
  return workerDraw(MERMAID_FILE, start, tooSlow).catch(() => pageDraw(MERMAID_FILE))
}

export function drawingStore(openDraw: () => Promise<Draw>) {
  const kept = new Map<string, Drawn>()
  const asked = new Map<string, Promise<Drawn>>()
  let draw: Promise<Draw> | null = null
  let last: Promise<unknown> = Promise.resolve()
  const keyOf = (source: string, colors: Colors) => `${JSON.stringify(colors)}\n${source}`
  const now = async (order: Order): Promise<Drawn> => {
    draw ??= openDraw()
    try {
      return await (await draw)(order)
    } catch (err) {
      draw = null
      throw err
    }
  }
  return {
    kept: (source: string, colors: Colors): Drawn | null => kept.get(keyOf(source, colors)) ?? null,
    draw(source: string, colors: Colors): Promise<Drawn> {
      const key = keyOf(source, colors)
      const known = kept.get(key)
      if (known) return Promise.resolve(known)
      const running = asked.get(key)
      if (running) return running
      const turn = last.then(() => now({ source, colors, maxSource: MAX_SOURCE }))
      last = turn.catch(() => {})
      const done = turn
        .then(
          (drawn) => {
            kept.set(key, drawn)
            const oldest = kept.keys().next().value
            if (kept.size > KEPT && oldest !== undefined) kept.delete(oldest)
            return drawn
          },
          (err: unknown): Drawn => ({ error: reasonOf(err) }),
        )
        .finally(() => asked.delete(key))
      asked.set(key, done)
      return done
    },
  }
}

export const mermaidStore = (tooSlow: () => string) => drawingStore(() => open(tooSlow))

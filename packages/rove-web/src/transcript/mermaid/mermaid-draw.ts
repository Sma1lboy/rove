import { importOutsideBuild } from "../../lib/chunk-load.ts"
import { bridgeScriptUrl, relayed } from "../../relay/relay-transport.ts"
import { type Colors, type Drawing, type Mermaid, type Order, drawWith, reasonOf } from "./mermaid-render.ts"

export type Drawn = { readonly drawing: Drawing } | { readonly error: string; readonly passing?: true }
type Draw = (order: Order) => Promise<Drawn>

export const DRAW_MS = 3_000
const LOAD_MS = 60_000
export const MAX_SOURCE = 50_000
export const MAX_SOURCE_ON_PAGE = 10_000
const KEPT = 80
const KEPT_CHARS = 20_000_000

type Answer = { ready?: boolean; id?: number; drawing?: Drawing; error?: string }

export async function workerDraw(
  file: string,
  start: () => Worker,
  tooSlow: () => string,
  limitMs = DRAW_MS,
  loadMs = LOAD_MS,
): Promise<Draw> {
  const open = (): Promise<Worker> =>
    new Promise((resolve, reject) => {
      const worker = start()
      const fail = (why: string) => {
        window.clearTimeout(timer)
        worker.terminate()
        reject(new Error(why))
      }
      const timer = window.setTimeout(() => fail(tooSlow()), loadMs)
      worker.onerror = (event) => fail(event.message || "worker")
      worker.onmessage = ({ data }: MessageEvent<Answer>) => {
        if (!data.ready) return fail(data.error ?? "worker")
        window.clearTimeout(timer)
        resolve(worker)
      }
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
        resolve({ error, passing: true })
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

async function loadOnPage(file: string): Promise<void> {
  const url = await bridgeScriptUrl(file)
  await importOutsideBuild(url)
  if (url !== file) URL.revokeObjectURL(url)
}

async function pageDraw(file: string, tooSlow: () => string): Promise<Draw> {
  let timer = 0
  const late = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error(tooSlow())), LOAD_MS)
  })
  await Promise.race([loadOnPage(file), late]).finally(() => window.clearTimeout(timer))
  const mermaid = Reflect.get(globalThis, "mermaid") as Mermaid
  return (order) =>
    drawWith(mermaid, { ...order, maxSource: Math.min(order.maxSource, MAX_SOURCE_ON_PAGE) }).then(
      (drawing) => ({ drawing }),
      (err: unknown) => ({ error: reasonOf(err) }),
    )
}

async function open(tooSlow: () => string): Promise<Draw> {
  const { MERMAID_FILE } = await import("./mermaid-file.ts")
  if (relayed) return pageDraw(MERMAID_FILE, tooSlow)
  const start = () => new Worker(new URL("./mermaid-worker.ts", import.meta.url), { type: "module" })
  return workerDraw(MERMAID_FILE, start, tooSlow).catch(() => pageDraw(MERMAID_FILE, tooSlow))
}

export function drawingStore(openDraw: () => Promise<Draw>) {
  const kept = new Map<string, Drawn>()
  const asked = new Map<string, Promise<Drawn>>()
  let draw: Promise<Draw> | null = null
  let last: Promise<unknown> = Promise.resolve()
  let chars = 0
  const sizeOf = (drawn: Drawn | undefined) => (drawn && "drawing" in drawn ? drawn.drawing.src.length : 0)
  const keep = (key: string, drawn: Drawn) => {
    kept.set(key, drawn)
    chars += sizeOf(drawn)
    for (const [oldest, old] of kept) {
      if (oldest === key || (kept.size <= KEPT && chars <= KEPT_CHARS)) return
      kept.delete(oldest)
      chars -= sizeOf(old)
    }
  }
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
            if (!("passing" in drawn)) keep(key, drawn)
            return drawn
          },
          (err: unknown): Drawn => ({ error: reasonOf(err), passing: true }),
        )
        .finally(() => asked.delete(key))
      asked.set(key, done)
      return done
    },
  }
}

export const mermaidStore = (tooSlow: () => string) => drawingStore(() => open(tooSlow))

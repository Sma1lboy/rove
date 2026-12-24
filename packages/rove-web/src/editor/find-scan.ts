import type { Text } from "@codemirror/state"
import { type FindAsk, type Matches, matchesOf } from "./find-matches.ts"

const GIVE_UP_MS = 5_000

export interface FindScan {
  find(doc: Text, ask: FindAsk, done: (all: Matches | null) => void): () => void
  close(): void
}

export function openScan(): FindScan {
  let worker: Worker | null = null
  let ready = false
  let sent: Text | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    clearTimeout(timer)
    worker?.terminate()
    worker = null
    ready = false
    sent = null
  }
  return {
    find(doc, ask, done) {
      let waiting = true
      const settle = (all: Matches | null) => {
        clearTimeout(timer)
        waiting = false
        done(all)
      }
      const here = () => {
        stop()
        settle(matchesOf(doc.toString(), ask))
      }
      try {
        worker ??= new Worker(new URL("./find.worker.ts", import.meta.url), { type: "module" })
        const limit = () => {
          ready = true
          timer = setTimeout(() => {
            stop()
            settle(null)
          }, GIVE_UP_MS)
        }
        worker.onmessage = ({ data }: MessageEvent<Matches | "ready">) => (data === "ready" ? limit() : settle(data))
        worker.onerror = here
        worker.postMessage({ ask, ...(sent === doc ? {} : { text: doc.toString() }) })
        sent = doc
        if (ready) limit()
      } catch {
        here()
      }
      return () => {
        if (waiting) stop()
      }
    },
    close: stop,
  }
}

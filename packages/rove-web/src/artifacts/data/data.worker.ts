import { type DataAsk, dataWorker } from "./work.ts"

const work = dataWorker()

self.onmessage = (event: MessageEvent<{ id: number; ask: DataAsk }>) => {
  const { id, ask } = event.data
  try {
    self.postMessage({ id, reply: work(ask) })
  } catch (err) {
    self.postMessage({ id, failed: err instanceof Error ? err.message : String(err) })
  }
}

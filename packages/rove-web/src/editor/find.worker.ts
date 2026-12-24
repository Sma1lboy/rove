import { type FindAsk, matchesOf } from "./find-matches.ts"

let text = ""

self.onmessage = (event: MessageEvent<{ text?: string; ask: FindAsk }>) => {
  text = event.data.text ?? text
  const all = matchesOf(text, event.data.ask)
  self.postMessage(all, { transfer: [all.buffer] })
}

self.postMessage("ready")

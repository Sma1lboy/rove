import { type Mermaid, type Order, drawWith, reasonOf } from "./mermaid-render.ts"

type Ask = { readonly file: string } | { readonly id: number; readonly order: Order }

const say = (message: unknown): void => (self as unknown as { postMessage(m: unknown): void }).postMessage(message)

addEventListener("message", async (event: MessageEvent<Ask>) => {
  const ask = event.data
  if ("file" in ask) {
    try {
      await import(/* @vite-ignore */ ask.file)
      say({ ready: true })
    } catch (err) {
      say({ ready: false, error: String(err) })
    }
    return
  }
  try {
    const mermaid = Reflect.get(globalThis, "mermaid") as Mermaid
    say({ id: ask.id, drawing: await drawWith(mermaid, ask.order) })
  } catch (err) {
    say({ id: ask.id, error: reasonOf(err) })
  }
})

import { type DrawAsk, drawPage } from "../draw/page.ts"

declare const rovePort: MessagePort

rovePort.addEventListener("message", (e: MessageEvent<{ readonly draw?: DrawAsk; readonly n?: number } | null>) => {
  const { draw, n } = e.data ?? {}
  if (!draw) return
  drawPage(window, draw).then(
    (drawn) => rovePort.postMessage({ drawn, n }),
    () => rovePort.postMessage({ drawn: null, n }),
  )
})

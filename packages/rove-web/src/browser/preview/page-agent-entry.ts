import { type ToPage, runPageAgent } from "./page-agent.ts"

declare const rovePort: MessagePort

const agent = runPageAgent(window, (said) => rovePort.postMessage(said))
window.addEventListener("pagehide", () => rovePort.postMessage({ left: true }))
rovePort.addEventListener("message", (e: MessageEvent<ToPage | null>) => {
  if (e.data && typeof e.data === "object") agent.hear(e.data)
})

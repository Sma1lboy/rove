import type { SpaceHello, SpaceTheme } from "@sma1lboy/rove-mod-sdk/contract"

const HELLO: SpaceHello = { rove: "space", hello: 1 }
const inScript = (value: unknown): string => JSON.stringify(value).replaceAll("<", "\\u003c")

export const spaceDocument = (html: string, { mode, colors }: SpaceTheme, origin: string, api: string): string =>
  pageWithChannel(
    `<style>:where(html,body){color-scheme:var(--rove-mode,${mode});background:var(--rove-paper,${colors.paper || "canvas"});color:canvastext}</style>${html}`,
    origin,
    api,
  )

export function pageWithChannel(html: string, origin: string, api: string): string {
  return `<script>(() => {
  const { port1, port2 } = new MessageChannel()
  document.currentScript.remove()
  parent.parent.postMessage(${inScript(HELLO)}, ${inScript(origin)}, [port2])
  ;((port) => {${api}
  })(port1)
})()</script>${html}`
}

function pageIn(frame: HTMLIFrameElement, source: MessageEventSource | null): boolean {
  const outer = frame.contentWindow
  if (!outer || !source) return false
  for (let i = 0; i < outer.length; i++) if (outer[i] === source) return true
  return false
}

export function takePort(frame: HTMLIFrameElement, take: (port: MessagePort) => void): () => void {
  const hear = (event: MessageEvent) => {
    const said = event.data as Partial<SpaceHello> | null
    const port = event.ports[0]
    if (said?.rove !== HELLO.rove || said.hello !== HELLO.hello || !port) return
    if (event.origin !== "null" || !pageIn(frame, event.source)) return
    stop()
    take(port)
  }
  const stop = () => window.removeEventListener("message", hear)
  window.addEventListener("message", hear)
  return stop
}

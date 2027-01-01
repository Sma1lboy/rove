import { EntryView } from "@web/transcript/transcript-entry-view.tsx"
import { Component } from "react"
import { createRoot } from "react-dom/client"
const G = globalThis as any,
  NONE: any = new Set(),
  MAP: any = new Map(),
  noop = () => undefined
const SAID = [
  "How should `part` work?\n\nTwo lines, 中英文混排.",
  "Reply\n\nA paragraph with **bold**, `code`, a [link](https://example.com) and 中文混排 that is long enough to wrap over more than one line in the transcript column.\n\n- one\n- two\n\n1. first\n\n```ts\nexport const item = 1\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |",
]
class Quiet extends Component<{ children: any }> {
  state = { bad: false }
  static getDerivedStateFromError() {
    return { bad: true }
  }
  render() {
    return this.state.bad ? null : this.props.children
  }
}
let touched = 0
for (const t of ["pointerdown", "keydown", "wheel"])
  window.addEventListener(
    t,
    () => {
      touched = performance.now()
    },
    { capture: true },
  )
function warm(round = 0) {
  if (!round) void import("@web/shell/boot/lazy-bots.tsx")
  if (performance.now() - touched < 1000) return void setTimeout(() => warm(round), 1000)
  const host = document.createElement("div")
  host.style.cssText =
    "position: fixed; left: -4000px; top: 0px; width: 768px; height: 400px; overflow: hidden; visibility: hidden"
  host.className = "app select-text"
  host.setAttribute("inert", "")
  document.body.append(host)
  const root = createRoot(host),
    acts: any = { fork: noop, rewind: noop, quote: noop, copy: noop }
  root.render(
    <Quiet>
      {Array.from({ length: 8 }, (_, i) => (
        <EntryView
          key={i}
          model={{} as any}
          taskId="warm"
          entry={{
            index: i,
            role: i % 2 ? "assistant" : "user",
            at: new Date().toISOString(),
            text: SAID[i % 2]!,
            tools: [],
          }}
          failed={NONE}
          declined={NONE}
          outputs={MAP}
          toolImages={MAP}
          ended={MAP}
          live={false}
          tail={0}
          show={{}}
          flash={false}
          locale="en"
          acts={acts}
        />
      ))}
    </Quiet>,
  )
  setTimeout(() => {
    G.__warmed = [round, host.querySelectorAll("article").length]
    root.unmount()
    host.remove()
    if (round < (G.__warmMax ?? 4)) setTimeout(() => warm(round + 1), 30)
  }, 40)
}
setTimeout(() => {
  if (G.__warmMax !== 0) warm()
}, 900)

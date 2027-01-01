import type { EditorView } from "@codemirror/view"
import { readArtifactScroll, writeArtifactScroll } from "../artifacts/artifact-scroll.ts"
import { holdScroll } from "../lib/kept/scroll-hold.ts"

export interface KeptPlace {
  readonly letGo: () => void
  readonly release: () => void
}

export function keepPlace({ dom, scrollDOM: box }: EditorView, key: string, elsewhere: boolean): KeptPlace {
  let stop: (() => void) | null = null
  const top = elsewhere ? 0 : readArtifactScroll(key)
  if (top > 0)
    stop = holdScroll({
      touched: dom,
      place: { "": [top, 0] },
      find: () => box,
      onEnd: () => {
        stop = null
      },
    })
  const note = () => {
    if (!stop && box.clientHeight > 0) writeArtifactScroll(key, box.scrollTop)
  }
  box.addEventListener("scroll", note, { passive: true })
  addEventListener("pagehide", note, true)
  const letGo = () => stop?.()
  return {
    letGo,
    release: () => {
      letGo()
      box.removeEventListener("scroll", note)
      removeEventListener("pagehide", note, true)
    },
  }
}

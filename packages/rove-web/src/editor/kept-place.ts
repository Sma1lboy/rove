import { foldedRanges } from "@codemirror/language"
import type { EditorView } from "@codemirror/view"
import { readArtifactPlace, writeArtifactPlace } from "../artifacts/artifact-scroll.ts"
import { type Place, holdScroll } from "../lib/kept/scroll-hold.ts"

export interface KeptPlace {
  readonly letGo: () => void
  readonly release: () => void
}

function placeOf(view: EditorView): Place {
  if (foldedRanges(view.state).size === 0) return { "": [view.scrollDOM.scrollTop, 0] }
  view.lineBlockAtHeight(0)
  const top = view.scrollDOM.scrollTop
  const first = view.lineBlockAtHeight(top - view.documentPadding.top)
  const past = top - view.documentPadding.top - first.top
  return { "": [top, 0], line: [view.state.doc.lineAt(first.from).number, past] }
}

function topOf(view: EditorView, { "": at, line }: Place): number {
  if (!line) return at?.[0] ?? 0
  const { doc } = view.state
  const from = doc.line(Math.max(1, Math.min(line[0], doc.lines))).from
  return view.documentPadding.top + view.lineBlockAt(from).top + line[1]
}

export function keepPlace(view: EditorView, key: string, elsewhere: boolean): KeptPlace {
  const { dom, scrollDOM: box } = view
  let stop: (() => void) | null = null
  let measuredAt = -1
  const measure = {
    key: "kept-place",
    read: () => {
      measuredAt = box.scrollTop
    },
  }
  const unmeasured = () => {
    if (measuredAt === box.scrollTop) return false
    view.requestMeasure(measure)
    return true
  }
  const kept = elsewhere ? {} : readArtifactPlace(key)
  if ((kept[""]?.[0] ?? 0) > 0)
    stop = holdScroll({
      touched: dom,
      place: {
        get ""() {
          return [topOf(view, kept), 0] as const
        },
      },
      find: () => box,
      loading: unmeasured,
      onEnd: () => {
        stop = null
      },
    })
  const note = () => {
    if (!stop && box.clientHeight > 0) writeArtifactPlace(key, placeOf(view))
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

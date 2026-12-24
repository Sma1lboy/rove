import { Component, type ReactNode, type RefObject, useEffect, useState } from "react"
import { flushSync } from "react-dom"
import { follow, placeOf } from "../../docs/notes/doc-notes.ts"
import { afterFirstPaint, beginning } from "../../editor/beginning.ts"
import { MarkdownBody } from "./markdown-body.tsx"

interface Seen {
  readonly lines: string
  readonly top: number
}

function rowsSeen(box: HTMLElement): readonly Seen[] {
  const { top, bottom } = box.getBoundingClientRect()
  const seen: Seen[] = []
  let above: Seen | undefined
  for (const el of box.querySelectorAll<HTMLElement>("[data-lines]")) {
    const row = { lines: el.dataset.lines ?? "", top: el.getBoundingClientRect().top }
    if (row.top >= bottom) break
    if (row.top > top) seen.push(row)
    else above = row
  }
  return above ? [...seen, above] : seen
}

function followed({ lines }: Seen, was: string, text: string): number | null {
  const [from = 1, to = from] = lines.split("-").map(Number)
  const now = follow(placeOf(was, { from, to, text: "" }), text)
  return now.fate === "gone" ? null : now.from
}

class KeepPlace extends Component<{ box: RefObject<HTMLElement | null>; text: string; children: ReactNode }> {
  override getSnapshotBeforeUpdate({ text }: { text: string }): readonly Seen[] {
    const box = this.props.box.current
    return box && text !== this.props.text && box.scrollTop > 0 ? rowsSeen(box) : []
  }

  override componentDidUpdate({ text }: { text: string }, _: unknown, seen: readonly Seen[]): void {
    const box = this.props.box.current
    if (!box) return
    for (const row of seen) {
      const from = followed(row, text, this.props.text)
      const now = from !== null && [...box.querySelectorAll(`[data-lines^="${from}-"]`)].at(-1)
      if (!now) continue
      box.scrollTop += now.getBoundingClientRect().top - row.top
      return
    }
  }

  override render(): ReactNode {
    return this.props.children
  }
}

export function LongMarkdown({
  box,
  source,
  now = false,
}: { box: RefObject<HTMLElement | null>; source: string; now?: boolean }) {
  const first = beginning(source)
  const [drawn, setDrawn] = useState<"beginning" | "anew" | "whole">(now || first === source ? "whole" : "beginning")
  const whole = drawn !== "beginning"
  if (now && !whole) setDrawn("whole")
  useEffect(() => {
    if (whole) return
    const rest = () => flushSync(() => setDrawn("whole"))
    const pressed = (e: Event) => {
      if (e.target instanceof Element && e.target.closest("a")) rest()
    }
    const el = box.current
    const early = afterFirstPaint(() => setDrawn("anew"))
    window.addEventListener("keydown", rest, true)
    el?.addEventListener("click", pressed, true)
    return () => {
      early()
      window.removeEventListener("keydown", rest, true)
      el?.removeEventListener("click", pressed, true)
    }
  }, [whole, box])
  const text = whole ? source : first
  return (
    <KeepPlace box={box} text={text}>
      <MarkdownBody key={drawn === "anew" ? drawn : "same"} source={text} lines />
    </KeepPlace>
  )
}

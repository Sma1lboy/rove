import {
  Component,
  type ReactNode,
  type RefObject,
  startTransition,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { flushSync } from "react-dom"
import { type NotePlace, follow, placeOf } from "../../docs/notes/doc-notes.ts"
import { FIRST_CHARS, LONG_CHARS, afterFirstPaint, beginning } from "../../editor/beginning.ts"
import { keptMap } from "../../lib/kept/kept-map.ts"
import { useKeptScroll } from "../../lib/kept/scroll-hold.ts"
import { MarkdownBody, Pieces } from "./markdown-body.tsx"
import { type Piece, piecesOf } from "./pieces.ts"
import { lineRead, readingAt } from "./reading-place.ts"

const STEP_CHARS = 48_000
const SCROLLED_MS = 150
const CHAR_PX = 0.3
const MOST_LINES = 20

interface Reading {
  readonly place: NotePlace
  readonly gap: number
  readonly height: number
}

const readings = keptMap<Reading>("rove.web.readingPlaces", 50, (raw): raw is Reading => {
  const { place, gap, height } = (raw ?? {}) as Partial<Reading>
  return [place?.from, place?.to, gap, height].every(Number.isFinite) && typeof place?.source === "string"
})

interface Seen {
  readonly lines: string
  readonly top: number
}

const topIn = (box: Element, el: Element): number => el.getBoundingClientRect().top - box.getBoundingClientRect().top

function rowsSeen(box: HTMLElement): readonly Seen[] {
  const { top, height } = box.getBoundingClientRect()
  const seen: Seen[] = []
  let above: Seen | undefined
  for (const el of box.querySelectorAll<HTMLElement>("[data-lines]")) {
    const row = { lines: el.dataset.lines ?? "", top: el.getBoundingClientRect().top - top }
    if (row.top >= height) break
    if (row.top > 0) seen.push(row)
    else above = row
  }
  return above ? [...seen, above] : seen
}

function linesSeen({ lines }: Seen): { from: number; to: number } {
  const [from = 1, to = from] = lines.split("-").map(Number)
  return { from, to }
}

function followed(row: Seen, was: string, text: string): number | null {
  const { from, to } = linesSeen(row)
  const now = follow(placeOf(was, { from, to: Math.min(to, from + MOST_LINES), text: "" }), text)
  return now.fate === "gone" ? null : now.from
}

const rowAt = (box: Element, line: number | string) =>
  [...box.querySelectorAll<HTMLElement>(`[data-lines^="${line}-"]`)].at(-1)

interface Kept {
  readonly text: string
  readonly drawn: ReadonlySet<string> | null
}

class KeepPlace extends Component<Kept & { own: RefObject<HTMLElement | null>; children: ReactNode }> {
  private held: { readonly row: Seen; readonly at: number } | null = null
  private sizes: ResizeObserver | null = null

  private get box() {
    return this.props.own.current?.parentElement
  }

  hold(rows: readonly Seen[], lineOf = ({ lines }: Seen): number | null => Number.parseInt(lines, 10)): boolean {
    const box = this.box
    if (!box) return false
    for (const { lines, top } of rows) {
      const line = lineOf({ lines, top })
      const now = line === null ? undefined : rowAt(box, line)
      if (!now) continue
      box.scrollTop += topIn(box, now) - top
      this.held = { row: { lines: now.dataset.lines ?? "", top }, at: box.scrollTop }
      return true
    }
    return false
  }

  override componentDidMount(): void {
    const page = this.props.own.current?.firstElementChild
    if (!page) return
    this.sizes = new ResizeObserver(() => {
      const box = this.box
      if (box && box.clientHeight > 0 && this.held?.at === box.scrollTop) this.hold([this.held.row])
    })
    this.sizes.observe(page)
  }

  override componentWillUnmount(): void {
    this.sizes?.disconnect()
  }

  override getSnapshotBeforeUpdate({ text, drawn }: Kept): readonly Seen[] {
    const { box, held } = this
    const changed = text !== this.props.text || drawn !== this.props.drawn
    if (!box || !changed || box.scrollTop <= 0) return []
    return held?.at === box.scrollTop ? [held.row, ...rowsSeen(box)] : rowsSeen(box)
  }

  override componentDidUpdate({ text }: Kept, _: unknown, seen: readonly Seen[]): void {
    const { text: now } = this.props
    if (seen.length > 0) this.hold(seen, text === now ? undefined : (row) => followed(row, text, now))
  }

  override render(): ReactNode {
    return this.props.children
  }
}

function around(pieces: readonly Piece[], line: number, before = 0): ReadonlySet<string> {
  const found = pieces.findIndex(({ to }) => line <= to)
  let from = Math.max(0, (found < 0 ? pieces.length - 1 : found) - before)
  let to = from
  const near = new Set<string>()
  for (let chars = 0; chars < FIRST_CHARS && near.size < pieces.length; ) {
    const piece = (to < pieces.length ? pieces[to++] : pieces[--from]) as Piece
    near.add(piece.key)
    chars += piece.text.length
  }
  return near
}

function nearest(box: HTMLElement, pieces: readonly Piece[], drawn: ReadonlySet<string>): ReadonlySet<string> | null {
  const { top, bottom } = box.getBoundingClientRect()
  const at = new Map(pieces.map((piece) => [`${piece.from}`, piece]))
  const gaps = [...box.querySelectorAll<HTMLElement>("[data-gap]")].map((el) => {
    const spot = el.getBoundingClientRect()
    return { piece: at.get(el.dataset.gap ?? ""), far: Math.max(spot.top - bottom, top - spot.bottom, 0) }
  })
  const next = new Set(drawn)
  const step = pieces.reduce((sum, { key, text }) => sum + (drawn.has(key) ? text.length : 0), 0)
  let chars = 0
  for (const { piece } of gaps.sort((a, b) => a.far - b.far)) {
    if (chars >= Math.max(step, STEP_CHARS)) return next
    if (piece) next.add(piece.key)
    chars += piece?.text.length ?? 0
  }
  return null
}

function useWholeOnUse(own: RefObject<HTMLElement | null>, whole: boolean, draw: () => void) {
  const latest = useRef(draw)
  latest.current = draw
  useEffect(() => {
    if (whole) return
    const box = own.current?.parentElement
    const rest = () => {
      if (box?.clientHeight) flushSync(() => latest.current())
    }
    const pressed = (e: Event) => {
      if (e.target instanceof Element && e.target.closest("a")) rest()
    }
    window.addEventListener("keydown", rest, true)
    box?.addEventListener("click", pressed, true)
    return () => {
      window.removeEventListener("keydown", rest, true)
      box?.removeEventListener("click", pressed, true)
    }
  }, [own, whole])
}

type Ready = (whole: boolean, top: number | null) => void

export function useLongScroll(
  box: RefObject<HTMLElement | null>,
  key: string,
  ready: boolean,
  markdown: boolean,
  read: (key: string) => number,
  save: (key: string, top: number) => void,
) {
  const [state, setState] = useState<"drawing" | "placed" | "whole">("drawing")
  const onScroll = useKeptScroll(
    box,
    key,
    ready && (!markdown || state !== "drawing"),
    (of) => (markdown && state === "placed" ? 0 : read(of)),
    save,
  )
  const onReady: Ready = (whole, top) => {
    if (top !== null) save(key, top)
    setState(whole ? (top === null ? "whole" : "placed") : "drawing")
  }
  return { onScroll, onReady }
}

function useTold(onReady: Ready) {
  const told = useRef(onReady)
  told.current = onReady
  return told
}

function Begun({
  own,
  source,
  now,
  onReady,
}: { own: RefObject<HTMLElement | null>; source: string; now: boolean; onReady: Ready }) {
  const first = beginning(source)
  const [drawn, setDrawn] = useState<"beginning" | "anew" | "whole">(now || first === source ? "whole" : "beginning")
  const whole = drawn !== "beginning"
  if (now && !whole) setDrawn("whole")
  useWholeOnUse(own, whole, () => setDrawn("whole"))
  useEffect(() => (whole ? undefined : afterFirstPaint(() => startTransition(() => setDrawn("anew")))), [whole])
  const told = useTold(onReady)
  useLayoutEffect(() => told.current(whole, null), [told, whole])
  return <MarkdownBody key={drawn === "anew" ? drawn : "same"} source={whole ? source : first} lines />
}

export function LongMarkdown({
  source,
  placeKey,
  scrolled,
  aim = null,
  onReady,
}: {
  source: string
  placeKey: string
  scrolled: boolean
  aim?: number | null
  onReady: Ready
}) {
  const own = useRef<HTMLDivElement>(null)
  const keeper = useRef<KeepPlace>(null)
  const parts = useMemo(() => (source.length < LONG_CHARS ? null : piecesOf(source)), [source])
  const pieces = useMemo(() => parts?.flatMap((part) => part.pieces) ?? [], [parts])
  const [drawn, setDrawn] = useState<ReadonlySet<string> | null>(() =>
    parts ? (aim === null ? new Set() : around(pieces, aim, 1)) : null,
  )
  const [was, setWas] = useState({ aim, pieces })
  if (aim !== was.aim || pieces !== was.pieces) {
    setWas({ aim, pieces })
    if (drawn?.size && pieces !== was.pieces) setDrawn(null)
    else if (drawn && aim !== null) setDrawn(new Set([...drawn, ...around(pieces, aim, 1)]))
  }
  const placed = useRef(false)
  const begun = useRef(false)
  useWholeOnUse(own, drawn === null, () => setDrawn(null))

  useLayoutEffect(() => {
    begun.current = true
    const box = own.current?.parentElement
    if (!drawn || !box) return
    const reading = aim === null ? readings.get(placeKey) : undefined
    const line = reading ? lineRead(reading.place, source) : 1
    const charPx = (px: number) => own.current?.style.setProperty("--char-px", `${px}`)
    if (drawn.size > 0 && !placed.current && box.querySelector("[data-lines]")) {
      placed.current = true
      if (reading) {
        const rows = [...box.querySelectorAll<HTMLElement>("[data-lines]")].map((el) => el.dataset.lines ?? "")
        const next = rows.find((lines) => Number.parseInt(lines, 10) >= line) ?? rows.at(-1) ?? ""
        keeper.current?.hold([{ lines: next, top: reading.gap }])
      } else {
        const left = pieces.reduce((sum, { key, text }) => sum + (drawn.has(key) ? 0 : text.length), 0)
        const tall = (own.current?.firstElementChild?.getBoundingClientRect().height ?? 0) - left * CHAR_PX
        if (tall > 0) charPx(tall / Math.max(1, source.length - left))
      }
    }
    let stop: (() => void) | undefined
    const go = () => {
      if (box.clientHeight === 0) return
      seen.disconnect()
      if (drawn.size > 0) {
        stop = afterFirstPaint(() => {
          const next = nearest(box, pieces, drawn)
          startTransition(() => setDrawn(next))
        })
      } else if (scrolled && !reading) setDrawn(null)
      else {
        if (reading) charPx(reading.height / source.length)
        setDrawn(around(pieces, line))
      }
    }
    const seen = new ResizeObserver(go)
    seen.observe(box)
    go()
    return () => {
      seen.disconnect()
      stop?.()
    }
  }, [drawn, pieces, source, scrolled, aim, placeKey])

  const inPieces = parts !== null
  const whole = drawn === null
  const told = useTold(onReady)
  useLayoutEffect(() => {
    if (inPieces) told.current(whole, whole && placed.current ? (own.current?.parentElement?.scrollTop ?? null) : null)
  }, [told, inPieces, whole])

  const text = useRef(source)
  text.current = source
  useLayoutEffect(() => {
    const box = own.current?.parentElement
    if (!box || !inPieces) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const save = () => {
      if (!timer) return
      clearTimeout(timer)
      timer = undefined
      if (box.clientHeight === 0) return
      const rows = box.scrollTop > 0 ? rowsSeen(box) : []
      const row = rows.find((one) => one.top <= 0) ?? rows[0]
      if (row)
        readings.set(placeKey, {
          place: readingAt(text.current, linesSeen(row)),
          gap: row.top,
          height: box.scrollHeight,
        })
      else if (box.scrollTop <= 0) readings.delete(placeKey)
    }
    const moved = () => {
      clearTimeout(timer)
      timer = setTimeout(save, SCROLLED_MS)
    }
    box.addEventListener("scroll", moved, { passive: true })
    addEventListener("pagehide", save, true)
    return () => {
      save()
      box.removeEventListener("scroll", moved)
      removeEventListener("pagehide", save, true)
    }
  }, [inPieces, placeKey])

  const context = useMemo(() => parts && { parts, drawn }, [parts, drawn])
  return (
    <div ref={own} className="contents">
      <KeepPlace ref={keeper} own={own} text={source} drawn={drawn}>
        {context ? (
          <Pieces.Provider value={context}>
            <MarkdownBody source={source} lines />
          </Pieces.Provider>
        ) : (
          <Begun own={own} source={source} now={scrolled || aim !== null || begun.current} onReady={onReady} />
        )}
      </KeepPlace>
    </div>
  )
}

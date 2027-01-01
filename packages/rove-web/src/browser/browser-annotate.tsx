import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { type MouseEvent, type PointerEvent, type RefObject, useEffect, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { composing } from "../terminal/composer/ime.ts"
import { toast } from "../ui.ts"
import {
  ANNOTATE_BAR,
  ANNOTATE_DOCK,
  ANNOTATE_INPUT,
  ANNOTATE_LAYER,
  ANNOTATE_NOTE,
  ANNOTATE_PLACE,
} from "../ui/shell/panel.ts"
import { type Capture, type Cut, canCapture, openCapture, pngOf, snapCapture } from "./browser-capture.ts"
import { deliverToSession, sessionTarget } from "./browser-deliver.ts"
import { browserHost } from "./browser-tabs.ts"
import { captureNative } from "./desktop-browser.ts"
import type { Gap } from "./draw/desk.ts"
import { drawnCapture, isPoor, lostWords } from "./draw/raster.ts"
import { canvasOf, filmOf, trimmed } from "./markup/mark-film.ts"
import { type HearMarks, type MarkLine, nativeMarks } from "./markup/mark-line.ts"
import type { MarkLook, Mark as MarkOnPage, MarkShot, MarkTool } from "./markup/mark-page.ts"
import { linkOf } from "./preview/frame-link.ts"

const SHOT_MS = 5000
const AROUND = 96
const EDGE = 32
type Part = Cut & { readonly head: boolean; readonly foot: boolean }
const WHOLE: Part = { top: 0, bottom: 1, from: 0, to: 1, head: false, foot: false }

interface Film {
  readonly files: readonly File[]
  readonly missed: number
}

type Mark =
  | { readonly kind: "pen"; readonly d: string }
  | {
      readonly kind: "box"
      readonly x0: number
      readonly y0: number
      readonly x: number
      readonly y: number
      readonly w: number
      readonly h: number
    }
  | { readonly kind: "text"; readonly x: number; readonly y: number; readonly text: string }

const TOOLS: readonly { tool: MarkTool; icon: IconName }[] = [
  { tool: "pen", icon: "edit" },
  { tool: "box", icon: "square" },
  { tool: "text", icon: "letter-t" },
]

export function sessionHandle(model: AppModel, taskId: string) {
  return sessionTarget(model, taskId)
}

function MarkShape({ mark }: { mark: Mark }) {
  if (mark.kind === "pen") return <path d={mark.d} />
  if (mark.kind === "box") return <rect x={mark.x} y={mark.y} width={mark.w} height={mark.h} rx={2} />
  return (
    <text x={mark.x} y={mark.y} className="fill-primary stroke-none font-mono text-body font-semibold">
      {mark.text}
    </text>
  )
}

function lookOf(stage: HTMLElement | null): MarkLook {
  const probe = document.createElement("span")
  probe.className = "bg-background font-mono text-body font-semibold text-primary"
  ;(stage ?? document.body).append(probe)
  const { color, backgroundColor, fontWeight, fontSize, fontFamily } = getComputedStyle(probe)
  const look = { color, paper: backgroundColor, font: `${fontWeight} ${fontSize} ${fontFamily}` }
  probe.remove()
  return look
}

export function BrowserAnnotate({
  model,
  taskId,
  url,
  stage,
  frame,
  nativeId,
  onClose,
  onSent = onClose,
}: {
  model: AppModel
  taskId: string
  url: string
  stage: RefObject<HTMLDivElement | null>
  frame: RefObject<HTMLIFrameElement | null>
  nativeId: string | undefined
  onClose: () => void
  onSent?: (() => void) | undefined
}) {
  const [tool, setTool] = useState<MarkTool>("pen")
  const [marks, setMarks] = useState<readonly Mark[]>([])
  const [draft, setDraft] = useState<Mark | null>(null)
  const [typing, setTyping] = useState<{ x: number; y: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [live, setLive] = useState(false)
  const [onPage, setOnPage] = useState(0)
  const [stuck, setStuck] = useState(false)
  const line = useRef<MarkLine | undefined>(undefined)
  const kept = useRef<{ readonly marks: readonly MarkOnPage[]; readonly on: string }>({ marks: [], on: "" })
  const shooting = useRef<((shot: MarkShot | null) => void) | null>(null)
  const layer = useRef<SVGSVGElement>(null)
  const now = useRef({ tool, covered: false })
  const closing = useRef(onClose)
  closing.current = onClose
  now.current = { tool, covered: !live && marks.length > 0 }

  useEffect(() => {
    const hear: HearMarks = (said) => {
      if (said === "here") {
        if (now.current.covered) return
        setLive(true)
        setDraft(null)
        setTyping(null)
        line.current?.ask({ start: lookOf(stage.current), tool: now.current.tool, ...kept.current })
        if (!nativeId) frame.current?.focus()
      } else if (said === "gone") shooting.current?.(null)
      else if (said === "silent") {
        setLive(false)
        shooting.current?.(null)
        if (canCapture()) return
        toast(t("browser.marksNotHere"), "error")
        closing.current()
      } else if ("shot" in said) shooting.current?.(said.shot)
      else {
        kept.current = said
        setOnPage(said.marks.length)
      }
    }
    const made = nativeId ? nativeMarks(nativeId, hear) : linkOf(frame.current)?.mark(hear)
    line.current = made
    return () => {
      line.current = undefined
      made?.stop()
    }
  }, [nativeId, frame, stage])

  useEffect(() => {
    const el = layer.current
    if (live || !el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      setStuck(true)
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [live])

  const shoot = (which: "now" | "next" | "apart") =>
    new Promise<MarkShot | null>((resolve) => {
      const done = (shot: MarkShot | null) => {
        clearTimeout(late)
        shooting.current = null
        resolve(shot)
      }
      const late = setTimeout(done, SHOT_MS, null)
      shooting.current = done
      line.current?.ask({ shoot: which })
    })

  const at = (e: PointerEvent<SVGSVGElement> | MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    return { x: Math.round(e.clientX - box.left), y: Math.round(e.clientY - box.top) }
  }
  const down = (e: PointerEvent<SVGSVGElement>) => {
    const { x, y } = at(e)
    if (tool === "text") return
    e.currentTarget.setPointerCapture(e.pointerId)
    setDraft(tool === "pen" ? { kind: "pen", d: `M${x} ${y}` } : { kind: "box", x0: x, y0: y, x, y, w: 0, h: 0 })
  }
  const move = (e: PointerEvent<SVGSVGElement>) => {
    if (!draft) return
    const { x, y } = at(e)
    if (draft.kind === "pen") setDraft({ kind: "pen", d: `${draft.d} L${x} ${y}` })
    else if (draft.kind === "box") {
      setDraft({
        ...draft,
        x: Math.min(draft.x0, x),
        y: Math.min(draft.y0, y),
        w: Math.abs(x - draft.x0),
        h: Math.abs(y - draft.y0),
      })
    }
  }
  const up = () => {
    if (draft && (draft.kind !== "box" || (draft.w > 2 && draft.h > 2))) setMarks([...marks, draft])
    setDraft(null)
  }
  const commitText = (text: string) => {
    if (typing && text.trim()) setMarks([...marks, { kind: "text", ...typing, text: text.trim() }])
    setTyping(null)
  }

  const drawn = (box: DOMRect): Part => {
    const shapes = [...(layer.current?.children ?? [])].filter((one) => one.tagName !== "title")
    const rows = shapes.map((one) => one.getBoundingClientRect())
    if (rows.length === 0 || box.height <= 0) return WHOLE
    const top = Math.min(...rows.map((r) => r.top)) - AROUND - box.top
    const bottom = Math.max(...rows.map((r) => r.bottom)) + AROUND - box.top
    const [head, foot] = [top >= 0, bottom <= box.height]
    return { ...WHOLE, top: Math.max(0, top / box.height), bottom: Math.min(1, bottom / box.height), head, foot }
  }

  const pictures = async (el: HTMLElement): Promise<readonly File[]> => {
    if (nativeId)
      return told(
        await film(
          el,
          snapCapture(async (cut) => canvasOf(await captureNative(nativeId, "", cut))),
        ),
      )
    const link = live ? linkOf(frame.current) : undefined
    if (!link || !frame.current) return told(await film(el, await openCapture()))
    const capture = drawnCapture(link, frame.current)
    const drawn = await film(el, capture).catch((err: unknown) => {
      console.warn("The page could not be drawn", err)
      if (!canCapture()) throw err
      return null
    })
    if (canCapture() && (!drawn || isPoor(capture.gaps())))
      try {
        return told(await film(el, await openCapture()))
      } catch (err) {
        if (!drawn) throw err
      }
    return told(drawn as Film, capture.gaps())
  }

  const told = ({ files, missed }: Film, gaps: readonly Gap[] = []): readonly File[] => {
    if (missed > 0) toast(t("browser.marksMissed", { count: missed }), "error")
    if (gaps.length > 0) toast(lostWords(gaps), "error")
    return files
  }

  const film = async (el: HTMLElement, capture: Capture): Promise<Film> => {
    el.dataset.shooting = ""
    let sized = el.getBoundingClientRect()
    const ask = (which: "now" | "next" | "apart") => {
      sized = el.getBoundingClientRect()
      return shoot(which)
    }
    const round = async (strict: boolean) => {
      const film = filmOf()
      let late = 0
      const take = async (shot: MarkShot | null) => {
        if (!(await capture.settled(el.getBoundingClientRect(), shot?.seen === true && !shot.same))) {
          late++
          return false
        }
        const box = el.getBoundingClientRect()
        if (strict && Math.abs(box.width - sized.width) + Math.abs(box.height - sized.height) > 1) return null
        const cut: Part = shot?.seen ? shot : live ? WHOLE : drawn(box)
        const tall = box.height * (cut.bottom - cut.top)
        const got = await capture.grab(box, cut)
        const dense = tall > 0 ? got.height / tall : 1
        const piece = trimmed(got, Math.round(EDGE * dense), cut.head, cut.foot)
        return film.add(piece, shot?.seen ? Math.round(box.height * shot.lap * dense) : 0)
      }
      sized = el.getBoundingClientRect()
      if (live) await capture.look(sized)
      let shot = live ? await ask("now") : null
      let joined = await take(shot)
      while (joined !== null && shot && shot.left > 0) {
        shot = await ask(joined ? "next" : "apart")
        if (shot?.seen) joined = await take(shot)
      }
      return joined === null ? null : { film, missed: late + (shot ? shot.missed : live ? onPage : 0) }
    }
    try {
      for (let tries = 0; ; tries++) {
        const got = await round(tries < 2)
        if (!got) continue
        const name = (n: number) => `browser-${browserHost(url)}${n > 0 ? `-${n + 1}` : ""}.png`
        const parts = got.film.pictures()
        const all = parts.length > 0 ? parts : [await capture.grab(el.getBoundingClientRect())]
        return { files: await Promise.all(all.map((picture, n) => pngOf(picture, name(n)))), missed: got.missed }
      }
    } finally {
      line.current?.ask({ shoot: "back" })
      capture.stop()
      delete el.dataset.shooting
    }
  }

  const send = async () => {
    const el = stage.current
    if (!sessionHandle(model, taskId) || !el) {
      toast(t("browser.noEngine"), "error")
      return
    }
    setBusy(true)
    try {
      const delivered = await deliverToSession(model, taskId, { files: await pictures(el) })
      if (delivered !== "sent") {
        if (delivered === "none") toast(t("browser.noEngine"), "error")
        setBusy(false)
        return
      }
      onSent()
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "NotAllowedError")) {
        toast(t("browser.captureFailed", { error: err instanceof Error ? err.message : String(err) }), "error")
      }
      setBusy(false)
    }
  }

  const covered = !live && !nativeId
  const choose = (next: MarkTool, byPointer: boolean) => {
    setTool(next)
    line.current?.ask({ tool: next })
    if (live && byPointer && !nativeId) frame.current?.focus()
  }
  const bar = (
    <div className={ANNOTATE_BAR}>
      {TOOLS.map((entry) => (
        <Button
          key={entry.tool}
          variant={tool === entry.tool ? "iconOn" : "icon"}
          title={t(`browser.${entry.tool}`)}
          aria-label={t(`browser.${entry.tool}`)}
          aria-pressed={tool === entry.tool}
          onClick={(e) => choose(entry.tool, e.detail > 0)}
        >
          <Icon name={entry.icon} />
        </Button>
      ))}
      <Button
        variant="icon"
        disabled={(live ? onPage : marks.length) === 0}
        title={t("browser.undo")}
        aria-label={t("browser.undo")}
        onClick={() => (live ? line.current?.ask({ undo: true }) : setMarks(marks.slice(0, -1)))}
      >
        <Icon name="reply" />
      </Button>
      <Button tone="primary" onClick={() => void send()}>
        {t("browser.addToChat")}
      </Button>
      <Button variant="icon" title={t("browser.annotateDone")} aria-label={t("browser.annotateDone")} onClick={onClose}>
        <Icon name="close" />
      </Button>
    </div>
  )

  return (
    <>
      {covered && (
        // biome-ignore lint/a11y/useKeyWithClickEvents: drawing is a pointer's job; the bar's buttons take keys
        <svg
          ref={layer}
          className={ANNOTATE_LAYER}
          aria-label={t("browser.annotate")}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onClick={(e) => tool === "text" && setTyping(at(e))}
        >
          <title>{t("browser.annotate")}</title>
          {[...marks, ...(draft ? [draft] : [])].map((mark, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the index is the mark's identity
            <MarkShape key={i} mark={mark} />
          ))}
        </svg>
      )}
      {covered && typing && (
        <input
          // biome-ignore lint/a11y/noAutofocus: the click that placed it asked to type here
          autoFocus
          key={`${typing.x},${typing.y}`}
          className={ANNOTATE_INPUT}
          style={{ left: typing.x, top: typing.y - 14 }}
          aria-label={t("browser.text")}
          onBlur={(e) => commitText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !composing(e) && e.currentTarget.blur()}
        />
      )}
      {(nativeId || !busy) && (
        <div className={nativeId ? ANNOTATE_DOCK : ANNOTATE_PLACE}>
          {!busy && covered && stuck && <output className={ANNOTATE_NOTE}>{t("browser.marksNoScroll")}</output>}
          {!busy && bar}
        </div>
      )}
    </>
  )
}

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
import { openCapture } from "./browser-capture.ts"
import { deliverToSession, sessionTarget } from "./browser-deliver.ts"
import { browserHost } from "./browser-tabs.ts"
import { captureNative } from "./desktop-browser.ts"
import { type HearMarks, type MarkLine, nativeMarks } from "./markup/mark-line.ts"
import type { MarkLook, Mark as MarkOnPage, MarkShot, MarkTool } from "./markup/mark-page.ts"
import { linkOf } from "./preview/frame-link.ts"

const SHOT_MS = 5000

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
}: {
  model: AppModel
  taskId: string
  url: string
  stage: RefObject<HTMLDivElement | null>
  frame: RefObject<HTMLIFrameElement | null>
  nativeId: string | undefined
  onClose: () => void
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
      else if ("shot" in said) shooting.current?.(said.shot)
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

  const shoot = (which: "now" | "next") =>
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

  const pictures = async (el: HTMLElement): Promise<File[]> => {
    const capture = nativeId ? null : await openCapture()
    const files: File[] = []
    let late = 0
    const take = async () => {
      const name = `browser-${browserHost(url)}${files.length > 0 ? `-${files.length + 1}` : ""}.png`
      const box = el.getBoundingClientRect()
      if (capture && !(await capture.settled(box))) {
        late++
        return
      }
      files.push(await (capture ? capture.shot(box, name) : captureNative(nativeId as string, name)))
    }
    try {
      let shot = live ? await shoot("now") : null
      await take()
      while (shot && shot.left > 0) {
        shot = await shoot("next")
        if (shot?.seen) await take()
      }
      const missed = late + (shot ? shot.missed : live ? onPage : 0)
      if (missed > 0) toast(t("browser.marksMissed", { count: missed }), "error")
      return files
    } finally {
      line.current?.ask({ shoot: "back" })
      capture?.stop()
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
      onClose()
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

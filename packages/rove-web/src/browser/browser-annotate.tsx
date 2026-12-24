import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { type MouseEvent, type PointerEvent, type RefObject, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { composing } from "../terminal/composer/ime.ts"
import { toast } from "../ui.ts"
import { ANNOTATE_BAR, ANNOTATE_INPUT, ANNOTATE_LAYER } from "../ui/shell/panel.ts"
import { captureBackdropWithMarks, captureElement } from "./browser-capture.ts"
import { deliverToSession, sessionTarget } from "./browser-deliver.ts"
import { browserHost } from "./browser-tabs.ts"

type Tool = "pen" | "box" | "text"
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

const TOOLS: readonly { tool: Tool; icon: IconName }[] = [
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

export function BrowserAnnotate({
  model,
  taskId,
  url,
  target,
  backdrop,
  onClose,
}: {
  model: AppModel
  taskId: string
  url: string
  target: RefObject<HTMLDivElement | null>
  backdrop?: string
  onClose: () => void
}) {
  const [tool, setTool] = useState<Tool>("pen")
  const [marks, setMarks] = useState<readonly Mark[]>([])
  const [draft, setDraft] = useState<Mark | null>(null)
  const [typing, setTyping] = useState<{ x: number; y: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const svgRef = useRef<SVGSVGElement>(null)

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

  const send = async () => {
    const handle = sessionHandle(model, taskId)
    const el = target.current
    if (!handle || !el) {
      toast(t("browser.noEngine"), "error")
      return
    }
    setBusy(true)
    try {
      const fileName = `browser-${browserHost(url)}.png`
      const file = backdrop
        ? await captureBackdropWithMarks(backdrop, svgRef.current, fileName)
        : await captureElement(el, fileName)
      const delivered = await deliverToSession(model, taskId, { files: [file] })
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

  return (
    <>
      {backdrop && <img src={backdrop} alt="" className="size-full object-contain" />}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: drawing is a pointer's job; the bar's buttons take keys */}
      <svg
        ref={svgRef}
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
      {typing && (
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
      {!busy && (
        <div className={ANNOTATE_BAR}>
          {TOOLS.map((entry) => (
            <Button
              key={entry.tool}
              variant={tool === entry.tool ? "iconOn" : "icon"}
              title={t(`browser.${entry.tool}`)}
              aria-label={t(`browser.${entry.tool}`)}
              aria-pressed={tool === entry.tool}
              onClick={() => setTool(entry.tool)}
            >
              <Icon name={entry.icon} />
            </Button>
          ))}
          <Button
            variant="icon"
            disabled={marks.length === 0}
            title={t("browser.undo")}
            aria-label={t("browser.undo")}
            onClick={() => setMarks(marks.slice(0, -1))}
          >
            <Icon name="reply" />
          </Button>
          <Button tone="primary" onClick={() => void send()}>
            {t("browser.addToChat")}
          </Button>
          <Button
            variant="icon"
            title={t("browser.annotateDone")}
            aria-label={t("browser.annotateDone")}
            onClick={onClose}
          >
            <Icon name="close" />
          </Button>
        </div>
      )}
    </>
  )
}

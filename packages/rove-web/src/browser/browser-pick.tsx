import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type RefObject, useEffect, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { toast } from "../ui.ts"
import { canCapture, captureBox, pngOf } from "./browser-capture.ts"
import { deliverToSession, sessionTarget } from "./browser-deliver.ts"
import { CANCEL_PICK_SOURCE, PICK_SOURCE, type PickedElement, formatPick, paddedRect } from "./browser-pick-page.ts"
import { browserHost } from "./browser-tabs.ts"
import { captureNative, desktopBrowser } from "./desktop-browser.ts"
import { drawnCapture, isPoor, lostWords } from "./draw/raster.ts"
import { type FrameLink, linkOf } from "./preview/frame-link.ts"

type Picked = { readonly picked: PickedElement | null; readonly file?: File }

async function pickNative(id: string, name: string, onCancel: (fn: () => void) => void): Promise<Picked> {
  const bridge = desktopBrowser()
  if (!bridge) return { picked: null }
  onCancel(() => void bridge.evaluate(id, CANCEL_PICK_SOURCE).catch(() => {}))
  const picked = (await bridge.evaluate(id, PICK_SOURCE, true)) as PickedElement | null
  if (!picked) return { picked }
  return { picked, file: await captureNative(id, name, paddedRect(picked.rect, picked.viewport)) }
}

async function pickFrame(
  frame: HTMLIFrameElement,
  link: FrameLink,
  url: string,
  name: string,
  onCancel: (fn: () => void) => void,
) {
  onCancel(link.cancelPick)
  frame.contentWindow?.focus()
  const picked = await link.pick()
  if (!picked) return { picked }
  const result = { ...picked, url }
  const box = frame.getBoundingClientRect()
  const r = paddedRect(picked.rect, picked.viewport)
  const cut = {
    top: r.y / box.height,
    bottom: (r.y + r.height) / box.height,
    from: r.x / box.width,
    to: (r.x + r.width) / box.width,
  }
  const capture = drawnCapture(link, frame)
  const drawn = await Promise.resolve(capture.grab(box, cut)).catch(() => null)
  const file = drawn && (await pngOf(drawn, name))
  if (file && !(canCapture() && isPoor(capture.gaps()))) {
    if (capture.gaps().length > 0) toast(lostWords(capture.gaps()), "error")
    return { picked: result, file }
  }
  if (!canCapture()) return { picked: result }
  try {
    return {
      picked: result,
      file: await captureBox({ left: box.left + r.x, top: box.top + r.y, width: r.width, height: r.height }, name),
    }
  } catch (err) {
    if (file) {
      toast(lostWords(capture.gaps()), "error")
      return { picked: result, file }
    }
    if (err instanceof DOMException && err.name === "NotAllowedError") return { picked: result }
    throw err
  }
}

export function PickButton({
  model,
  taskId,
  url,
  nativeId,
  frame,
  framed,
  shown = true,
}: {
  model: AppModel
  taskId: string
  url: string
  nativeId: string | undefined
  frame: RefObject<HTMLIFrameElement | null>
  framed: boolean
  shown?: boolean
}) {
  const [picking, setPicking] = useState(false)
  const cancel = useRef<(() => void) | null>(null)
  useEffect(() => () => cancel.current?.(), [])
  useEffect(() => {
    if (!shown) cancel.current?.()
  }, [shown])
  useEffect(() => {
    void url
    cancel.current?.()
  }, [url])
  const native = nativeId !== undefined && typeof desktopBrowser()?.evaluate === "function"
  const label = picking ? t("browser.pickDone") : t("browser.pick")

  const start = async () => {
    if (picking) {
      cancel.current?.()
      return
    }
    const target = sessionTarget(model, taskId)
    if (!target) {
      toast(t("browser.noEngine"), "error")
      return
    }
    const link = linkOf(frame.current)
    if (!native && !link?.canPick()) {
      toast(t("browser.pickCrossOrigin"), "error")
      return
    }
    setPicking(true)
    try {
      const name = `element-${browserHost(url)}.png`
      const onCancel = (fn: () => void) => {
        cancel.current = fn
      }
      const { picked, file } =
        native && nativeId
          ? await pickNative(nativeId, name, onCancel)
          : await pickFrame(frame.current as HTMLIFrameElement, link as FrameLink, url, name, onCancel)
      if (!picked) return
      const delivered = await deliverToSession(model, taskId, {
        text: formatPick(picked),
        files: file ? [file] : undefined,
      })
      if (delivered === "none") toast(t("browser.noEngine"), "error")
    } catch (err) {
      toast(t("browser.captureFailed", { error: err instanceof Error ? err.message : String(err) }), "error")
    } finally {
      cancel.current = null
      setPicking(false)
    }
  }

  return (
    <Button
      variant={picking ? "iconOn" : "icon"}
      disabled={!framed}
      title={native || picking ? label : `${label} · ${t("browser.pickSameOriginOnly")}`}
      aria-label={label}
      aria-pressed={picking}
      onClick={() => void start()}
    >
      <Icon name="pointer" narrow="md" />
    </Button>
  )
}

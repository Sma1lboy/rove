import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type RefObject, useEffect, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { toast } from "../ui.ts"
import { canCapture, captureBox } from "./browser-capture.ts"
import { deliverToSession, sessionTarget } from "./browser-deliver.ts"
import {
  CANCEL_PICK_SOURCE,
  PICK_SOURCE,
  type PickedElement,
  formatPick,
  paddedRect,
  pickInPage,
  reactOf,
  selectorOf,
} from "./browser-pick-page.ts"
import { browserHost } from "./browser-tabs.ts"
import { desktopBrowser } from "./desktop-browser.ts"

type Picked = { readonly picked: PickedElement | null; readonly file?: File }

async function pickNative(id: string, name: string, onCancel: (fn: () => void) => void): Promise<Picked> {
  const bridge = desktopBrowser()
  if (!bridge) return { picked: null }
  onCancel(() => void bridge.evaluate(id, CANCEL_PICK_SOURCE).catch(() => {}))
  const picked = (await bridge.evaluate(id, PICK_SOURCE, true)) as PickedElement | null
  if (!picked) return { picked }
  const base64 = await bridge.capture(id, paddedRect(picked.rect, picked.viewport))
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  return { picked, file: new File([bytes], name, { type: "image/png" }) }
}

async function pickFrame(frame: HTMLIFrameElement, url: string, name: string, onCancel: (fn: () => void) => void) {
  const win = frame.contentWindow
  if (!win) return { picked: null }
  onCancel(() => (win as unknown as { __rovePick?: { cancel(): void } }).__rovePick?.cancel())
  win.focus()
  const picked = await pickInPage(win, selectorOf, reactOf)
  if (!picked) return { picked }
  const result = { ...picked, url }
  if (!canCapture()) return { picked: result }
  const box = frame.getBoundingClientRect()
  const r = paddedRect(picked.rect, picked.viewport)
  try {
    return {
      picked: result,
      file: await captureBox({ left: box.left + r.x, top: box.top + r.y, width: r.width, height: r.height }, name),
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === "NotAllowedError") return { picked: result }
    throw err
  }
}

function sameOrigin(frame: HTMLIFrameElement | null): boolean {
  try {
    return Boolean(frame?.contentWindow?.document)
  } catch {
    return false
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
    if (!native && !sameOrigin(frame.current)) {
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
          : await pickFrame(frame.current as HTMLIFrameElement, url, name, onCancel)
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

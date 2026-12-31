import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { ResizeGrip, gapAfter } from "@sma1lboy/rove-ui/resize-grip.tsx"
import { type ReactNode, useLayoutEffect, useRef, useState } from "react"
import { t, useLocale } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { openSpace } from "../../shell/layout.ts"
import { useStore } from "../../store.ts"
import { dragLayout, slideLayout } from "../../ui.ts"
import {
  PIN_BAR,
  PIN_BOX,
  PIN_DOCK,
  PIN_GAP_PX,
  PIN_NAME,
  PIN_REST_PX,
  PIN_SHUT,
  PIN_SLIDE,
} from "../../ui/pages/spaces.ts"
import { SpaceIcon } from "../space-icon.tsx"
import { spacesOf } from "../space-list.ts"
import { type Pin, pins, setPin, showPin } from "./pins.ts"

const LEAST_PX = 160

export function PinnedDock({ model, session }: { model: AppModel; session: string }) {
  const pin = useStore(pins)[session]
  const info = useStore(spacesOf(model.client))?.find(({ space }) => space === pin?.space)
  if (!pin || !info) return null
  return <Dock key={session} session={session} pin={pin} title={info.title} icon={<SpaceIcon icon={info.icon} />} />
}

function Dock({ session, pin, title, icon }: { session: string; pin: Pin; title: string; icon: ReactNode }) {
  useLocale()
  const box = useRef<HTMLDivElement>(null)
  const from = useRef(0)
  const at = useRef(0)
  const [dragged, setDragged] = useState<number | null>(null)
  const open = !pin.folded
  useLayoutEffect(() => {
    if (open) showPin(session)
    return () => showPin(null)
  }, [open, session])
  useLayoutEffect(() => () => dragLayout(false), [])

  const measured = () => Math.round(box.current?.getBoundingClientRect().height ?? 0)
  const clamp = (px: number) => {
    const room = (box.current?.closest("main")?.clientHeight ?? 0) - PIN_REST_PX
    return Math.round(Math.max(LEAST_PX, Math.min(px, room)))
  }
  const save = (height: number | undefined) => setPin(session, { space: pin.space, ...(height ? { height } : {}) })
  const fold = () => {
    slideLayout()
    const { folded: _, ...rest } = pin
    setPin(session, open ? { ...rest, folded: true } : rest)
  }
  const height = dragged ?? pin.height
  return (
    <section className={PIN_DOCK} aria-label={title} data-pinned-space={pin.space}>
      <div className={PIN_BAR}>
        <Button variant="row" className={PIN_NAME} aria-expanded={open} onClick={fold}>
          <Chevron right={!open} />
          {icon}
          <span className="truncate">{title}</span>
        </Button>
        <Button
          variant="icon"
          title={t("spaces.pin.page", { title })}
          aria-label={t("spaces.pin.page", { title })}
          onClick={() => openSpace(pin.space, session)}
        >
          <Icon name="expand" />
        </Button>
        <Button
          variant="icon"
          title={t("spaces.pin.remove", { title })}
          aria-label={t("spaces.pin.remove", { title })}
          onClick={() => {
            slideLayout()
            setPin(session, null)
          }}
        >
          <Icon name="close" />
        </Button>
      </div>
      <div
        ref={box}
        className={`${PIN_BOX} ${dragged === null ? PIN_SLIDE : ""} ${open ? "" : PIN_SHUT}`}
        style={open && height ? { height } : undefined}
      />
      {open && (
        <ResizeGrip
          edge="bottom"
          style={gapAfter(PIN_GAP_PX)}
          title={t("spaces.pin.resize")}
          aria-valuenow={height}
          aria-valuemin={LEAST_PX}
          onResizeStart={() => {
            at.current = from.current = measured()
            setDragged(at.current)
            dragLayout(true)
          }}
          onResize={(moved) => {
            at.current = clamp(from.current + moved)
            setDragged(at.current)
          }}
          onResizeEnd={(how) => {
            if (how === "press") return
            if (how === "drop") save(at.current)
            setDragged(null)
            dragLayout(false)
          }}
          onNudge={(moved) => {
            slideLayout()
            save(clamp(measured() + moved))
          }}
          onDoubleClick={() => {
            slideLayout()
            save(undefined)
          }}
        />
      )}
    </section>
  )
}

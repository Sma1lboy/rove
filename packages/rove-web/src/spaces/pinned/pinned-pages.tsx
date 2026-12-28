import { useMemo } from "react"
import { pageKeys } from "../../keys/page-keys.ts"
import type { AppModel } from "../../model.ts"
import { useStore } from "../../store.ts"
import { layoutMoving } from "../../ui.ts"
import { PIN_LAYER, PIN_PAGE } from "../../ui/pages/spaces.ts"
import { OpenSpace } from "../open-space.tsx"
import { spacesOf } from "../space-list.ts"
import { openPins, pins, shownPin } from "./pins.ts"

export function PinnedPages({ model }: { model: AppModel }) {
  const all = useStore(pins)
  const open = useStore(openPins)
  const shown = useStore(shownPin)
  const spaces = useStore(spacesOf(model.client))
  const dragging = useStore(layoutMoving) === "drag"
  const keys = useMemo(() => pageKeys(model), [model])
  return [...open].sort().map((session) => {
    const info = spaces?.find(({ space }) => space === all[session]?.space)
    if (!info) return null
    const seen = session === shown
    return (
      <div
        key={`${session} ${info.space}`}
        className={`${PIN_LAYER} ${seen ? "" : "invisible"} ${seen && !dragging ? "" : "pointer-events-none"}`}
        inert={!seen}
        data-pinned-page={session}
      >
        <div className={PIN_PAGE}>
          <OpenSpace
            client={model.client}
            info={info}
            session={session}
            keys={keys}
            inset
            onSession={(id) => model.select(id)}
          />
        </div>
      </div>
    )
  })
}

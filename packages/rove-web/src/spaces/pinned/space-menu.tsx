import type { SpaceInfo } from "@sma1lboy/rove-mod-sdk/contract"
import { t } from "../../i18n/index.ts"
import { everyRow } from "../../lib/every-row.ts"
import type { AppModel } from "../../model.ts"
import { railHideItem } from "../../rail/rail-hidden.ts"
import { enterWorkspace, isNarrow, openSpace } from "../../shell/layout.ts"
import { type MenuItem, dialog, page, toast } from "../../ui.ts"
import { goesAboveChat, inSidebar } from "./pin-menu.ts"
import { pins, setPin } from "./pins.ts"
import { SessionPick } from "./session-pick.tsx"

function showIn(model: AppModel, space: string, session: string): void {
  const phone = isNarrow()
  if (!phone && pins.get()[session]?.space !== space) setPin(session, { space })
  page.set(null)
  model.select(session)
  enterWorkspace()
  if (phone) window.setTimeout(() => openSpace(space, session))
}

function pickSession(model: AppModel, { space, title }: SpaceInfo): void {
  const rows = everyRow(model).filter(
    (task) => !task.archived && !task.deleting && !task.routine && !task.machine?.stale,
  )
  if (rows.length === 0) {
    toast(t("spaces.pin.noSession"), "error")
    return
  }
  const ask = t(isNarrow() ? "spaces.pin.pickOpen" : "spaces.pin.pick", { title })
  dialog.set(<SessionPick model={model} title={ask} rows={rows} onPick={(id) => showIn(model, space, id)} />)
}

export function spaceMenu(model: AppModel, info: SpaceInfo): MenuItem[] {
  const label = t(isNarrow() ? "spaces.pin.openIn" : "spaces.pin.to")
  return [
    ...(goesAboveChat(info) ? [{ label, section: "open", run: () => pickSession(model, info) }] : []),
    ...(inSidebar(info) ? [railHideItem(`space:${info.space}`, info.title)] : []),
  ]
}

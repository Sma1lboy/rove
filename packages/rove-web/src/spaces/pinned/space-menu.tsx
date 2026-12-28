import type { SpaceInfo } from "@sma1lboy/rove-mod-sdk/contract"
import { sessionLabels } from "../../bots/bot-group-handoff-pick.ts"
import { t } from "../../i18n/index.ts"
import { everyRow } from "../../lib/every-row.ts"
import type { AppModel } from "../../model.ts"
import { railHideItem } from "../../rail/rail-hidden.ts"
import { projectName } from "../../rail/rail.ts"
import { enterWorkspace, isNarrow, openSpace } from "../../shell/layout.ts"
import { type MenuItem, dialog, page, toast } from "../../ui.ts"
import { ChoiceDialog } from "../../ui/controls/dialogs.tsx"
import { canPin } from "./pin-menu.ts"
import { pins, setPin } from "./pins.ts"

function sessionsByUse(model: AppModel) {
  const visits = model.visits.get().map(({ taskId }) => taskId)
  const used = (id: string) => (visits.includes(id) ? visits.indexOf(id) : visits.length)
  return everyRow(model)
    .filter((task) => !task.archived && !task.deleting && !task.routine && !task.machine?.stale)
    .sort((a, b) => used(a.id) - used(b.id))
}

function showIn(model: AppModel, space: string, session: string): void {
  const phone = isNarrow()
  if (!phone && pins.get()[session]?.space !== space) setPin(session, { space })
  page.set(null)
  model.select(session)
  enterWorkspace()
  if (phone) window.setTimeout(() => openSpace(space, session))
}

function pickSession(model: AppModel, { space, title }: SpaceInfo): void {
  const rows = sessionsByUse(model)
  if (rows.length === 0) {
    toast(t("spaces.pin.noSession"), "error")
    return
  }
  const names = sessionLabels(
    rows.map((task) => ({ id: task.id, title: task.label, branch: task.branch, place: projectName(task) })),
  )
  dialog.set(
    <ChoiceDialog
      title={t(isNarrow() ? "spaces.pin.pickOpen" : "spaces.pin.pick", { title })}
      choices={rows.map(({ id }) => ({ value: id, label: names.get(id) ?? id }))}
      onPick={async (id) => showIn(model, space, id)}
    />,
  )
}

export function spaceMenu(model: AppModel, info: SpaceInfo): MenuItem[] {
  const hide = railHideItem(`space:${info.space}`, info.title)
  if (!isNarrow() && !canPin()) return [hide]
  const label = t(isNarrow() ? "spaces.pin.openIn" : "spaces.pin.to")
  return [{ label, section: "open", run: () => pickSession(model, info) }, hide]
}

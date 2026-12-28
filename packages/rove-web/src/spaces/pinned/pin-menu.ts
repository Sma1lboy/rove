import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { isNarrow, openSpace } from "../../shell/layout.ts"
import { type MenuItem, slideLayout } from "../../ui.ts"
import { knownSpaces } from "../space-list.ts"
import { pins, setPin } from "./pins.ts"

export const canPin = (): boolean => CSS.supports("anchor-name", "--a")

export function pinItems(model: AppModel, task: TaskRow): MenuItem[] {
  const spaces = knownSpaces(model.client)
  const phone = isNarrow()
  if (spaces.length === 0 || task.archived || !(phone || canPin())) return []
  const pinned = pins.get()[task.id]?.space
  return spaces.map(({ space, title }) => {
    if (phone) return { label: t("spaces.pin.open", { title }), run: () => openSpace(space, task.id) }
    const on = space === pinned
    return {
      label: t(on ? "spaces.pin.remove" : "spaces.pin.add", { title }),
      run: () => {
        slideLayout()
        setPin(task.id, on ? null : { space })
        if (!on) model.select(task.id)
      },
    }
  })
}

export function pinMenu(model: AppModel, task: TaskRow): MenuItem | null {
  const items = pinItems(model, task)
  const [only] = items
  if (!only) return null
  const item = items.length === 1 ? only : { label: t("spaces.pin.menu"), children: items }
  return { ...item, section: "edit", rare: true }
}

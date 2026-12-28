import type { SpaceInfo } from "@sma1lboy/rove-mod-sdk/contract"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { isNarrow, openSpace } from "../../shell/layout.ts"
import { type MenuItem, slideLayout } from "../../ui.ts"
import { knownSpaces } from "../space-list.ts"
import { pins, setPin } from "./pins.ts"

const canPin = (): boolean => CSS.supports("anchor-name", "--a")

export function pinMenu(model: AppModel, task: TaskRow): MenuItem | null {
  const spaces = knownSpaces(model.client)
  const phone = isNarrow()
  if (spaces.length === 0 || task.archived || !(phone || canPin())) return null
  const pinned = pins.get()[task.id]?.space
  const pick = ({ space, title }: SpaceInfo): Pick<MenuItem, "label" | "run"> => {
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
  }
  const [only] = spaces
  const rare = { section: "edit", rare: true }
  if (spaces.length === 1 && only) return { ...pick(only), ...rare }
  const children = spaces.map((info) => ({ ...pick(info), label: info.title, checked: info.space === pinned }))
  return { label: t("spaces.pin.menu"), children, ...rare }
}

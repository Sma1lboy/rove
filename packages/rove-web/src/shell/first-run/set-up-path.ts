import { wording } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { dialog, settingsAt } from "../../ui.ts"
import { openSettings } from "../open-actions.ts"

const leave = () => {
  if (!settingsAt.get() && !dialog.get()) wording.set(null)
}
settingsAt.subscribe(leave)
dialog.subscribe(leave)

export function setUpAgent(model: AppModel): void {
  openSettings(model, "engines")
  wording.set("setUp")
}

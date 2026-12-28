import { t } from "../i18n/index.ts"
import { prefList } from "../lib/kept/pref-list.ts"
import { type MenuItem, dismissToastsAbout, toast } from "../ui.ts"

const hidden = prefList("railHidden")
export const railHidden = hidden.store

const about = (id: string): string => `hidden ${id}`

export function showInRail(id: string): void {
  hidden.save(railHidden.get().filter((one) => one !== id))
  dismissToastsAbout(about(id))
}

function hideFromRail(id: string, title: string): void {
  hidden.save([...railHidden.get().filter((one) => one !== id), id])
  const undo = { label: t("rail.hidden.undo"), run: () => showInRail(id) }
  toast(t("rail.hidden.done", { title }), "info", undo, undefined, about(id))
}

export const railHideItem = (id: string, title: string): MenuItem =>
  railHidden.get().includes(id)
    ? { label: t("rail.hidden.show"), section: "rail", run: () => showInRail(id) }
    : { label: t("rail.hidden.hide"), section: "rail", run: () => hideFromRail(id, title) }

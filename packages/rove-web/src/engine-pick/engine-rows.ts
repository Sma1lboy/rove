import { t } from "../i18n/index.ts"
import { SHELL } from "../new-session/new-session-shell.ts"
import type { PanelEngine, PickerEngine } from "./engine-set.ts"

export function panelRows(engines: readonly PickerEngine[], missing?: ReadonlySet<string>): readonly PanelEngine[] {
  return engines.map((e): PanelEngine => {
    if (e.id === SHELL) return { ...e, bare: true }
    if (missing?.has(e.id)) return { ...e, gone: true, note: t("enginePick.missing") }
    if (!missing && e.installed === false) return { ...e, note: t("enginePick.missing") }
    if (!missing && e.ready === false) return { ...e, note: t("newSession.engineSignIn") }
    return e
  })
}

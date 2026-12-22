import { itemStateKey } from "@sma1lboy/rove-client/lib/inbox.ts"
import { CATALOGS, type LocaleId } from "@sma1lboy/rove-core/i18n/catalog.ts"
import { lookup } from "@sma1lboy/rove-core/i18n/lookup.ts"
import { PREF_DEFS } from "./prefs-defs.ts"

export function alertPrefs(readState: () => Record<string, unknown>) {
  return {
    crossTask: () => PREF_DEFS.crossTask.read(readState()) === true,
    finishedAlerts: () => PREF_DEFS.finishedAlerts.read(readState()) === true,
    stateWord: (state: string) => {
      const locale = PREF_DEFS.locale.read(readState()) as LocaleId
      const word = lookup(CATALOGS[locale], itemStateKey(state)) ?? ""
      return word.charAt(0).toUpperCase() + word.slice(1)
    },
  }
}

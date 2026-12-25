import { localAddress } from "../../browser/browser-url.ts"
import { t } from "../../i18n/index.ts"
import { openActiveBrowser } from "../../panels/panel-state.ts"
import { isNarrow } from "../../shell/layout.ts"
import { toast } from "../../ui.ts"

export function openTerminalLink(uri: string): void {
  if (isNarrow()) {
    if (!URL.canParse(uri)) return void toast(t("browser.invalid"), "error")
    if (localAddress(uri) !== null && openActiveBrowser(uri)) return
  }
  window.open(uri, "_blank", "noopener")
}

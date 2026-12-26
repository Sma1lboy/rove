import { t } from "../i18n/index.ts"
import { toast } from "../ui.ts"

export async function copy(text: string | null | undefined, what: string): Promise<void> {
  if (!text) {
    toast(t("menu.nothingToCopy", { what }), "error")
    return
  }
  try {
    await navigator.clipboard.writeText(text)
    toast(t("menu.copied", { text }))
  } catch {
    toast(t("menu.copyFailed"), "error")
  }
}

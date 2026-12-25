import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { t, useLocale } from "../../i18n/index.ts"
import { useStore } from "../../store.ts"
import { termNotice } from "../../ui/shell/shell.ts"
import { heldKeys } from "./keys-out.ts"

export function KeysHeld({ stream }: { readonly stream: string }) {
  useLocale()
  const held = useStore(heldKeys)[stream]
  if (!held) return null
  return (
    <div className={termNotice(false)} data-keys-held="">
      <span>{t("workspace.keysHeld", { keys: held.text })}</span>
      <Button variant="link" hit="tight" onClick={held.send}>
        {t("workspace.keysSend")}
      </Button>
      <Button variant="link" hit="tight" onClick={held.drop}>
        {t("workspace.keysDrop")}
      </Button>
    </div>
  )
}

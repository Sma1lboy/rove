import { useState } from "react"
import { PAIR_HASH, forgetComputer, isCurrent, openComputer, savedComputers } from "./computers.ts"
import { DialogShell } from "./dialogs.tsx"
import { t, useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { relayed } from "./relay-transport.ts"
import { useStore } from "./store.ts"
import { dialog } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { DIALOG_BODY } from "./ui/overlay.ts"
import { COMPUTER_LIST, COMPUTER_NAME, COMPUTER_NOTE, COMPUTER_ROW } from "./ui/pairing.ts"
import { ACTIONS } from "./ui/text.ts"

export function openComputers(model: AppModel): void {
  dialog.set(<ComputersDialog model={model} />)
}

function reloadTo(hash: string): void {
  window.location.hash = hash
  window.location.reload()
}

function ComputersDialog({ model }: { model: AppModel }) {
  useLocale()
  const hello = useStore(model.client.conn).hello
  const [list, setList] = useState(savedComputers)
  const here = hello?.name ?? hello?.host ?? t("rail.computer")
  const pair = () => {
    if (relayed) reloadTo(PAIR_HASH)
    else if (hello?.relay) window.open(`${hello.relay}/${PAIR_HASH}`, "_blank", "noopener")
  }
  return (
    <DialogShell title={t("pairing.computers")}>
      <div className={DIALOG_BODY}>
        {relayed ? (
          <ul className={COMPUTER_LIST}>
            {list.map((c) => (
              <li key={`${c.server} ${c.code}`} className={COMPUTER_ROW}>
                <span className={COMPUTER_NAME}>{c.name ?? new URL(c.server).host}</span>
                {isCurrent(c) ? (
                  <span className={COMPUTER_NOTE}>{t("pairing.current")}</span>
                ) : (
                  <Button
                    onClick={() => {
                      openComputer(c)
                      reloadTo("")
                    }}
                  >
                    {t("pairing.open")}
                  </Button>
                )}
                <Button
                  onClick={() => {
                    const current = isCurrent(c)
                    forgetComputer(c)
                    if (current) reloadTo(PAIR_HASH)
                    else setList(savedComputers())
                  }}
                >
                  {t("pairing.forget")}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p>{t("pairing.localBody", { computer: here })}</p>
        )}
        <div className={ACTIONS}>
          <Button variant="filled" onClick={pair}>
            {t("pairing.pairAnother")}
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}

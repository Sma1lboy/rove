import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { CONNECTORS, type ConnectorId, readConnectors } from "../connectors/connectors-status.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { openConnectors } from "../shell/layout.ts"
import { closeDialog, dialog } from "../ui.ts"
import { DialogShell } from "../ui/controls/dialogs.tsx"

const INSTALL_KEY = "rove.web.installDay"
const SHOWN_KEY = "rove.web.connectNudge.shown"
const ENDED = "ended"

let asked = false

const today = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const write = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value)
  } catch {}
}

export function markInstallDay(): void {
  if (read(INSTALL_KEY) === null) write(INSTALL_KEY, today())
}

export async function maybeNudgeConnectors(model: AppModel): Promise<void> {
  const installed = read(INSTALL_KEY)
  const shown = read(SHOWN_KEY)
  const day = today()
  if (asked || shown === ENDED || (shown !== null && shown >= day) || installed === null || installed >= day) return
  asked = true
  const state = await readConnectors(model)
  const missing = CONNECTORS.filter((id) => state[id] === false)
  if (missing.length === 0) {
    if (CONNECTORS.some((id) => state[id] === true)) write(SHOWN_KEY, ENDED)
    return
  }
  if (dialog.get() !== null) return
  write(SHOWN_KEY, day)
  dialog.set(<ConnectNudge missing={missing} />)
}

function ConnectNudge({ missing }: { missing: readonly ConnectorId[] }) {
  return (
    <DialogShell title={t("connectNudge.title")}>
      <div className={DIALOG_BODY} data-field="connect-nudge">
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {missing.map((id) => (
            <li key={id} className="flex min-h-7 items-center gap-2" data-connector={id}>
              <Button className="w-full" onClick={() => openConnectors(id)}>
                {t(`firstRun.${id}`)}
              </Button>
            </li>
          ))}
        </ul>
        <div className={ACTIONS}>
          <Button
            onClick={() => {
              write(SHOWN_KEY, ENDED)
              closeDialog()
            }}
          >
            {t("connectNudge.never")}
          </Button>
          <Button tone="primary" autoFocus onClick={closeDialog}>
            {t("connectNudge.later")}
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}

import { CONNECTORS, type ConnectorId, readConnectors } from "./connectors-status.ts"
import { DialogShell } from "./dialogs.tsx"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { openConnectors } from "./settings-view.tsx"
import { closeDialog, dialog } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { DIALOG_BODY } from "./ui/overlay.ts"
import { ACTIONS } from "./ui/text.ts"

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
  dialog.set(<ConnectNudge model={model} missing={missing} />)
}

function ConnectNudge({ model, missing }: { model: AppModel; missing: readonly ConnectorId[] }) {
  return (
    <DialogShell title={t("connectNudge.title")}>
      <div className={DIALOG_BODY} data-field="connect-nudge">
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {missing.map((id) => (
            <li key={id} className="flex min-h-7 items-center gap-2" data-connector={id}>
              <span className="min-w-0 flex-1 text-ink">{t(`firstRun.${id}`)}</span>
              <Button variant="action" onClick={() => openConnectors(model, id)}>
                {t("firstRun.connect")}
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
          <Button variant="filled" autoFocus onClick={closeDialog}>
            {t("connectNudge.later")}
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}

import type { ReleaseNotesRangeItem } from "@sma1lboy/rove-core/version.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { t } from "../i18n/index.ts"
import { prefsStore } from "../settings/prefs.ts"
import { openPage } from "../shell/layout.ts"
import { closeDialog, dialog } from "../ui.ts"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { UPDATE_SKIP } from "../ui/pages/update.ts"
import { ReleaseNotes } from "./release-notes.tsx"
import { NotesRange, updateAutoRun, updateState } from "./update-view.tsx"

const SKIP_KEY = "rove.web.update.skipped"
const ASKED_AT_KEY = "rove.web.update.askedAt"
export const ASK_GAP_MS = 5 * 60 * 60 * 1000

export function versionToAsk(o: {
  readonly latest: string | null
  readonly notify: boolean
  readonly skipped: string | null
  readonly askedAt: number | null
  readonly now: number
}): string | null {
  if (!o.latest || !o.notify || o.latest === o.skipped) return null
  return o.askedAt !== null && o.now - o.askedAt < ASK_GAP_MS ? null : o.latest
}

export function maybeAskToUpdate(): void {
  const state = updateState.get()
  const latest = versionToAsk({
    latest: state?.info?.hasUpdate ? state.info.latest : null,
    notify: prefsStore.get().prefs.updateNotify,
    skipped: localStorage.getItem(SKIP_KEY),
    askedAt: Number(localStorage.getItem(ASKED_AT_KEY)) || null,
    now: Date.now(),
  })
  if (!latest || dialog.get() !== null) return
  localStorage.setItem(ASKED_AT_KEY, String(Date.now()))
  dialog.set(<UpdatePrompt current={state?.current ?? ""} latest={latest} notes={state?.notes ?? []} />)
}

function UpdatePrompt(props: { current: string; latest: string; notes: readonly ReleaseNotesRangeItem[] }) {
  const [only] = props.notes
  return (
    <DialogShell title={t("updatePrompt.title", { version: props.latest })} wide={props.notes.length > 0}>
      <div className={DIALOG_BODY}>
        <p className="text-muted-foreground">{t("updatePrompt.body", { current: props.current })}</p>
        {props.notes.length === 1 && only ? <ReleaseNotes body={only.body} /> : <NotesRange notes={props.notes} />}
        <div className={ACTIONS}>
          <Button
            variant="link"
            className={UPDATE_SKIP}
            onClick={() => {
              localStorage.setItem(SKIP_KEY, props.latest)
              closeDialog()
            }}
          >
            {t("updatePrompt.skip")}
          </Button>
          <Button onClick={closeDialog}>{t("updatePrompt.later")}</Button>
          <Button
            tone="primary"
            // biome-ignore lint/a11y/noAutofocus: the dialog's primary action takes Enter, as every dialog here
            autoFocus
            onClick={() => {
              closeDialog()
              updateAutoRun.set(true)
              openPage("update")
            }}
          >
            {t("updatePrompt.yes")}
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}

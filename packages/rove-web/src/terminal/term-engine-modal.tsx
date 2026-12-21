import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { setPref } from "../settings/prefs.ts"
import { closeDialog } from "../ui.ts"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import {
  TERM_MODAL_BAR_HIGH,
  TERM_MODAL_BAR_LOW,
  TERM_MODAL_BAR_MID,
  TERM_MODAL_BAR_TINY,
  TERM_MODAL_CARD,
  TERM_MODAL_CARD_NEW,
  TERM_MODAL_FOOT,
  TERM_MODAL_GRID,
  TERM_MODAL_HEAD,
  TERM_MODAL_LABEL,
  TERM_MODAL_LINE,
  TERM_MODAL_LINE_DIM,
  TERM_MODAL_METER,
  TERM_MODAL_PROMPT,
  TERM_MODAL_SCREEN,
  TERM_MODAL_TAG,
  TERM_MODAL_TAG_NEW,
} from "../ui/pages/term-engine-modal.ts"

const OLD_LOAD_BARS = [
  { id: "o1", cls: TERM_MODAL_BAR_MID },
  { id: "o2", cls: TERM_MODAL_BAR_HIGH },
  { id: "o3", cls: TERM_MODAL_BAR_HIGH },
  { id: "o4", cls: TERM_MODAL_BAR_MID },
  { id: "o5", cls: TERM_MODAL_BAR_HIGH },
  { id: "o6", cls: TERM_MODAL_BAR_HIGH },
  { id: "o7", cls: TERM_MODAL_BAR_MID },
  { id: "o8", cls: TERM_MODAL_BAR_HIGH },
] as const

const NEW_LOAD_BARS = [
  { id: "n1", cls: TERM_MODAL_BAR_TINY },
  { id: "n2", cls: TERM_MODAL_BAR_LOW },
  { id: "n3", cls: TERM_MODAL_BAR_TINY },
  { id: "n4", cls: TERM_MODAL_BAR_TINY },
  { id: "n5", cls: TERM_MODAL_BAR_LOW },
  { id: "n6", cls: TERM_MODAL_BAR_TINY },
  { id: "n7", cls: TERM_MODAL_BAR_TINY },
  { id: "n8", cls: TERM_MODAL_BAR_LOW },
] as const

export function TermEngineModal(props: { readonly model: AppModel }) {
  useLocale()
  const { client } = props.model
  const keepNew = () => {
    void setPref(client, "termEngineNoticeSeen", true)
    closeDialog()
  }
  const useOld = () => {
    void setPref(client, "termEngineNoticeSeen", true)
    void setPref(client, "termEngine", "xterm")
    closeDialog()
  }
  return (
    <DialogShell title={t("rail.termEngineModalTitle")} wide>
      <div className={DIALOG_BODY}>
        <p className="text-muted-foreground">{t("rail.termEngineNotice")}</p>
        <div className={TERM_MODAL_GRID}>
          <div className={TERM_MODAL_CARD}>
            <div className={TERM_MODAL_HEAD}>
              <span className={TERM_MODAL_LABEL}>xterm.js</span>
              <span className={TERM_MODAL_TAG}>{t("rail.termEngineBeforeTag")}</span>
            </div>
            <div className={TERM_MODAL_SCREEN} aria-hidden="true">
              <div className={TERM_MODAL_PROMPT}>❯ bun test --watch</div>
              <div className={TERM_MODAL_LINE}>[INFO] streaming 50 MB output…</div>
              <div className={TERM_MODAL_LINE_DIM}>main thread · 1,064 ms busy</div>
              <div className={TERM_MODAL_METER}>
                {OLD_LOAD_BARS.map((bar) => (
                  <span key={bar.id} className={bar.cls} />
                ))}
              </div>
            </div>
            <span className={TERM_MODAL_FOOT}>{t("rail.termEngineBeforeNote")}</span>
          </div>
          <div className={TERM_MODAL_CARD_NEW}>
            <div className={TERM_MODAL_HEAD}>
              <span className={TERM_MODAL_LABEL}>Ghostty</span>
              <span className={TERM_MODAL_TAG_NEW}>{t("rail.termEngineAfterTag")}</span>
            </div>
            <div className={TERM_MODAL_SCREEN} aria-hidden="true">
              <div className={TERM_MODAL_PROMPT}>❯ bun test --watch</div>
              <div className={TERM_MODAL_LINE}>[INFO] streaming 50 MB output…</div>
              <div className={TERM_MODAL_LINE_DIM}>worker + offscreen · 197 ms</div>
              <div className={TERM_MODAL_METER}>
                {NEW_LOAD_BARS.map((bar) => (
                  <span key={bar.id} className={bar.cls} />
                ))}
              </div>
            </div>
            <span className={TERM_MODAL_FOOT}>{t("rail.termEngineAfterNote")}</span>
          </div>
        </div>
        <div className={ACTIONS}>
          <Button onClick={useOld}>{t("rail.termEngineNoticeUndo")}</Button>
          <Button tone="primary" autoFocus onClick={keepNew}>
            {t("rail.termEngineNoticeKeep")}
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}

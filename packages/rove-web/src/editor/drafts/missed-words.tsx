import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { t } from "../../i18n/index.ts"
import { closeDialog, dialog, toast } from "../../ui.ts"
import { CopyButton } from "../../ui/controls/copy-button.tsx"
import { DialogShell } from "../../ui/controls/dialogs.tsx"
import { COMPARE_TEXT } from "../../ui/controls/editor.ts"
import { HINT } from "../../ui/controls/text.ts"
import type { Drafts } from "../text-drafts.ts"
import type { LastWords } from "./last-words.ts"

const shown = ({ words, cut }: LastWords) => words || t("editor.wordsCut", { count: cut })

function MissedWords({ name, missed, discard }: { name: string; missed: readonly LastWords[]; discard: () => void }) {
  const text = missed.map(shown).join("\n\n")
  return (
    <DialogShell title={t("editor.wordsTitle", { name })} wide keeps>
      <p className={HINT}>{t("editor.wordsHint")}</p>
      <pre className={`${COMPARE_TEXT} m-0 px-2 whitespace-pre-wrap select-text`}>{text}</pre>
      <div className={ACTIONS}>
        <Button onClick={discard}>{t("editor.discard")}</Button>
        <CopyButton text={text} label={t("menu.copy")} tone="primary">
          {t("menu.copy")}
        </CopyButton>
      </div>
    </DialogShell>
  )
}

export function tellMissed(name: string, key: string, drafts: Drafts): void {
  const discard = () => {
    drafts.forgetMissed(key)
    closeDialog()
  }
  const see = () => dialog.set(<MissedWords name={name} missed={drafts.missed(key)} discard={discard} />)
  toast(t("editor.wordsMissed", { name }), "error", { label: t("editor.wordsSee"), run: see })
}

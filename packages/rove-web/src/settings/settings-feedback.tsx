import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { codeText } from "@sma1lboy/rove-ui/code-text.tsx"
import { ACTIONS, INPUT, TEXTAREA } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { useGrow } from "@sma1lboy/rove-ui/grow.ts"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { SETTINGS_FLASH, SETTINGS_NOTE } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { useState } from "react"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { reportProblem } from "../shell/report-problem.ts"
import { useFormDraft } from "../terminal/composer/form-draft.ts"
import { toast } from "../ui.ts"
import { FEEDBACK_BAR, FEEDBACK_FOOTNOTE } from "../ui/pages/settings.ts"

type Kind = "bug" | "idea" | "question"
type Reply = { filed: boolean; url: string; number?: number; hint?: string }

const KIND_LABEL = {
  bug: "settings.feedback.kindBug",
  idea: "settings.feedback.kindIdea",
  question: "settings.feedback.kindQuestion",
} as const

export function issueTitle(text: string): string {
  const line =
    text
      .split("\n")
      .find((l) => l.trim())
      ?.trim() ?? ""
  return line.length > 120 ? `${line.slice(0, 119).trimEnd()}…` : line
}

export function FeedbackSection({ model }: { model: AppModel }) {
  const { now, patch, clear } = useFormDraft("form/feedback", { kind: "bug" as Kind, text: "" })
  const { kind, text } = now
  const grow = useGrow(text)
  const [busy, setBusy] = useState(false)
  const [reply, setReply] = useState<Reply | null>(null)
  const [reportFailed, setReportFailed] = useState(false)
  const empty = !text.trim()
  return (
    <form
      data-setting-id="feedback.form"
      className={`flex flex-col gap-3 ${SETTINGS_FLASH}`}
      onSubmit={(e) => {
        e.preventDefault()
        setBusy(true)
        setReportFailed(false)
        reportProblem(model, empty ? undefined : { text: text.trim(), kind })
          .then(clear, () => setReportFailed(true))
          .finally(() => setBusy(false))
      }}
    >
      <p className={`m-0 ${SETTINGS_NOTE} ${FEEDBACK_FOOTNOTE}`}>{codeText(t("settings.feedback.hint"))}</p>
      <textarea
        ref={grow}
        className={`${INPUT} ${TEXTAREA}`}
        aria-label={t("settings.feedback.prompt")}
        placeholder={t("settings.feedback.prompt")}
        value={text}
        onChange={(e) => patch({ text: e.target.value })}
      />
      {(reply || reportFailed) && (
        <p className={`m-0 ${SETTINGS_NOTE} break-words`}>
          {reportFailed
            ? t("settings.feedback.reportFailed")
            : reply?.filed
              ? t("settings.feedback.sent", { number: reply.number ?? 0 })
              : t("settings.feedback.notFiled", { hint: reply?.hint ?? "" })}{" "}
          {reply && !reportFailed && (
            <a className="underline" href={reply.url} target="_blank" rel="noreferrer">
              {reply.filed ? reply.url : t("settings.feedback.openLink")}
            </a>
          )}
        </p>
      )}
      <div className={FEEDBACK_BAR}>
        <Segmented
          label={t("settings.feedback.kindLabel")}
          value={kind}
          picks={(Object.keys(KIND_LABEL) as Kind[]).map((k) => ({ value: k, label: t(KIND_LABEL[k]) }))}
          onPick={(next) => patch({ kind: next })}
        />
        <div className={ACTIONS}>
          <Button
            type="button"
            busy={busy}
            disabled={empty}
            onClick={() => {
              setBusy(true)
              setReply(null)
              setReportFailed(false)
              void model.client
                /* act-ok: 3 send button has busy */
                .request<Reply>("feedback.send", { title: issueTitle(text), body: text.trim(), kind })
                .then((r) => {
                  setReply(r)
                  if (r.filed) clear()
                })
                .catch((err) => toast(errorText(err), "error"))
                .finally(() => setBusy(false))
            }}
          >
            {t("settings.feedback.fileAsIs")}
          </Button>
          <Button tone="primary" type="submit" busy={busy}>
            {t("settings.feedback.draft")}
          </Button>
        </div>
      </div>
      <p className={`m-0 ${SETTINGS_NOTE}`}>{codeText(t("settings.feedback.note"))}</p>
    </form>
  )
}

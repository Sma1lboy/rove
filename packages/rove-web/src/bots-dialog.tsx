import { useState } from "react"
import { botAvatar, isBot } from "./bots.ts"
import { DialogActions, DialogShell, useSubmit } from "./dialogs.tsx"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { useStore } from "./store.ts"
import { closeDialog, dialog } from "./ui.ts"
import { BOT_AVATAR_ROW, BOT_HEAD, BOT_LINE, BOT_LINE_TEXT, BOT_ROW_SUB, BOT_ROW_TEXT } from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { FIELD, FIELD_LABEL, TEXTAREA } from "./ui/form.ts"
import { DIALOG_BODY } from "./ui/overlay.ts"
import { INPUT } from "./ui/text.ts"

const ROVE_HOME = /[\\/]bots[\\/]rove$/

function BotsDialog({ model }: { model: AppModel }) {
  const bots = (useStore(model.tasks)?.tasks ?? []).filter(isBot)
  const [name, setName] = useState("")
  const [prompt, setPrompt] = useState("")
  const { busy, error, submit } = useSubmit()
  const create = (args: Record<string, string>) =>
    submit(async () => {
      const { taskId } = await model.client.request<{ taskId: string }>("bots.create", {
        ...args,
        hello: t("bots.hello"),
      })
      model.selectWhenListed(taskId)
    })
  return (
    <DialogShell title={t("bots.manager")}>
      <form
        className={DIALOG_BODY}
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) void create({ name: name.trim(), prompt: prompt.trim() })
        }}
      >
        {bots.map((bot) => (
          <Button
            key={bot.id}
            variant="row"
            className={BOT_LINE}
            onClick={() => {
              model.select(bot.id)
              closeDialog()
            }}
          >
            <img className={BOT_AVATAR_ROW} src={botAvatar(bot)} alt="" />
            <span className={BOT_LINE_TEXT}>{bot.label}</span>
          </Button>
        ))}
        {!bots.some((bot) => ROVE_HOME.test(bot.repo)) && (
          <div className={BOT_LINE}>
            <img className={BOT_AVATAR_ROW} src={botAvatar({ repo: "rove" })} alt="" />
            <span className={BOT_ROW_TEXT}>
              Rove
              <span className={BOT_ROW_SUB}>{t("bots.roveHint")}</span>
            </span>
            <Button disabled={busy} onClick={() => void create({ template: "rove" })}>
              {t("bots.use")}
            </Button>
          </div>
        )}
        <h3 className={`${BOT_HEAD} mt-2`}>{t("bots.fresh")}</h3>
        <label className={FIELD}>
          <span className={FIELD_LABEL}>{t("bots.name")}</span>
          <input className={INPUT} spellCheck={false} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className={FIELD}>
          <span className={FIELD_LABEL}>{t("bots.prompt")}</span>
          <textarea
            className={`${INPUT} ${TEXTAREA}`}
            rows={4}
            placeholder={t("bots.promptHint")}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault()
                e.currentTarget.form?.requestSubmit()
              }
            }}
          />
        </label>
        {error && <p className="text-error">{error}</p>}
        <DialogActions busy={busy || !name.trim()} submitLabel={t("bots.add")} />
      </form>
    </DialogShell>
  )
}

export function openBots(model: AppModel): void {
  dialog.set(<BotsDialog model={model} />)
}

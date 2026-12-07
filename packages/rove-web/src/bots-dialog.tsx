import { useState } from "react"
import { BOT_WAKE, botAvatar, isBot } from "./bots.ts"
import { DialogActions, DialogShell, useSubmit } from "./dialogs.tsx"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { launchPanel } from "./panel-state.ts"
import { useStore } from "./store.ts"
import { dialog } from "./ui.ts"
import { BOT_AVATAR_NEW, BOT_AVATAR_ROW, BOT_CARD, BOT_ROW_SUB, BOT_ROW_TEXT } from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { DIALOG_BODY } from "./ui/overlay.ts"
import { INPUT } from "./ui/text.ts"

const ROVE_HOME = /[\\/]bots[\\/]rove$/

function NewBotDialog({ model }: { model: AppModel }) {
  const hasRove = (useStore(model.tasks)?.tasks ?? []).some((task) => isBot(task) && ROVE_HOME.test(task.repo))
  const [name, setName] = useState("")
  const { busy, error, submit } = useSubmit()
  const create = (args: Record<string, string>, wake: string) =>
    submit(async () => {
      const { taskId } = await model.client.request<{ taskId: string }>("bots.create", {
        ...args,
        hello: `${BOT_WAKE}${wake}`,
      })
      launchPanel(taskId, "bot")
      model.selectWhenListed(taskId)
    })
  return (
    <DialogShell title={t("bots.fresh")}>
      <form
        className={DIALOG_BODY}
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim() && !busy) void create({ name: name.trim() }, t("bots.wake"))
        }}
      >
        <img className={BOT_AVATAR_NEW} src={botAvatar({ repo: name.trim() })} alt="" />
        <input
          className={`${INPUT} text-center`}
          aria-label={t("bots.name")}
          placeholder={t("bots.name")}
          // biome-ignore lint/a11y/noAutofocus: a dialog's only field
          autoFocus
          spellCheck={false}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        {!hasRove && (
          <div className={BOT_CARD}>
            <img className={BOT_AVATAR_ROW} src={botAvatar({ repo: "rove" })} alt="" />
            <span className={BOT_ROW_TEXT}>
              Rove
              <span className={BOT_ROW_SUB}>{t("bots.roveHint")}</span>
            </span>
            <Button disabled={busy} onClick={() => void create({ template: "rove" }, t("bots.wakeRove"))}>
              {t("bots.use")}
            </Button>
          </div>
        )}
        {error && <p className="text-error">{error}</p>}
        <DialogActions busy={busy || !name.trim()} submitLabel={t("bots.create")} />
      </form>
    </DialogShell>
  )
}

export function openNewBot(model: AppModel): void {
  dialog.set(<NewBotDialog model={model} />)
}

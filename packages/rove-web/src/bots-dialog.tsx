import { useState } from "react"
import { BotAvatar } from "./bot-avatar.tsx"
import { BotLookPicker, FIRST_LOOK } from "./bot-look.tsx"
import { offerGreetingRetry } from "./bot-welcome.ts"
import { BOT_WAKE, type BotLook, isBot, loadBotFace, warmBotParts } from "./bots.ts"
import { DialogActions, DialogShell, useSubmit } from "./dialogs.tsx"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { launchPanel } from "./panel-state.ts"
import { useStore } from "./store.ts"
import { dialog, page } from "./ui.ts"
import { BOT_AVATAR_NEW, BOT_DIALOG_BODY, BOT_FIRST, BOT_ROW_SUB } from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { DIALOG_BODY } from "./ui/overlay.ts"
import { INPUT } from "./ui/text.ts"

const ROVE_HOME = /[\\/]bots[\\/]rove$/

function NewBotDialog({ model }: { model: AppModel }) {
  const bots = (useStore(model.tasks)?.tasks ?? []).filter(isBot)
  const hasRove = bots.some((task) => ROVE_HOME.test(task.repo))
  const [name, setName] = useState("")
  const [first, setFirst] = useState(!hasRove)
  const [look, setLook] = useState<BotLook>(FIRST_LOOK)
  const { busy, error, submit } = useSubmit()
  const create = (args: Record<string, unknown>, wake: string) =>
    submit(async () => {
      const { taskId, unconfirmedGreeting } = await model.client.request<{
        taskId: string
        unconfirmedGreeting?: string
      }>("bots.create", {
        confirmHello: true,
        ...args,
        hello: `${BOT_WAKE}${wake}`,
      })
      if (unconfirmedGreeting) offerGreetingRetry(model, taskId, unconfirmedGreeting, `${BOT_WAKE}${wake}`)
      void loadBotFace(model, taskId)
      page.set(null)
      launchPanel(taskId, "bot")
      model.selectWhenListed(taskId)
    })
  if (first)
    return (
      <DialogShell title={t(bots.length > 0 ? "bots.fresh" : "bots.first")}>
        <form
          className={DIALOG_BODY}
          onSubmit={(e) => {
            e.preventDefault()
            if (!busy) void create({ template: "rove" }, t("bots.wakeRove"))
          }}
        >
          <BotAvatar task={{ repo: "rove" }} className={BOT_AVATAR_NEW} followEyes />
          <p className={BOT_FIRST}>
            Rove
            <span className={BOT_ROW_SUB}>{t("bots.roveHint")}</span>
          </p>
          <Button variant="link" className="self-center" disabled={busy} onClick={() => setFirst(false)}>
            {t("bots.other")}
          </Button>
          {error && <p className="text-error">{error}</p>}
          <DialogActions busy={busy} submitLabel={t("bots.use")} />
        </form>
      </DialogShell>
    )
  return (
    <DialogShell title={t("bots.fresh")}>
      <form
        className={BOT_DIALOG_BODY}
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim() && !busy) void create({ name: name.trim(), look }, t("bots.wake"))
        }}
      >
        <BotAvatar task={{ repo: name.trim() }} className={BOT_AVATAR_NEW} face={{ images: {}, look }} followEyes />
        <input
          className={`${INPUT} flex-none text-center`}
          aria-label={t("bots.name")}
          placeholder={t("bots.name")}
          // biome-ignore lint/a11y/noAutofocus: a dialog's only field
          autoFocus
          spellCheck={false}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <BotLookPicker look={look} onChange={setLook} />
        {error && <p className="flex-none text-error">{error}</p>}
        <DialogActions busy={busy || !name.trim()} submitLabel={t("bots.create")} />
      </form>
    </DialogShell>
  )
}

export function openNewBot(model: AppModel): void {
  warmBotParts()
  dialog.set(<NewBotDialog model={model} />)
}

import { useState } from "react"
import { BotAvatar } from "./bot-avatar.tsx"
import { useNewBotEngine } from "./bot-engine-picker.tsx"
import { BotLookPicker, FIRST_LOOK } from "./bot-look.tsx"
import { BOT_WAKE, type BotLook, isBot, loadBotFace, warmBotParts } from "./bots.ts"
import { DialogActions, DialogShell, useSubmit } from "./dialogs.tsx"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { launchPanel } from "./panel-state.ts"
import { useStore } from "./store.ts"
import { dialog, page } from "./ui.ts"
import {
  BOT_AVATAR_NEW,
  BOT_DIALOG_BODY,
  BOT_FIRST,
  BOT_LOOK,
  BOT_LOOK_SCROLL,
  BOT_LOOK_SWATCHES,
  BOT_ROW_SUB,
} from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { DIALOG_BODY } from "./ui/overlay.ts"
import { Tabs } from "./ui/tabs.tsx"
import { HINT, INPUT } from "./ui/text.ts"

const ROVE_HOME = /[\\/]bots[\\/]rove$/

function NewBotDialog({ model }: { model: AppModel }) {
  const payload = useStore(model.tasks)
  const bots = (payload?.tasks ?? []).filter(isBot)
  const hiddenRove = payload?.archived?.some((task) => isBot(task) && ROVE_HOME.test(task.repo))
  const hasRove = bots.some((task) => ROVE_HOME.test(task.repo))
  const [name, setName] = useState("")
  const [purpose, setPurpose] = useState("")
  const roles = [
    { label: t("bots.reviewLabel"), text: t("bots.reviewRole") },
    { label: t("bots.briefLabel"), text: t("bots.briefRole") },
    { label: t("bots.notesLabel"), text: t("bots.notesRole") },
  ]
  const custom = !!purpose.trim() && !roles.some((role) => role.text === purpose)
  const [tab, setTab] = useState<"role" | "look">("role")
  const [first, setFirst] = useState(!hasRove)
  const { engine, picker } = useNewBotEngine(model)
  const [look, setLook] = useState<BotLook>(FIRST_LOOK)
  const { busy, error, submit } = useSubmit()
  const create = (args: Record<string, unknown>, wake: string) =>
    submit(async () => {
      const { taskId } = await model.client.request<{ taskId: string }>("bots.create", {
        ...args,
        ...(engine ? { engine } : {}),
        hello: `${BOT_WAKE}${wake}`,
      })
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
          {!hiddenRove && picker}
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
          if (!name.trim() || busy) return
          const prompt = purpose.trim()
          void create(
            { name: name.trim(), look, ...(prompt ? { prompt } : {}) },
            t(prompt ? "bots.wakeReady" : "bots.wake"),
          )
        }}
      >
        <BotAvatar task={{ repo: name.trim() }} className={BOT_AVATAR_NEW} face={{ images: {}, look }} followEyes />
        <input
          className={`${INPUT} flex-none text-center`}
          aria-label={t("bots.name")}
          placeholder={t("bots.name")}
          // biome-ignore lint/a11y/noAutofocus: start with the bot's name
          autoFocus
          spellCheck={false}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Tabs
          full
          tabs={[
            { id: "role", label: t("bots.role") },
            { id: "look", label: t("bots.appearance") },
          ]}
          value={tab}
          onChange={setTab}
        />
        {tab === "look" ? (
          <BotLookPicker look={look} onChange={setLook} />
        ) : (
          <div className={`${BOT_LOOK_SCROLL} motion-safe:animate-blur-in`}>
            <div className={BOT_LOOK}>
              <textarea
                className={INPUT}
                aria-label={t("bots.role")}
                placeholder={t("bots.roleHint")}
                rows={5}
                maxLength={8000}
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
              />
              <div className={BOT_LOOK_SWATCHES}>
                {roles.map((role) => (
                  <Button
                    key={role.label}
                    variant="compact"
                    aria-pressed={purpose === role.text}
                    onClick={() => setPurpose(role.text)}
                    disabled={custom}
                  >
                    {role.label}
                  </Button>
                ))}
              </div>
              <p className={HINT}>{t("bots.roleNote")}</p>
            </div>
          </div>
        )}
        {picker}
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

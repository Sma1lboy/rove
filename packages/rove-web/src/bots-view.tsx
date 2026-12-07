import { type ReactNode, useState } from "react"
import { BOT_WAKE, botAvatar, isBot } from "./bots.ts"
import { errorText } from "./dialogs.tsx"
import { t, useLocale } from "./i18n/index.ts"
import { useNarrow } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { launchPanel } from "./panel-state.ts"
import { useStore } from "./store.ts"
import { page } from "./ui.ts"
import {
  BOTS_COLUMN,
  BOTS_FORM,
  BOTS_LIST,
  BOT_AVATAR_HERO,
  BOT_AVATAR_ROW,
  BOT_CARD,
  BOT_EMPTY,
  BOT_HEAD,
  BOT_ROW_SUB,
  BOT_ROW_TEXT,
} from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { PAGE_SCROLL, PAGE_TITLE, PG_TOP } from "./ui/page.ts"
import { PhonePage } from "./ui/phone.tsx"
import { INPUT } from "./ui/text.ts"

const ROVE_HOME = /[\\/]bots[\\/]rove$/

export function BotsView({ model }: { model: AppModel }) {
  useLocale()
  const narrow = useNarrow()
  const bots = (useStore(model.tasks)?.tasks ?? []).filter(isBot)
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const create = async (args: Record<string, string>, wake: string) => {
    setBusy(true)
    setError(null)
    try {
      const { taskId } = await model.client.request<{ taskId: string }>("bots.create", {
        ...args,
        hello: `${BOT_WAKE}${wake}`,
      })
      setName("")
      page.set(null)
      launchPanel(taskId, "bot")
      model.selectWhenListed(taskId)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  const body: ReactNode = (
    <>
      <form
        className={BOTS_FORM}
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim() && !busy) void create({ name: name.trim() }, t("bots.wake"))
        }}
      >
        <img className={BOT_AVATAR_HERO} src={botAvatar({ repo: name.trim() })} alt="" />
        <input
          className={INPUT}
          aria-label={t("bots.name")}
          placeholder={t("bots.name")}
          spellCheck={false}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button type="submit" variant="filled" className="flex-none whitespace-nowrap" disabled={busy || !name.trim()}>
          {t("bots.add")}
        </Button>
      </form>
      {error && <p className="text-error">{error}</p>}
      <h2 className={`${BOT_HEAD} mt-5`}>{t("bots.yours")}</h2>
      <div className={BOTS_LIST}>
        {bots.map((bot) => (
          <Button key={bot.id} variant="row" className={BOT_CARD} onClick={() => model.select(bot.id)}>
            <img className={BOT_AVATAR_ROW} src={botAvatar(bot)} alt="" />
            <span className={BOT_ROW_TEXT}>{bot.label}</span>
          </Button>
        ))}
        {!bots.some((bot) => ROVE_HOME.test(bot.repo)) && (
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
      </div>
    </>
  )
  if (narrow)
    return (
      <PhonePage title={t("bots.manager")} note={t("bots.pageHint")}>
        {body}
      </PhonePage>
    )
  return (
    <div className={PAGE_SCROLL}>
      <div className={BOTS_COLUMN}>
        <div className={PG_TOP}>
          <h1 className={PAGE_TITLE}>{t("bots.manager")}</h1>
        </div>
        <p className={`${BOT_EMPTY} pb-4`}>{t("bots.pageHint")}</p>
        {body}
      </div>
    </div>
  )
}

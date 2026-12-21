import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useState } from "react"
import { BotAvatar } from "../bot-avatar.tsx"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import { BOT_AVATAR_ROW, BOT_AVATAR_START } from "../ui/chat/bot.ts"
import { bentoCardClass } from "../ui/pages/settings.ts"
import { Example, PickGroup, PickRow, SampleChat, Showcase } from "../ui/pages/showcase.tsx"
import { PG_SUB } from "../ui/shell/page.ts"
import { FIRST_LOOK } from "./bot-look.tsx"
import { useRoles } from "./bot-roles.tsx"
import { ROLES, type Role, type RoleWithLook, SAMPLED, type Sampled, roleLooks, roleName } from "./bot-start.ts"
import { isRoveHome, openNewBot } from "./bots-dialog.tsx"
import { type BotLook, isBot } from "./bots.ts"
import { botFaces } from "./face/face-cache.ts"

interface Entry {
  readonly key: string
  readonly name: string
  readonly note: string
  readonly look?: BotLook
  readonly start: Sampled | RoleWithLook
}

export function RoleFace({ look, name, className }: { look?: BotLook; name: string; className: string }) {
  return look ? (
    <BotAvatar task={{ repo: name }} className={className} face={{ images: {}, look }} />
  ) : (
    <BotAvatar task={{ repo: "rove" }} className={className} />
  )
}

export function RoleBrowser({ model, first }: { model: AppModel; first?: Role }) {
  const { roles, unread } = useRoles(model)
  const bots = (useStore(model.tasks)?.tasks ?? []).filter(isBot)
  const faces = useStore(botFaces)
  const looks = roleLooks(
    roles.length,
    bots.map((task) => faces[task.id]?.look),
  )
  const mine: Entry[] = roles.map((role, n) => {
    const look = looks[n] ?? FIRST_LOOK
    return { key: `mine:${role.id}`, name: role.name, note: role.purpose, look, start: { role, look } }
  })
  const hasRove = bots.some((task) => isRoveHome(task.repo))
  const ready: Entry[] = SAMPLED.filter((id) => id !== "rove" || !hasRove).map((id) => ({
    key: id,
    name: roleName(id),
    note: t(`bots.tag_${id}`),
    ...(id === "rove" ? {} : { look: ROLES[id] }),
    start: id,
  }))
  const [picked, setPicked] = useState<string>(first ?? ready[0].key)
  const entry = [...mine, ...ready].find((one) => one.key === picked) ?? ready[0]
  const own = typeof entry.start === "object"
  const row = (one: Entry) => (
    <PickRow
      key={one.key}
      id={one.key}
      mark={<RoleFace look={one.look} name={one.name} className={BOT_AVATAR_ROW} />}
      title={one.name}
      note={one.note}
      on={one.key === entry.key}
      onPick={() => setPicked(one.key)}
    />
  )
  return (
    <Showcase
      shown={entry.key}
      picker={
        <>
          {unread && <ErrorLine>{t("bots.roleUnread")}</ErrorLine>}
          {mine.length > 0 && <PickGroup label={t("bots.roleMine")}>{[...mine].reverse().map(row)}</PickGroup>}
          <PickGroup label={t("bots.chooseRole")}>{ready.map(row)}</PickGroup>
          <a
            className="self-start px-2 narrow:px-3 text-meta text-primary hover:underline"
            href="https://rove.run/bots"
            target="_blank"
            rel="noreferrer"
          >
            {t("bots.moreOnSite")}
          </a>
        </>
      }
    >
      <div className={bentoCardClass()} data-role-card={entry.key}>
        <CardHead
          mark={<RoleFace look={entry.look} name={entry.name} className={BOT_AVATAR_START} />}
          name={entry.name}
          note={own ? t("bots.roleMineOne") : entry.note}
        />
        <Example label={t(own ? "bots.whatItDoes" : "bots.sampleChat")} note={own ? "" : t("bots.example")}>
          {own ? (
            <p className="m-0 whitespace-pre-wrap wrap-anywhere">{entry.note}</p>
          ) : (
            <SampleChat ask={t(`bots.ask_${entry.key}`)} by={entry.name} answer={t(`bots.answer_${entry.key}`)} />
          )}
        </Example>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button tone="primary" onClick={() => openNewBot(model, undefined, entry.start)}>
            {t("bots.setUp", { name: entry.name })}
          </Button>
          <span className={PG_SUB}>{t("bots.setUpNote")}</span>
        </div>
      </div>
    </Showcase>
  )
}

import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { useEffect, useState } from "react"
import { t, useLocale } from "../../i18n/index.ts"
import { clock } from "../../lib/when.ts"
import { GUEST_NAME_KEY, GuestNotice } from "../../relay/guest-notice.tsx"
import { useStore } from "../../store.ts"
import { SectionPending } from "../../ui/controls/stale.tsx"
import { GUEST_SPACE, GUEST_SPACE_BODY, GUEST_SPACE_DOT, GUEST_SPACE_HEAD, SPACE_LINE } from "../../ui/pages/spaces.ts"
import { PageEmpty } from "../../ui/shell/page-frame.tsx"
import { OpenSpace } from "../open-space.tsx"
import { holdSpace } from "../space-live.ts"
import type { GuestSpaceClient } from "./guest-client.ts"

const AWAY_AFTER = 2

export function GuestSpaceApp({ client }: { client: GuestSpaceClient }) {
  useLocale()
  const conn = useStore(client.conn)
  const ended = useStore(client.ended)
  const [entered, setEntered] = useState(false)
  const { room } = client
  if (ended) return <GuestNotice title={t("guest.ended")} body={t("spaces.guest.endedBody")} />
  if (!room)
    return (
      <GuestNotice
        title={t("guest.offline")}
        body={conn.failures >= AWAY_AFTER ? t("spaces.guest.awayBody") : undefined}
      />
    )
  const { space, role } = room
  if (!entered)
    return (
      <NameForm
        from={conn.hello?.name ?? ""}
        operates={role === "operate"}
        onEnter={(name) => {
          client.enter(name)
          setEntered(true)
        }}
      />
    )
  return <Room client={client} space={space} operates={role === "operate"} />
}

function NameForm(props: { from: string; operates: boolean; onEnter: (name: string) => void }) {
  const [name, setName] = useState(() => localStorage.getItem(GUEST_NAME_KEY) ?? "")
  const given = name.trim()
  return (
    <GuestNotice
      title={t("spaces.guest.welcome", { name: props.from })}
      body={t(props.operates ? "spaces.guest.mayOperate" : "spaces.guest.mayView")}
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (!given) return
          localStorage.setItem(GUEST_NAME_KEY, given)
          props.onEnter(given)
        }}
      >
        <input
          className={INPUT}
          maxLength={40}
          autoComplete="name"
          placeholder={t("guest.namePlaceholder")}
          aria-label={t("guest.namePlaceholder")}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <div className={ACTIONS}>
          <Button tone="primary" type="submit" disabled={!given}>
            {t("spaces.guest.enter")}
          </Button>
        </div>
      </form>
    </GuestNotice>
  )
}

function Room(props: { client: GuestSpaceClient; space: string; operates: boolean }) {
  const { client, space, operates } = props
  const conn = useStore(client.conn)
  const live = conn.state === "open"
  const gone = useStore(client.gone)
  const fullUntil = useStore(client.fullUntil)
  const refused = useStore(client.refused)
  const info = useStore(client.info)
  const me = useStore(client.me)
  const state = live ? t(operates ? "spaces.guest.operating" : "spaces.guest.viewing") : t("guest.offline")
  const [failed, setFailed] = useState<string | null>(null)
  useEffect(() => {
    const { live: held, release } = holdSpace(client, space)
    const off = held.failed.subscribe(() => setFailed(held.failed.get()))
    return () => {
      off()
      release()
    }
  }, [client, space])
  const title = info?.title ?? ""
  useEffect(() => {
    if (title) document.title = title
  }, [title])
  return (
    <div className={GUEST_SPACE}>
      <header className={GUEST_SPACE_HEAD}>
        <h1 className="m-0 min-w-0 flex-1 truncate text-body font-semibold">{title}</h1>
        <span className={`${GUEST_SPACE_DOT} ${live ? "bg-success" : "bg-subtle"}`} aria-hidden="true" />
        <output className="flex-none text-meta text-muted-foreground">
          <Swap on={state}>{state}</Swap>
        </output>
        {me && <span className="max-w-32 truncate text-meta text-subtle-foreground w-narrow:hidden">{me.name}</span>}
      </header>
      <div className={GUEST_SPACE_BODY}>
        {!live && conn.failures >= AWAY_AFTER && (
          <p className={`${SPACE_LINE} m-0 pt-2 text-muted-foreground`}>{t("spaces.guest.awayBody")}</p>
        )}
        {refused !== null ? (
          <SectionPending failed error={refused} className="p-4" onRetry={() => client.comeIn()} />
        ) : gone ? (
          <PageEmpty>{t("spaces.gone")}</PageEmpty>
        ) : info ? (
          <OpenSpace client={client} info={info} guest />
        ) : fullUntil !== null ? (
          <PageEmpty>{t("spaces.guest.full", { time: clock(fullUntil) })}</PageEmpty>
        ) : (
          <SectionPending
            failed={failed !== null}
            error={failed ?? undefined}
            className="p-4"
            onRetry={() => location.reload()}
          />
        )}
      </div>
    </div>
  )
}

import type { SpaceLink, SpaceLinkOps, SpaceLinkRole } from "@sma1lboy/rove-mod-sdk/contract"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY, INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { useCallback, useEffect, useRef, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { dayClock } from "../lib/when.ts"
import { toast } from "../ui.ts"
import { CopyButton } from "../ui/controls/copy-button.tsx"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import { SHARE_ROW } from "../ui/pages/spaces.ts"
import { holdSpace } from "./space-live.ts"

type Client = Pick<BridgeClient, "request" | "on" | "onOpen">
const ROLES: readonly SpaceLinkRole[] = ["view", "operate"]

function useShownSessions(client: Client, space: string): string {
  const [titles, setTitles] = useState<readonly string[]>([])
  useEffect(() => {
    const { live, release } = holdSpace(client, space)
    const read = () => setTitles(live.sessions.get().map(({ title }) => title))
    read()
    const off = live.sessions.subscribe(read)
    return () => {
      off()
      release()
    }
  }, [client, space])
  return titles.join(t("spaces.share.comma"))
}

export function ShareSpaceDialog({ client, space }: { client: Client; space: string }) {
  const sessions = useShownSessions(client, space)
  const [unread, setUnread] = useState<string | null>(null)
  const [links, setLinks] = useState<readonly SpaceLink[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const read = useCallback(() => {
    setUnread(null)
    client.request<SpaceLinkOps["space.links.list"]["out"]>("space.links.list", { space }).then(
      (said) => setLinks(said.links),
      (err) => setUnread(errorText(err)),
    )
  }, [client, space])
  useEffect(() => read(), [read])
  const put = (role: SpaceLinkRole, link: SpaceLink | null) =>
    setLinks((known) => [...(known ?? []).filter((one) => one.role !== role), ...(link ? [link] : [])])
  return (
    <DialogShell title={t("spaces.share.title")}>
      <div className={DIALOG_BODY}>
        <p className="text-muted-foreground">{t("spaces.share.lead")}</p>
        <p className="text-meta text-muted-foreground">
          {sessions ? t("spaces.share.sessions", { titles: sessions }) : t("spaces.share.anySession")}
        </p>
        {links === null ? (
          <SectionPending rows={4} failed={unread !== null} error={unread ?? undefined} onRetry={read} />
        ) : (
          ROLES.map((role) => (
            <ShareRow
              key={role}
              client={client}
              space={space}
              role={role}
              link={links.find((one) => one.role === role) ?? null}
              onLink={(link) => put(role, link)}
              onError={setError}
            />
          ))
        )}
        <ErrorLine>{error}</ErrorLine>
      </div>
    </DialogShell>
  )
}

function ShareRow(props: {
  client: Client
  space: string
  role: SpaceLinkRole
  link: SpaceLink | null
  onLink: (link: SpaceLink | null) => void
  onError: (error: string | null) => void
}) {
  const { client, space, role, link } = props
  const [url, setUrl] = useState("")
  const [busy, setBusy] = useState(false)
  const run = (work: () => Promise<void>) => {
    setBusy(true)
    props.onError(null)
    work()
      .catch((err) => props.onError(t("spaces.share.failed", { error: errorText(err) })))
      .finally(() => setBusy(false))
  }
  const make = () =>
    run(async () => {
      const said = await client.request<SpaceLinkOps["space.share"]["out"]>("space.share", { space, role })
      setUrl(said.url)
      props.onLink(said.link)
    })
  const stop = () =>
    run(async () => {
      await client.request("space.unshare", { space, role })
      props.onLink(null)
      toast(t("guest.stopped"))
    })
  const fresh = link !== null && url !== ""
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (fresh) field.current?.focus({ preventScroll: true })
  }, [fresh])
  return (
    <section className={SHARE_ROW} data-share-role={role}>
      <h3 className="m-0 text-body font-medium">{t(`spaces.share.${role}`)}</h3>
      <p className="text-meta text-muted-foreground">
        {link
          ? link.openedAt === null
            ? t("spaces.share.unopened")
            : t("spaces.share.opened", { time: dayClock(link.openedAt) })
          : t(`spaces.share.${role}Hint`)}
      </p>
      <Fold open={fresh}>
        <input
          ref={field}
          className={INPUT}
          readOnly
          aria-label={t("guest.copy")}
          value={url}
          onFocus={(event) => event.currentTarget.select()}
        />
      </Fold>
      {link && !fresh && <p className="text-meta text-muted-foreground">{t("guest.remakeHint")}</p>}
      <div className={ACTIONS}>
        {link && (
          <Button disabled={busy} onClick={stop}>
            {t("guest.stop")}
          </Button>
        )}
        {fresh ? (
          <CopyButton tone="primary" label={t("guest.copy")} text={url}>
            {t("guest.copy")}
          </CopyButton>
        ) : (
          <Button tone={link ? undefined : "primary"} disabled={busy} onClick={make}>
            {t(link ? "guest.remake" : "guest.make")}
          </Button>
        )}
      </div>
    </section>
  )
}

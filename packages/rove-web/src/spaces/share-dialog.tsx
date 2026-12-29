import type { SpaceLink, SpaceLinkOps, SpaceLinkRole } from "@sma1lboy/rove-mod-sdk/contract"
import { DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useCallback, useEffect, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { dayClock } from "../lib/when.ts"
import { type ShareEntry, ShareGo, ShareLink, ShareWho } from "../relay/share/share-panel.tsx"
import { toast } from "../ui.ts"
import { useCopied } from "../ui/controls/copy-button.tsx"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { RolePick } from "../ui/controls/role-pick.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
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
  const [role, setRole] = useState<SpaceLinkRole>("view")
  const [unread, setUnread] = useState<string | null>(null)
  const [links, setLinks] = useState<readonly SpaceLink[] | null>(null)
  const [urls, setUrls] = useState<Partial<Record<SpaceLinkRole, string>>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { done, copy } = useCopied()
  const read = useCallback(() => {
    setUnread(null)
    client.request<SpaceLinkOps["space.links.list"]["out"]>("space.links.list", { space }).then(
      (said) => setLinks(said.links),
      (err) => setUnread(errorText(err)),
    )
  }, [client, space])
  useEffect(() => read(), [read])
  const put = (of: SpaceLinkRole, link: SpaceLink | null, url?: string) => {
    setLinks((known) => [...(known ?? []).filter((one) => one.role !== of), ...(link ? [link] : [])])
    setUrls((known) => ({ ...known, [of]: url }))
  }
  const run = async <T,>(job: () => Promise<T>): Promise<T | null> => {
    setBusy(true)
    setError(null)
    try {
      return await job()
    } catch (err) {
      setError(t("spaces.share.failed", { error: errorText(err) }))
      return null
    } finally {
      setBusy(false)
    }
  }
  const make = async (): Promise<string | null> => {
    const kept = urls[role]
    if (kept) return kept
    /* act-ok: 3 share dialog has busy */
    const said = await run(() => client.request<SpaceLinkOps["space.share"]["out"]>("space.share", { space, role }))
    if (!said) return null
    put(role, said.link, said.url)
    return said.url
  }
  const stop = (roles: readonly SpaceLinkRole[]) =>
    run(async () => {
      for (const of of roles) {
        /* act-ok: 3 share dialog has busy */
        await client.request("space.unshare", { space, role: of })
        put(of, null)
      }
      toast(t("guest.stopped"))
    })
  const live = links?.find((one) => one.role === role) ?? null
  const stale = live !== null && !urls[role]
  const entries: ShareEntry[] = ROLES.flatMap((of) => {
    const link = links?.find((one) => one.role === of)
    if (!link) return []
    return {
      key: of,
      title: t(of === "view" ? "share.watchLink" : "share.workLink"),
      note:
        link.openedAt === null
          ? t("spaces.share.unopened")
          : t("spaces.share.opened", { time: dayClock(link.openedAt) }),
      action: t("share.stop"),
      prompt: t("share.stopPrompt"),
      end: async () => (await stop([of])) !== null,
    }
  })
  return (
    <DialogShell title={t("spaces.share.title")} wide keeps>
      <div className={DIALOG_BODY}>
        <p className="text-meta text-muted-foreground">
          {t("spaces.share.lead")}{" "}
          {sessions ? t("spaces.share.sessions", { titles: sessions }) : t("spaces.share.anySession")}
        </p>
        <RolePick<SpaceLinkRole>
          label={t("share.roleLabel")}
          value={role}
          onChange={setRole}
          choices={ROLES.map((id) => ({ id, label: t(`spaces.share.${id}`), note: t(`spaces.share.${id}Hint`) }))}
        />
        {links === null ? (
          <SectionPending rows={2} failed={unread !== null} error={unread ?? undefined} onRetry={read} />
        ) : (
          <>
            <ShareLink link={urls[role] ?? null} role={role}>
              <p className="m-0 text-meta text-muted-foreground">{t(stale ? "guest.remakeHint" : "share.life")}</p>
            </ShareLink>
            <ShareWho
              entries={entries}
              busy={busy}
              onStopAll={async () => (await stop(entries.map((one) => one.key as SpaceLinkRole))) !== null}
            />
          </>
        )}
        <ErrorLine>{error}</ErrorLine>
        <ShareGo
          role={role}
          label={t(stale ? "guest.remake" : "guest.copy")}
          disabled={busy || links === null}
          done={done}
          onClick={() => void copy(make)}
        />
      </div>
    </DialogShell>
  )
}

import { useEffect, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { DialogShell, errorText } from "./ui/dialogs.tsx"
import { DIALOG_BODY } from "./ui/overlay.ts"
import { Pending } from "./ui/stale.tsx"
import { ACTIONS, INPUT } from "./ui/text.ts"

interface Share {
  readonly taskId: string
  readonly expiresAt: string
  readonly link?: string
}

const timeOf = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })

export function GuestShareDialog({ model, task }: { model: AppModel; task: TaskRow }) {
  const [share, setShare] = useState<Share | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [listed, setListed] = useState(false)
  useEffect(() => {
    model.client
      .request<{ links: Share[] }>("guest.list")
      .then(
        (res) => setShare((cur) => cur ?? res.links.find((l) => l.taskId === task.id) ?? null),
        () => {},
      )
      .finally(() => setListed(true))
  }, [model, task.id])
  const run = (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    work()
      .catch((err) => setError(t("guest.failed", { error: errorText(err) })))
      .finally(() => setBusy(false))
  }
  const make = () => run(async () => setShare(await model.client.request<Share>("guest.share", { taskId: task.id })))
  const stop = () =>
    run(async () => {
      await model.client.request("guest.stop", { taskId: task.id })
      setShare(null)
      toast(t("guest.stopped"))
    })
  const copy = (link: string) =>
    void navigator.clipboard.writeText(link).then(
      () => toast(t("guest.copied")),
      () => toast(t("menu.copyFailed"), "error"),
    )
  return (
    <DialogShell title={t("guest.title")}>
      <div className={DIALOG_BODY}>
        <p className="text-muted-foreground">{t("guest.lead")}</p>
        {!listed && !share && <Pending rows={2} />}
        {share?.link && (
          <input
            className={INPUT}
            readOnly
            aria-label={t("guest.copy")}
            value={share.link}
            onFocus={(e) => e.currentTarget.select()}
          />
        )}
        {share && !share.link && <p>{t("guest.active")}</p>}
        {share && (
          <p className="text-meta text-muted-foreground">{t("guest.expires", { time: timeOf(share.expiresAt) })}</p>
        )}
        {share && !share.link && <p className="text-meta text-muted-foreground">{t("guest.remakeHint")}</p>}
        {error && (
          <p className="text-error" role="alert">
            {error}
          </p>
        )}
        <div className={ACTIONS}>
          {share && (
            <Button disabled={busy} onClick={stop}>
              {t("guest.stop")}
            </Button>
          )}
          {share?.link ? (
            <Button tone="primary" onClick={() => copy(share.link ?? "")}>
              {t("guest.copy")}
            </Button>
          ) : (
            <Button tone="primary" disabled={busy} onClick={make}>
              {t(share ? "guest.remake" : "guest.make")}
            </Button>
          )}
        </div>
      </div>
    </DialogShell>
  )
}

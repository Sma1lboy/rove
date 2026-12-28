import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { t } from "../../i18n/index.ts"
import { ConfirmInline } from "../../ui/controls/confirm-inline.tsx"
import { CopiedLabel, CopiedNote } from "../../ui/controls/copy-button.tsx"
import { GUEST_PARTICIPANT_LIST, GUEST_PARTICIPANT_ROW } from "../../ui/pages/guest.ts"

export interface ShareEntry {
  readonly key: string
  readonly title: string
  readonly note: string
  readonly action: string
  readonly prompt: string
  readonly end: () => Promise<boolean>
}

export function ShareLink(props: { link: string | null; role: string; note?: string; children?: ReactNode }) {
  const field = useRef<HTMLInputElement>(null)
  const { link } = props
  useEffect(() => {
    if (link) field.current?.focus({ preventScroll: true })
  }, [link])
  return (
    <div>
      <Fold open={link !== null}>
        {link && (
          <div className="flex flex-col gap-2 pb-3" data-share-created={props.role}>
            {props.note && <p className="m-0 text-meta text-muted-foreground">{props.note}</p>}
            <input
              ref={field}
              className={INPUT}
              readOnly
              aria-label={t("guest.copy")}
              value={link}
              onFocus={(e) => e.currentTarget.select()}
            />
          </div>
        )}
      </Fold>
      {props.children}
    </div>
  )
}

export function ShareWho(props: {
  entries: readonly ShareEntry[]
  busy: boolean
  onStopAll: () => Promise<boolean>
}) {
  const [asking, setAsking] = useState<string | null>(null)
  const settle = (job: Promise<boolean>) => void job.then((ended) => ended && setAsking(null))
  const { entries, busy } = props
  if (entries.length === 0) return null
  return (
    <div className="flex flex-col gap-1.5" data-share-people>
      <span className="text-meta font-medium text-muted-foreground">{t("share.who")}</span>
      <div className={GUEST_PARTICIPANT_LIST}>
        {entries.map((one) => (
          <div key={one.key} className="flex flex-col" data-share-row={one.key}>
            <div className={GUEST_PARTICIPANT_ROW}>
              <div className="min-w-0">
                <span className="block truncate text-body font-medium text-foreground">{one.title}</span>
                <span className="block text-meta text-subtle-foreground">{one.note}</span>
              </div>
              <Button variant="link" disabled={busy} onClick={() => setAsking(asking === one.key ? null : one.key)}>
                {one.action}
              </Button>
            </div>
            {asking === one.key && (
              <div className="px-3 pb-2.5">
                <ConfirmInline
                  body={one.prompt}
                  action={one.action}
                  busy={busy}
                  onCancel={() => setAsking(null)}
                  onConfirm={() => settle(one.end())}
                />
              </div>
            )}
          </div>
        ))}
      </div>
      {entries.length > 1 &&
        (asking === "" ? (
          <ConfirmInline
            body={t("share.stopAllPrompt")}
            action={t("share.stopAll")}
            busy={busy}
            onCancel={() => setAsking(null)}
            onConfirm={() => settle(props.onStopAll())}
          />
        ) : (
          <div className="flex justify-end">
            <Button variant="link" disabled={busy} onClick={() => setAsking("")}>
              {t("share.stopAll")}
            </Button>
          </div>
        ))}
    </div>
  )
}

export function ShareGo(props: { role: string; label: string; disabled: boolean; done: boolean; onClick: () => void }) {
  return (
    <div className={ACTIONS}>
      <Button
        tone="primary"
        title={props.label}
        disabled={props.disabled}
        data-share-go={props.role}
        data-copied={props.done ? "" : undefined}
        onClick={props.onClick}
      >
        <CopiedLabel done={props.done}>{props.label}</CopiedLabel>
      </Button>
      <CopiedNote done={props.done} />
    </div>
  )
}

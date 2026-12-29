import type { WidgetSize } from "@sma1lboy/rove-mod-sdk/contract"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { Group, Row, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { type ReactNode, useEffect, useState } from "react"
import type { WidgetRow } from "rove-bridge/protocol"
import type { BridgeClient } from "../bridge.ts"
import { t, useLocale } from "../i18n/index.ts"
import { useStore } from "../store.ts"
import { toast } from "../ui.ts"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import { ENG_COLLAPSE_INNER, SETTINGS_STATUS, foldClass } from "../ui/pages/settings.ts"
import { WidgetFace, clock } from "../ui/widgets/widget-face.tsx"
import { hasIosWidgets, widgetFeed } from "./widget-feed.ts"

const MINUTE_MS = 60_000

function useMinute(): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), MINUTE_MS)
    return () => window.clearInterval(timer)
  }, [])
  return Math.max(now, Date.now())
}

function Fold({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className={foldClass(open)} inert={!open}>
      <div className={ENG_COLLAPSE_INNER}>{children}</div>
    </div>
  )
}

function Preview({ row, now }: { row: WidgetRow; now: number }) {
  const sizes: WidgetSize[] = [
    ...(["medium", "small", "large"] as const).filter((size) => row.home?.layouts[size]),
    ...(row.lock ? (["lock"] as const) : []),
  ]
  const [picked, setPicked] = useState<WidgetSize>("medium")
  const size = sizes.includes(picked) ? picked : (sizes[0] ?? "medium")
  return (
    <div className="flex flex-col items-center gap-3 py-3">
      <div
        key={size}
        className="flex min-h-48 w-full items-center justify-center rounded-panel bg-secondary p-4 animate-blur-in motion-reduce:animate-none"
      >
        <WidgetFace face={size === "lock" ? row.lock : row.home} size={size} at={row.at} now={now} />
      </div>
      {sizes.length > 1 && (
        <Segmented
          label={t("settings.widgets.size")}
          value={size}
          picks={sizes.map((value) => ({ value, label: t(`settings.widgets.sizes.${value}`) }))}
          onPick={setPicked}
        />
      )}
    </div>
  )
}

function WidgetGroup({ client, row, phone }: { client: BridgeClient; row: WidgetRow; phone: boolean }) {
  const locale = useLocale()
  const now = useMinute()
  const [reading, setReading] = useState(false)
  const send = (op: string, args: Record<string, unknown> = {}) =>
    client.request(op, { widget: row.widget, ...args }).catch((e) => {
      toast(errorText(e), "error")
      throw e
    })
  const allow = (ask: readonly string[], lock: boolean) => send("widgets.allow", { scope: row.scope, ask, lock })
  const state = { off: undefined, on: t("settings.widgets.keepHint"), paused: t("settings.widgets.paused") }
  const stale = row.expiresAt !== undefined && row.expiresAt <= now
  return (
    <Group title={row.title} hint={row.mod === row.title ? undefined : row.mod} settingId={row.id ?? row.widget}>
      {(row.home || row.lock) && <Preview row={row} now={now} />}
      {phone && (
        <>
          <Toggle
            label={t("settings.widgets.keep")}
            hint={state[row.state]}
            checked={row.state === "on"}
            onChange={(on) => (on ? allow([], false) : send("widgets.stop"))}
          />
          {row.ask.length > 0 && (
            <Fold open={row.state === "on"}>
              {row.ask.map(({ name, label }) => (
                <Toggle
                  key={name}
                  label={t("settings.widgets.ask", { label })}
                  checked={row.allowed.includes(name)}
                  onChange={(on) =>
                    allow(on ? [...row.allowed, name] : row.allowed.filter((other) => other !== name), row.lockOn)
                  }
                />
              ))}
            </Fold>
          )}
          {row.lock && (
            <Fold open={row.state === "on"}>
              <Toggle
                label={t("settings.widgets.lock")}
                hint={t("settings.widgets.lockHint")}
                checked={row.lockOn}
                onChange={(on) => allow(row.allowed, on)}
              />
            </Fold>
          )}
        </>
      )}
      <Row
        label={t("settings.widgets.synced")}
        hint={
          row.at === undefined
            ? t("settings.widgets.never")
            : [clock(row.at, locale), stale && t("settings.widgets.stale")].filter(Boolean).join(" · ")
        }
        sample={row.error && <ErrorLine>{t("settings.widgets.failed", { error: row.error })}</ErrorLine>}
      >
        <Button
          disabled={reading}
          onClick={() => {
            setReading(true)
            void send("widgets.refresh")
              .catch(() => {})
              .finally(() => setReading(false))
          }}
        >
          {t(reading ? "settings.widgets.refreshing" : "settings.widgets.refresh")}
        </Button>
      </Row>
    </Group>
  )
}

export function WidgetsSection({ client, modId }: { client: BridgeClient; modId?: string }) {
  useLocale()
  const feed = widgetFeed(client)
  const all = useStore(feed.rows)
  const error = useStore(feed.error)
  useEffect(() => feed.preview(), [feed])
  const rows = modId === undefined ? all : all?.filter((row) => row.widget.startsWith(`${modId}.`))
  if (!rows) return <SectionPending failed={error !== null} error={error ?? undefined} onRetry={feed.retry} />
  if (rows.length === 0) return <p className={SETTINGS_STATUS}>{t("settings.widgets.none")}</p>
  return rows.map((row) => <WidgetGroup key={row.widget} client={client} row={row} phone={hasIosWidgets()} />)
}

export function WidgetsDialog({ client, modId }: { client: BridgeClient; modId: string }) {
  useLocale()
  return (
    <DialogShell title={t("settings.widgets.dialog")}>
      <div className={DIALOG_BODY}>
        <WidgetsSection client={client} modId={modId} />
        <p className={SETTINGS_STATUS}>{t("settings.widgets.addOnPhone")}</p>
      </div>
    </DialogShell>
  )
}

/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import type { UsageSnapshotMap } from "@sma1lboy/rove-client/client/remote-orchestrator-payloads.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import type { ReadableState } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { ratioBar } from "@sma1lboy/rove-core/lib/pure/display/progress-bar.ts"
import { USAGE_BAR_WIDTH, maskAccountName, quotaGroups } from "@sma1lboy/rove-core/lib/pure/display/usage-core.ts"
import { USAGE_MASK_NAMES_KEY, USAGE_SHOW_KEY, normalizeUsageShow } from "@sma1lboy/rove-core/state/prefs/usage-show.ts"
import { useOptionalKV } from "../context/kv"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { useAccessor } from "../lib/use-accessor"
import { type DialogContext, showDialog, useDialogPaddingX } from "../ui/dialog"

export function QuotaPoolView(props: { usage: UsageSnapshotMap; onClose?: () => void }) {
  const { theme } = useTheme()
  const t = useT()
  const kv = useOptionalKV()
  const show = normalizeUsageShow(kv?.get(USAGE_SHOW_KEY, undefined))
  const masked = kv?.get(USAGE_MASK_NAMES_KEY, false) === true
  const toneColor = { ok: theme.success, warn: theme.warning, crit: theme.error } as const
  const groups = quotaGroups(props.usage, Date.now(), show)
  const labelCells = Math.max(
    2,
    ...groups.flatMap((g) => g.accounts.flatMap((a) => a.windows.map((w) => w.label.length))),
  )
  return (
    <box flexDirection="column" gap={1} flexShrink={0}>
      {groups.map((group) => (
        <box key={group.vendor} flexDirection="column" gap={0}>
          <text wrapMode="none">
            <span fg={theme.text} attributes={TextAttributes.BOLD}>
              {engineDisplayName(group.vendor).toUpperCase()}
            </span>
            {group.via ? <span fg={theme.textMuted}>{`  ${t("settings.general.quota.viaMagpie")}`}</span> : null}
          </text>
          {group.accounts.map((account) => {
            const source = t(`settings.general.quota.source.${account.source}`)
            const tags = [
              account.active ? t("settings.general.quota.inUse") : "",
              account.plan ?? "",
              account.label ? source : "",
              ...account.also.map((extra) => t(`settings.general.quota.source.${extra}`)),
              account.error
                ? t("settings.general.quota.readFailed")
                : account.stale
                  ? t("settings.general.quota.stale")
                  : "",
            ].filter(Boolean)
            return (
              <box key={account.id} flexDirection="column" gap={0}>
                <text wrapMode="none">
                  <span
                    fg={account.active ? theme.text : theme.textMuted}
                  >{`${account.active ? "▸" : " "} ${account.label ? (masked ? maskAccountName(account.label) : account.label) : source}`}</span>
                  <span fg={theme.textMuted}>{tags.length > 0 ? `  ${tags.join(" · ")}` : ""}</span>
                </text>
                {account.error ? (
                  <text
                    wrapMode="none"
                    fg={theme.textMuted}
                  >{`    ${t("settings.general.quota.readFailedHint")}`}</text>
                ) : null}
                {account.windows.map((window) => (
                  <text key={window.label} wrapMode="none">
                    <span fg={theme.textMuted}>{`    ${window.label.padEnd(labelCells)} `}</span>
                    <span fg={toneColor[window.tone]}>
                      {`${ratioBar(window.percent / 100, USAGE_BAR_WIDTH)} ${window.percentText.padStart(4)}`}
                    </span>
                    <span fg={theme.textMuted}>{window.resetText ? ` ${window.resetText}` : ""}</span>
                  </text>
                ))}
              </box>
            )
          })}
        </box>
      ))}
    </box>
  )
}

function QuotaPoolDialogView(props: { usage: ReadableState<UsageSnapshotMap | null>; onClose: () => void }) {
  const { theme } = useTheme()
  const t = useT()
  const padX = useDialogPaddingX()
  const usage = useAccessor(props.usage)
  return (
    <box paddingLeft={padX} paddingRight={padX} paddingBottom={1} gap={1} flexShrink={1}>
      <box flexDirection="row" justifyContent="space-between" flexShrink={0}>
        <text attributes={TextAttributes.BOLD} fg={theme.text}>
          {t("settings.general.quota.title")}
        </text>
        <text fg={theme.textMuted} onMouseUp={props.onClose}>
          esc
        </text>
      </box>
      <scrollbox flexShrink={1} stickyScroll={false}>
        {usage && usage.size > 0 ? <QuotaPoolView usage={usage} /> : null}
      </scrollbox>
    </box>
  )
}

function show(dialog: DialogContext, usage: ReadableState<UsageSnapshotMap | null>): void {
  void showDialog<void>(dialog, (resolve) => <QuotaPoolDialogView usage={usage} onClose={() => resolve(undefined)} />)
}

export const QuotaPoolDialog = { show }

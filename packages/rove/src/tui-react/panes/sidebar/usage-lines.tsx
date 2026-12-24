/** @jsxImportSource @opentui/react */

import type { UsageSnapshotMap } from "@sma1lboy/rove-client/client/remote-orchestrator-payloads.ts"
import { sessionProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import type { ReadableState } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { charWidth, displayWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { truncateEndCells } from "@sma1lboy/rove-core/lib/pure/display/truncate.ts"
import { quotaSlot } from "@sma1lboy/rove-core/lib/pure/display/usage-core.ts"
import { USAGE_SHOW_KEY, normalizeUsageShow } from "@sma1lboy/rove-core/state/prefs/usage-show.ts"
import { QuotaPoolDialog } from "../../component/quota-pool-dialog"
import { useOptionalKV } from "../../context/kv"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { useAccessor } from "../../lib/use-accessor"
import { useDialog } from "../../ui/dialog"

const BAR = "━"
const MIN_BAR = 4

export function SidebarUsageLines(props: {
  usage: ReadableState<UsageSnapshotMap | null>
  width: number
  vendor?: string
}) {
  const { theme } = useTheme()
  const t = useT()
  const dialog = useDialog()
  const usage = useAccessor(props.usage)
  const show = normalizeUsageShow(useOptionalKV()?.get(USAGE_SHOW_KEY, undefined))
  const slot = usage
    ? quotaSlot(usage, props.vendor ? sessionProtocol(props.vendor) : undefined, Date.now(), show)
    : null
  if (!slot) return null
  const toneColor = { ok: theme.success, warn: theme.warning, crit: theme.error } as const
  const tag = slot.via
    ? t("settings.general.quota.viaMagpie")
    : slot.accounts > 1
      ? t("settings.general.quota.accounts", { count: slot.accounts })
      : ""
  const figure = `${slot.chip.label} `
  const figureCells = displayWidth(figure) + displayWidth(slot.chip.percentText)
  const room = props.width - 2 - figureCells - 2
  const wanted = `${engineDisplayName(slot.vendor)}${tag ? ` · ${tag}` : ""}`
  const name = room - displayWidth(wanted) >= MIN_BAR ? wanted : engineDisplayName(slot.vendor)
  const nameCells = Math.min(displayWidth(name), Math.max(0, room))
  const barCells = room - nameCells
  const filled = Math.round((barCells * Math.min(100, Math.max(0, slot.percent))) / 100)
  return (
    <box
      flexShrink={0}
      flexDirection="row"
      gap={1}
      paddingLeft={1}
      paddingRight={1}
      onMouseUp={() => QuotaPoolDialog.show(dialog, props.usage)}
    >
      <text fg={theme.textMuted} wrapMode="none" width={nameCells} flexShrink={0}>
        {truncateEndCells(name, nameCells, charWidth)}
      </text>
      {barCells >= MIN_BAR ? (
        <text wrapMode="none" flexShrink={0}>
          <span fg={toneColor[slot.chip.tone]}>{BAR.repeat(filled)}</span>
          <span fg={theme.border}>{BAR.repeat(barCells - filled)}</span>
        </text>
      ) : (
        <box flexGrow={1} />
      )}
      <text wrapMode="none" flexShrink={0} width={figureCells}>
        <span fg={theme.textMuted}>{figure}</span>
        <span fg={toneColor[slot.chip.tone]}>{slot.chip.percentText}</span>
      </text>
    </box>
  )
}

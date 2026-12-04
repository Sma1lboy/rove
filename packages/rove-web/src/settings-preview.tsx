import { useEffect } from "react"
import type { RowStatus } from "rove-bridge/protocol"
import { whenBundledFontReady } from "./bundled-fonts.ts"
import { useEngineIcons } from "./engine-icons.ts"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { monoFontStack, sansFontStack } from "./prefs-theme.ts"
import { statusMark } from "./rail-glyphs.ts"
import { useStatusMarkStyle } from "./status-mark.ts"
import { EngineIcon } from "./ui/engine-icon.tsx"
import { FlowRing } from "./ui/flow-ring.tsx"
import { ROW_TITLE_RAIL, ROW_TITLE_RUNNING } from "./ui/row.ts"
import {
  SETTINGS_FONT_SAMPLE_MONO,
  SETTINGS_FONT_SAMPLE_UI,
  SETTINGS_SAMPLE_PANE,
  SETTINGS_SAMPLE_ROW,
  SETTINGS_SAMPLE_ROWS,
} from "./ui/settings.ts"
import { StatusGlyph } from "./ui/status-orb.tsx"

const SAMPLES: readonly { readonly label: string; readonly status: RowStatus }[] = [
  { label: "settings.appearance.previewWorking", status: { kind: "running", since: 0 } },
  { label: "settings.appearance.previewDone", status: { kind: "unseen", since: 0 } },
  { label: "settings.appearance.previewIdle", status: { kind: "idle", since: 0 } },
  { label: "settings.appearance.previewWaiting", status: { kind: "needs-input", since: 0 } },
  { label: "settings.appearance.previewBroken", status: { kind: "attention", reason: "error", since: 0 } },
]

export function StatusMarkSample({ model }: { model: AppModel }) {
  const style = useStatusMarkStyle()
  const [icon] = [...useEngineIcons(model).values()]
  return (
    <span className={SETTINGS_SAMPLE_ROWS} aria-hidden="true">
      {SAMPLES.map(({ label, status }) => (
        <span key={label} className={SETTINGS_SAMPLE_ROW}>
          {style !== "dots" && <EngineIcon icon={icon} status={style === "engine" ? statusMark(status) : undefined} />}
          <span className="text-ink">{t(label)}</span>
          {style !== "engine" && <StatusGlyph status={status} />}
        </span>
      ))}
    </span>
  )
}

export function RunningTitleSample() {
  return (
    <span className={`${SETTINGS_SAMPLE_ROW} ${ROW_TITLE_RAIL} ${ROW_TITLE_RUNNING}`} aria-hidden="true">
      {t("settings.appearance.previewTitle")}
    </span>
  )
}

export function WorkingBorderSample() {
  return (
    <span
      className={`${SETTINGS_SAMPLE_PANE} relative overflow-hidden working-flow:border-transparent`}
      aria-hidden="true"
    >
      <FlowRing />
    </span>
  )
}

export function FontSample(props: { kind: "mono" | "ui"; family: string | null; size?: number; weight?: number }) {
  useEffect(() => void whenBundledFontReady(props.family), [props.family])
  const style = {
    ...(props.family
      ? { fontFamily: props.kind === "mono" ? monoFontStack(props.family) : sansFontStack(props.family) }
      : {}),
    ...(props.size ? { fontSize: props.size, lineHeight: 1.3 } : {}),
    ...(props.weight ? { fontWeight: props.weight } : {}),
  }
  return (
    <span
      className={props.kind === "mono" ? SETTINGS_FONT_SAMPLE_MONO : SETTINGS_FONT_SAMPLE_UI}
      style={style}
      aria-hidden="true"
    >
      {t(props.kind === "mono" ? "settings.appearance.monoFontSample" : "settings.appearance.uiFontSample")}
    </span>
  )
}

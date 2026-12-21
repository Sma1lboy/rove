import { useEffect } from "react"
import type { RowStatus } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { whenBundledFontReady } from "../lib/bundled-fonts.ts"
import type { AppModel } from "../model.ts"
import { statusMark } from "../rail/rail-glyphs.ts"
import { useEngineIcons } from "../sessions/engine-icons.ts"
import { useStatusMarkStyle } from "../shell/status-mark.ts"
import { EngineIcon } from "../ui/brand/engine-icon.tsx"
import {
  SETTINGS_FONT_SAMPLE_MONO,
  SETTINGS_FONT_SAMPLE_UI,
  SETTINGS_SAMPLE_ROW,
  SETTINGS_SAMPLE_ROWS,
} from "../ui/pages/settings.ts"
import { ROW_TITLE_RAIL, ROW_TITLE_RUNNING } from "../ui/rail/row.ts"
import { StatusGlyph } from "../ui/status/status-orb.tsx"
import { monoFontStack, sansFontStack } from "./prefs-theme.ts"

const SAMPLES: readonly { readonly label: string; readonly status: RowStatus }[] = [
  { label: "settings.appearance.previewWorking", status: { kind: "running", since: 0 } },
  { label: "settings.appearance.previewDone", status: { kind: "unseen", since: 0 } },
  { label: "settings.appearance.previewIdle", status: { kind: "idle", since: 0 } },
  { label: "settings.appearance.previewWaiting", status: { kind: "needs-input", since: 0 } },
  {
    label: "settings.appearance.previewPaused",
    status: { kind: "attention", reason: "rate_limited", autoResumes: true, since: 0 },
  },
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

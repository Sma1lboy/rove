/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import type { RGBA } from "@opentui/core"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"

function BannerStrip(props: { tone: RGBA; title: string; hint: string; onPress?: () => void }) {
  const { theme } = useTheme()
  return (
    <box flexShrink={0} paddingLeft={1} paddingRight={1} onMouseUp={props.onPress}>
      <text wrapMode="word">
        <span fg={props.tone} attributes={TextAttributes.BOLD}>
          ▎{props.title}
        </span>
        <span fg={theme.textMuted}>
          {"  "}
          {props.hint}
        </span>
      </text>
    </box>
  )
}

export type VersionSkewBannerProps = {
  stale: boolean
  daemonVersion: string | null
  clientVersion: string
  refreshChord?: string | null
}

export function VersionSkewBanner(props: VersionSkewBannerProps) {
  const { theme } = useTheme()
  const t = useT()
  if (!props.stale) return null
  const daemon = props.daemonVersion ? `v${props.daemonVersion}` : t("update.skew.olderBuild")
  const params = { daemon, clientVersion: props.clientVersion }
  const hint = props.refreshChord
    ? t("update.skew.hint", { ...params, keys: props.refreshChord })
    : t("update.skew.hintNoKey", params)
  return <BannerStrip tone={theme.warning} title={t("update.skew.title")} hint={hint} />
}

export type StaleInstallBannerProps = {
  message: string | null
}

export function StaleInstallBanner(props: StaleInstallBannerProps) {
  const { theme } = useTheme()
  const t = useT()
  if (!props.message) return null
  return <BannerStrip tone={theme.error} title={t("update.staleInstall.title")} hint={t("update.staleInstall.hint")} />
}

export function UnresponsiveDaemonBanner(props: { message: string | null }) {
  const { theme } = useTheme()
  const t = useT()
  if (!props.message) return null
  return <BannerStrip tone={theme.error} title={t("update.unresponsive.title")} hint={t("update.unresponsive.hint")} />
}

export type SkillBannerProps = {
  engines: readonly string[]
  error: string | null
  onInstall: () => void
}

export function SkillBanner(props: SkillBannerProps) {
  const { theme } = useTheme()
  const t = useT()
  if (props.engines.length === 0) return null
  const hint = props.error
    ? t("settings.engines.skill.failed", { reason: props.error })
    : t("settings.engines.skill.bannerHint", { engines: props.engines.join(", ") })
  return (
    <BannerStrip
      tone={props.error ? theme.error : theme.primary}
      title={t("settings.engines.skill.bannerTitle")}
      hint={hint}
      onPress={props.onInstall}
    />
  )
}

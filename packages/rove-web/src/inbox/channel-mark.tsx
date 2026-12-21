import { INBOX_ICONS, inboxIcon, logoHash } from "@sma1lboy/rove-core/connectors/inbox-icons.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { SETTINGS_NOTE } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { readIconFile } from "../sessions/engine-icons.ts"
import { CHIPS_ROW, FIELD, FIELD_LABEL, chipClass } from "../ui/controls/form.ts"

const c = (key: string, params?: Record<string, string | number>): string => t(`settings.connectors.${key}`, params)

type Size = "sm" | "md" | "lg"

const BOX: Record<Size, string> = { sm: "size-3.5", md: "size-4", lg: "size-5.5" }
const HALO =
  "[filter:drop-shadow(0_0_1px_color-mix(in_oklab,var(--color-foreground)_60%,transparent))_drop-shadow(0_0_1px_color-mix(in_oklab,var(--color-foreground)_60%,transparent))]"
const FOREVER = { freshMs: Number.POSITIVE_INFINITY }
const LOGO_SIDE = 128
const FILE_MAX = 10 * 1024 * 1024

export function ChannelMark({ model, icon, size = "sm" }: { model: AppModel; icon?: string | null; size?: Size }) {
  const hash = logoHash(icon)
  const image = useRemembered<{ image: string }>(model, "inbox.logo", hash ? { hash } : null, FOREVER).value?.image
  if (!hash || !image) return <Icon name={inboxIcon(icon)} size={size} />
  return <img src={image} alt="" className={`${BOX[size]} flex-none object-contain ${HALO}`} data-channel-logo={hash} />
}

export interface IconPick {
  readonly icon: string
  readonly logo?: string
  readonly reading?: boolean
}

export const iconEdit = (pick: IconPick, was: string | null | undefined): Record<string, unknown> =>
  pick.logo
    ? { logo: pick.logo }
    : pick.icon !== (was ?? "inbox")
      ? { icon: pick.icon === "inbox" ? null : pick.icon }
      : {}

export function IconChoices({
  model,
  value,
  onPick,
}: { model: AppModel; value: IconPick; onPick: (p: IconPick) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const seq = useRef(0)
  const [error, setError] = useState<string | null>(null)
  const own = value.reading || value.logo !== undefined || logoHash(value.icon) !== null
  const choose = (p: IconPick) => {
    seq.current++
    setError(null)
    onPick(p)
  }
  const upload = (file: File | undefined) => {
    if (!file) return
    const before = value.reading ? { icon: "inbox" } : value
    choose({ icon: "logo", reading: true })
    const n = seq.current
    const fail = () => {
      if (n !== seq.current) return
      onPick(before)
      setError(c("inboxLogoBad"))
    }
    if (file.size > FILE_MAX) return fail()
    readIconFile(file, LOGO_SIDE).then((logo) => n === seq.current && onPick({ icon: "logo", logo }), fail)
  }
  return (
    <div className={FIELD}>
      <span className={FIELD_LABEL}>{c("inboxIcon")}</span>
      <div className={`${CHIPS_ROW} max-sm:grid max-sm:grid-cols-5`}>
        {INBOX_ICONS.map((icon) => (
          <Button
            key={icon}
            variant="row"
            aria-pressed={!own && value.icon === icon}
            className={`${chipClass(!own && value.icon === icon)} inline-flex items-center justify-center`}
            aria-label={c(`inboxIcons.${icon}`)}
            title={c(`inboxIcons.${icon}`)}
            onClick={() => choose({ icon })}
          >
            <Icon name={icon} size="md" />
          </Button>
        ))}
        <Button
          variant="row"
          aria-pressed={own}
          className={`${chipClass(own)} inline-flex items-center justify-center`}
          aria-label={c("inboxLogo")}
          title={c("inboxLogo")}
          onClick={() => input.current?.click()}
        >
          {value.reading ? (
            <Icon name="photo" size="md" className="motion-safe:animate-pulse" />
          ) : value.logo ? (
            <img src={value.logo} alt="" className={`${BOX.md} object-contain ${HALO}`} data-channel-logo="new" />
          ) : own ? (
            <ChannelMark model={model} icon={value.icon} size="md" />
          ) : (
            <Icon name="photo" size="md" />
          )}
        </Button>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        hidden
        onChange={(ev) => {
          upload(ev.target.files?.[0])
          ev.target.value = ""
        }}
      />
      <p className={`${SETTINGS_NOTE} m-0`}>{c("inboxLogoNote")}</p>
      <ErrorLine className="m-0">{error}</ErrorLine>
    </div>
  )
}

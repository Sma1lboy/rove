import { BUNDLED_THEME_JSONS } from "@sma1lboy/rove-core/theme/bundled.ts"
import { resolveThemeSlotHex } from "@sma1lboy/rove-core/theme/hex.ts"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type ReactNode, useEffect } from "react"
import { cssVars, showScheme } from "../settings/prefs-theme.ts"
import { RoveWordmark } from "../ui/brand/rove-mark.tsx"
import { KICKER } from "../ui/controls/text.ts"
import { SHARED_CARD, SHARED_COLUMN, SHARED_HEAD, SHARED_META, SHARED_PAGE, SHARED_TAB } from "../ui/pages/guest.ts"
import { BLOCK_TAB_LABEL } from "../ui/shell/blocks.ts"

export function useSharedLook(): void {
  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty("--fs-shift", "2px")
    const theme = BUNDLED_THEME_JSONS.claude
    if (!theme) return
    const light = matchMedia("(prefers-color-scheme: light)")
    const apply = () => {
      const mode = light.matches ? "light" : "dark"
      const slots = Object.keys(theme.theme).map((slot) => [slot, resolveThemeSlotHex(theme, slot, mode)])
      const palette = Object.fromEntries(slots) as Record<string, string>
      const vars = cssVars(palette, { focusAccent: "primary", colorblind: "off" })
      for (const [name, value] of Object.entries(vars)) if (value) root.style.setProperty(name, value)
      showScheme(root, mode)
    }
    apply()
    light.addEventListener("change", apply)
    return () => light.removeEventListener("change", apply)
  }, [])
}

export function SharedCard(props: {
  title: string
  meta?: ReactNode
  children: ReactNode
  participant?: string
}) {
  return (
    <div className={SHARED_PAGE} data-no-wordmark data-participant-view={props.participant}>
      <div className={SHARED_COLUMN}>
        <header className={SHARED_HEAD}>
          <h1 className={SHARED_TAB} title={props.title}>
            <Icon name="message-circle" />
            <span className={`${BLOCK_TAB_LABEL} pr-3`}>{props.title}</span>
          </h1>
          {props.meta && <div className={SHARED_META}>{props.meta}</div>}
        </header>
        <div className={SHARED_CARD}>{props.children}</div>
      </div>
    </div>
  )
}

export function SharedNotice({ title, heading, body }: { title?: string; heading: ReactNode; body?: string }) {
  return (
    <SharedCard title={title ?? "Rove"}>
      <output className="m-auto flex max-w-[min(460px,100%)] flex-col items-center gap-3 p-6 text-center [&_p]:m-0">
        <RoveWordmark size={32} />
        <h2 className={`${KICKER} m-0 text-muted-foreground`}>{heading}</h2>
        {body && <p className="text-balance text-muted-foreground">{body}</p>}
      </output>
    </SharedCard>
  )
}

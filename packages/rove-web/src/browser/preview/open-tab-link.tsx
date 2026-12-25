import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { iconButton } from "@sma1lboy/rove-ui/recipes.ts"
import { t } from "../../i18n/index.ts"

export function OpenTabLink({ href, own }: { readonly href: string | null; readonly own: boolean }) {
  const said = t("browser.openTab")
  if (!href)
    return (
      <button type="button" className={iconButton({ small: true })} disabled aria-label={said}>
        <Icon name="external" narrow="md" />
      </button>
    )
  return (
    <a
      className={iconButton({ small: true })}
      href={href}
      target="_blank"
      rel={own ? "noopener" : "noopener noreferrer"}
      referrerPolicy={own ? "origin" : undefined}
      title={said}
      aria-label={said}
    >
      <Icon name="external" narrow="md" />
    </a>
  )
}

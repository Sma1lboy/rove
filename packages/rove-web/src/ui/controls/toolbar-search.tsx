import { ToolbarSearch as UiToolbarSearch } from "@sma1lboy/rove-ui/toolbar-search.tsx"
import type { ComponentProps } from "react"
import { t } from "../../i18n/index.ts"

export function ToolbarSearch(props: Omit<ComponentProps<typeof UiToolbarSearch>, "clearLabel">) {
  return <UiToolbarSearch {...props} clearLabel={t("review.searchClear")} />
}

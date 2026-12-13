import { Pending as UiPending, SectionPending as UiSectionPending } from "@sma1lboy/rove-ui/stale.tsx"
import type { ComponentProps } from "react"
import { t } from "../i18n/index.ts"

export { Stale, staleClass } from "@sma1lboy/rove-ui/stale.tsx"

export function Pending(props: Omit<ComponentProps<typeof UiPending>, "label">) {
  return <UiPending {...props} label={t("preview.loading")} />
}

export function SectionPending(
  props: Omit<ComponentProps<typeof UiSectionPending>, "label" | "failedText" | "retryLabel">,
) {
  return (
    <UiSectionPending
      {...props}
      label={t("preview.loading")}
      failedText={(error) => t("settings.loadFailed", { error })}
      retryLabel={t("settings.retry")}
    />
  )
}

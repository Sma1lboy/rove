import { Pending as UiPending, SectionPending as UiSectionPending } from "@sma1lboy/rove-ui/stale.tsx"
import type { ComponentProps } from "react"
import { byHand } from "../../files/cut-short.ts"
import { t } from "../../i18n/index.ts"

export function Pending(props: Omit<ComponentProps<typeof UiPending>, "label">) {
  return <UiPending {...props} label={t("preview.loading")} />
}

export function SectionPending(
  props: Omit<ComponentProps<typeof UiSectionPending>, "label" | "failedText" | "retryLabel">,
) {
  return (
    <UiSectionPending
      {...props}
      onRetry={() => byHand(props.onRetry)}
      label={t("preview.loading")}
      failedText={(error) => t("settings.loadFailed", { error })}
      retryLabel={t("settings.retry")}
    />
  )
}

import { ConfirmInline as UiConfirmInline } from "@sma1lboy/rove-ui/confirm-inline.tsx"
import type { ComponentProps } from "react"
import { t } from "../../i18n/index.ts"

export function ConfirmInline(props: Omit<ComponentProps<typeof UiConfirmInline>, "cancelLabel">) {
  return <UiConfirmInline {...props} cancelLabel={t("dialog.cancel")} />
}

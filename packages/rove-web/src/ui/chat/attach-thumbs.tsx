import { AttachThumbs as BaseAttachThumbs, type Thumb } from "@sma1lboy/rove-ui/attach.tsx"
import { t } from "../../i18n/index.ts"

export function AttachThumbs(props: {
  items: readonly Thumb[]
  onRemove?: (id: string) => void
  onRetry?: (id: string) => void
  onOpen?: (id: string) => void
}) {
  return (
    <BaseAttachThumbs
      {...props}
      removeLabel={(name) => t("newSession.removeAttachment", { name })}
      openLabel={(name) => t("attach.open", { name })}
      retryLabel={() => t("attach.retry")}
      removeActionLabel={t("attach.remove")}
    />
  )
}

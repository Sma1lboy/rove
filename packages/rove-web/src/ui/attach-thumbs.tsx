import { AttachThumbs as BaseAttachThumbs, type Thumb } from "@sma1lboy/rove-ui/attach.tsx"
import { t } from "../i18n/index.ts"

export type { Thumb }

export function AttachThumbs(props: { items: readonly Thumb[]; onRemove?: (id: string) => void }) {
  return <BaseAttachThumbs removeLabel={(name) => t("newSession.removeAttachment", { name })} {...props} />
}

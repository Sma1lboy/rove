import { AttachSheet as BaseAttachSheet } from "@sma1lboy/rove-ui/attach.tsx"
import type { ReactNode } from "react"
import { t } from "../../i18n/index.ts"

export function AttachTrigger(props: {
  className: string
  title?: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className={props.className}
      title={props.title}
      disabled={props.disabled}
      data-tp-part="composer-attach"
      onClick={props.onClick}
    >
      {props.children}
    </button>
  )
}

export function AttachSheet(props: { onFiles: (files: File[]) => void; onClose: () => void }) {
  return (
    <BaseAttachSheet
      title={t("layout.attachSheetTitle")}
      closeLabel={t("dialog.close")}
      photosLabel={t("layout.attachPhotos")}
      cameraLabel={t("layout.attachCamera")}
      filesLabel={t("layout.attachFiles")}
      {...props}
    />
  )
}

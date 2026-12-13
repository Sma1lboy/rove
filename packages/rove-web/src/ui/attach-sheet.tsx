import { IconCamera, IconFileUpload, IconPhoto } from "@tabler/icons-react"
import type { ChangeEvent, ReactNode } from "react"
import { t } from "../i18n/index.ts"
import { haptic } from "./haptic.ts"
import { NavButton } from "./nav-button.tsx"
import { PhoneGroup } from "./phone.tsx"
import { Sheet } from "./sheet.tsx"

const HEADER = "grid grid-cols-[44px_1fr_44px] items-center gap-2 px-4 pt-2 pb-3"
const HEADING = "m-0 truncate text-center font-sans text-title font-semibold text-foreground"
const BODY = "flex flex-col gap-3 px-4 pb-2"
const ROW =
  "flex min-h-13 cursor-pointer select-none items-center gap-3.5 px-4 py-2 text-left font-sans text-body font-medium text-foreground hover:bg-accent active:bg-accent focus-within:bg-accent focus-within:outline focus-within:outline-1 focus-within:-outline-offset-1 focus-within:outline-ring"
const ICON = "size-5.5 flex-none text-foreground"

export function AttachTrigger(props: {
  className: string
  title: string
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
  const pick = (close: () => void) => (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ""
    if (files.length === 0) return
    close()
    props.onFiles(files)
  }
  const title = t("layout.attachSheetTitle")
  return (
    <Sheet
      label={title}
      header={(close) => (
        <div className={HEADER}>
          <NavButton kind="close" label={t("dialog.close")} onClick={close} />
          <h2 className={HEADING}>{title}</h2>
          <span aria-hidden="true" />
        </div>
      )}
      onClose={props.onClose}
    >
      {(close) => (
        <div className={BODY} data-attach-sheet>
          <PhoneGroup inset>
            <label className={ROW} data-attach-action="photos" onPointerDown={() => haptic()}>
              <IconPhoto className={ICON} stroke={1.75} aria-hidden="true" />
              <span className="min-w-0 truncate">{t("layout.attachPhotos")}</span>
              <input type="file" accept="image/*,video/*" multiple className="sr-only" onChange={pick(close)} />
            </label>
            <label className={ROW} data-attach-action="camera" onPointerDown={() => haptic()}>
              <IconCamera className={ICON} stroke={1.75} aria-hidden="true" />
              <span className="min-w-0 truncate">{t("layout.attachCamera")}</span>
              <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={pick(close)} />
            </label>
            <label className={ROW} data-attach-action="files" onPointerDown={() => haptic()}>
              <IconFileUpload className={ICON} stroke={1.75} aria-hidden="true" />
              <span className="min-w-0 truncate">{t("layout.attachFiles")}</span>
              <input type="file" multiple className="sr-only" onChange={pick(close)} />
            </label>
          </PhoneGroup>
        </div>
      )}
    </Sheet>
  )
}

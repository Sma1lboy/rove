import type { ReactNode } from "react"
import { t } from "../i18n/index.ts"
import { Button } from "./button.tsx"
import { Arrive } from "./motion.tsx"
import { CONFIRM_INLINE, SETTINGS_ACTIONS } from "./settings.ts"

export function ConfirmInline(props: {
  title?: ReactNode
  body: ReactNode
  action: ReactNode
  variant?: "danger" | "filled"
  busy?: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <Arrive fresh plain leave={() => true}>
      <div className={CONFIRM_INLINE}>
        {props.title && <strong>{props.title}</strong>}
        <p>{props.body}</p>
        <div className={SETTINGS_ACTIONS}>
          <Button onClick={props.onCancel}>{t("dialog.cancel")}</Button>
          <Button variant={props.variant ?? "danger"} disabled={props.busy} onClick={props.onConfirm}>
            {props.action}
          </Button>
        </div>
      </div>
    </Arrive>
  )
}

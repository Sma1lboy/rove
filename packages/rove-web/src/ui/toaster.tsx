import {
  IconAlertTriangleFilled,
  IconCircleCheckFilled,
  IconCircleXFilled,
  IconHelpCircleFilled,
  IconInfoCircleFilled,
  IconX,
} from "@tabler/icons-react"
import { type CSSProperties, useEffect } from "react"
import { type ExternalToast, Toaster, toast as sonnerToast } from "sonner"
import { useNarrow } from "../layout.ts"
import { useMode } from "../task-colors.ts"
import { type Toast, type ToastTone, setToastDriver } from "../ui.ts"

const ICON_SIZE = "size-4.5 flex-none"

const ICONS = {
  success: <IconCircleCheckFilled className={`${ICON_SIZE} text-success`} aria-hidden="true" />,
  info: <IconInfoCircleFilled className={`${ICON_SIZE} text-info`} aria-hidden="true" />,
  warning: <IconAlertTriangleFilled className={`${ICON_SIZE} text-warning`} aria-hidden="true" />,
  error: <IconCircleXFilled className={`${ICON_SIZE} text-error`} aria-hidden="true" />,
  close: <IconX className="size-3" stroke={2.25} aria-hidden="true" />,
}

const QUESTION_ICON = <IconHelpCircleFilled className={`${ICON_SIZE} text-warning`} aria-hidden="true" />

const LIGHT_VARS = {
  "--normal-bg": "color-mix(in srgb, var(--paper) 25%, white)",
  "--normal-bg-hover": "var(--surface)",
  "--normal-border": "color-mix(in srgb, var(--line) 90%, transparent)",
  "--normal-border-hover": "var(--line-active)",
  "--normal-text": "var(--ink)",
  "--border-radius": "10px",
  "--width": "356px",
  "--toast-shadow": "0 8px 24px -4px rgb(0 0 0 / 10%), 0 2px 6px -1px rgb(0 0 0 / 6%)",
} as CSSProperties

const DARK_VARS = {
  "--normal-bg": "color-mix(in srgb, var(--surface) 45%, var(--inset))",
  "--normal-bg-hover": "var(--inset)",
  "--normal-border": "color-mix(in srgb, var(--line) 95%, transparent)",
  "--normal-border-hover": "var(--line-active)",
  "--normal-text": "var(--ink)",
  "--border-radius": "10px",
  "--width": "356px",
  "--toast-shadow": "0 12px 28px -4px rgb(0 0 0 / 48%), 0 2px 8px -1px rgb(0 0 0 / 32%)",
} as CSSProperties

const TOAST_CLASSES = {
  toast:
    "group rounded-[10px]! border-hairline! border-(--normal-border)! bg-(--normal-bg)! px-3.5! py-3! gap-2.5! items-center! font-sans! text-body! leading-[1.4]! text-ink! [box-shadow:var(--toast-shadow)]!",
  content: "gap-0.5! min-w-0! flex-1!",
  title: "font-medium! leading-[1.4]! text-ink! wrap-anywhere",
  description: "text-meta! text-muted! wrap-anywhere",
  icon: "m-0! size-4.5! flex-none! items-center! justify-center!",
  actionButton:
    "m-0! ml-auto! h-6.5! flex-none! rounded-sm! border-0! bg-ink! px-2.5! font-sans! text-meta! font-medium! text-paper! whitespace-nowrap! hover:opacity-85! active:scale-97! focus-visible:outline-1! focus-visible:outline-offset-2! focus-visible:outline-focus! transition-opacity!",
  cancelButton:
    "m-0! h-6.5! flex-none! rounded-sm! border-0! bg-inset! px-2.5! font-sans! text-meta! font-medium! text-ink! hover:bg-menu!",
  closeButton:
    "border-hairline! border-(--normal-border)! bg-(--normal-bg)! text-muted! hover:border-(--normal-border-hover)! hover:bg-(--normal-bg-hover)! hover:text-ink! opacity-0 group-hover:opacity-100 focus-visible:opacity-100 touch:opacity-100 transition-opacity!",
  error:
    "border-[color-mix(in_srgb,var(--error)_35%,var(--line))]! bg-[color-mix(in_srgb,var(--error)_5%,var(--normal-bg))]!",
  warning: "border-[color-mix(in_srgb,var(--warning)_35%,var(--line))]!",
  success: "border-[color-mix(in_srgb,var(--success)_30%,var(--line))]!",
}

export const TOAST_TILE_CARD =
  "flex w-full items-center gap-2.5 rounded-[10px] border-hairline border-line bg-surface px-3.5 py-3 font-sans text-body font-medium leading-[1.4] text-ink shadow-popover"
export const TOAST_TILE_ACTION =
  "ml-auto flex-none rounded-sm bg-ink px-2.5 py-1 font-sans text-meta font-medium text-paper"

function pushSonnerToast(item: Toast, duration: number, onGone: (id: number) => void): void {
  const options: ExternalToast = {
    id: item.id,
    duration,
    onDismiss: () => onGone(item.id),
    onAutoClose: () => onGone(item.id),
    ...(item.action
      ? {
          action: {
            label: item.action.label,
            onClick: () => {
              onGone(item.id)
              item.action?.run()
            },
          },
        }
      : {}),
  }
  const tone: ToastTone = item.tone
  if (tone === "error") sonnerToast.error(item.text, options)
  else if (tone === "success") sonnerToast.success(item.text, options)
  else if (tone === "warning") sonnerToast.warning(item.text, options)
  else if (tone === "question") sonnerToast.warning(item.text, { ...options, icon: QUESTION_ICON })
  else sonnerToast(item.text, options)
}

const SONNER_DRIVER = {
  push: pushSonnerToast,
  dismiss: (id: number) => void sonnerToast.dismiss(id),
}

export function ToastHost() {
  const narrow = useNarrow()
  const mode = useMode()
  useEffect(() => {
    setToastDriver(SONNER_DRIVER)
    return () => setToastDriver(null)
  }, [])
  return (
    <Toaster
      theme={mode}
      position={narrow ? "top-center" : "bottom-right"}
      visibleToasts={3}
      gap={10}
      closeButton
      offset={narrow ? undefined : { bottom: 38, right: 16 }}
      mobileOffset={{ top: 52, left: 12, right: 12 }}
      swipeDirections={narrow ? ["top", "right"] : ["right", "bottom"]}
      icons={ICONS}
      style={mode === "dark" ? DARK_VARS : LIGHT_VARS}
      toastOptions={{ classNames: TOAST_CLASSES }}
    />
  )
}

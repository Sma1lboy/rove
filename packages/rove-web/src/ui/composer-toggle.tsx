import type { ButtonHTMLAttributes } from "react"
import { TOGGLE_DISABLED, chipClass } from "./composer.ts"

export function ComposerToggle({
  on,
  ...rest
}: { on: boolean } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "type">) {
  return (
    <button
      type="button"
      className={`${chipClass(on)} ${TOGGLE_DISABLED} narrow:shrink-0`}
      aria-pressed={on}
      {...rest}
    />
  )
}

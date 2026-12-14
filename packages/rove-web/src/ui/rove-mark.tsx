import type { HTMLAttributes } from "react"
import solid from "rove-branding/assets/rove-stripe/icon-solid.svg?inline"
import stripe from "rove-branding/assets/rove-stripe/icon.svg?inline"
import { WORDMARK } from "./shell.ts"

export function RoveMark({
  size = 20,
  solid: flat = size < 32,
  className = "flex-none",
}: {
  readonly size?: number
  readonly solid?: boolean
  readonly className?: string
}) {
  return <img src={flat ? solid : stripe} width={size} height={size} alt="" className={className} />
}

export function RoveWordmark({ size = 20, ...rest }: { readonly size?: number } & HTMLAttributes<HTMLSpanElement>) {
  return (
    <span className={`${WORDMARK} inline-flex items-center gap-2`} {...rest}>
      <RoveMark size={size} />
      rove
    </span>
  )
}

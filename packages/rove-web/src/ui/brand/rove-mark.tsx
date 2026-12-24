import type { HTMLAttributes } from "react"
import solid from "rove-branding/assets/rove-stripe/icon-solid.svg?inline"
import stripe from "rove-branding/assets/rove-stripe/icon.svg?inline"
import { WORDMARK } from "../shell/shell.ts"

export function RoveMark({ size = 20 }: { readonly size?: number }) {
  return <img src={size < 32 ? solid : stripe} width={size} height={size} alt="" className="flex-none" />
}

export function RoveWordmark({ size = 20, ...rest }: { readonly size?: number } & HTMLAttributes<HTMLSpanElement>) {
  return (
    <span className={`${WORDMARK} inline-flex items-center gap-2`} {...rest}>
      <RoveMark size={size} />
      rove
    </span>
  )
}

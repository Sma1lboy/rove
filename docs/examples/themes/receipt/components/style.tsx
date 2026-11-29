import React from "react"
import { CENTRE_CSS } from "./style-centre.ts"
import { HOST_CSS } from "./style-host.ts"
import { RECEIPT_CSS } from "./style-receipt.ts"
import { SHELL_CSS } from "./style-shell.ts"

const CSS = SHELL_CSS + CENTRE_CSS + RECEIPT_CSS + HOST_CSS

/** The package's one stylesheet; React keeps a single copy however many slots draw it. */
export function Css() {
  return (
    <style href="rove-theme-receipt" precedence="default">
      {CSS}
    </style>
  )
}

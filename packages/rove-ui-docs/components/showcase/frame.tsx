"use client"
import { useDark } from "@/lib/look"
import { Toaster } from "@sma1lboy/rove-ui/toaster.tsx"
import { installTooltips } from "@sma1lboy/rove-ui/tooltip.ts"
import { type ReactNode, useEffect } from "react"

export function ExampleFrame({ children }: { children: ReactNode }) {
  const dark = useDark()
  useEffect(installTooltips, [])
  return (
    <>
      {children}
      <Toaster theme={dark ? "dark" : "light"} />
    </>
  )
}

"use client"
import { DEMOS } from "@/components/demos.generated"
import { type Look, lookStyle } from "@/lib/look"
import { useEffect, useState } from "react"

export function Frame({ name }: { name: string }) {
  const Demo = DEMOS[name]
  const [dark, setDark] = useState<boolean>()
  const [opened, setOpened] = useState(false)
  useEffect(() => {
    const asked = new URLSearchParams(location.search)
    const look: Look = asked.get("look") === "shadcn" ? "shadcn" : "rove"
    const dark = asked.get("mode") === "dark"
    const root = document.documentElement
    for (const [key, value] of Object.entries(lookStyle(look, dark)))
      if (key.startsWith("--")) root.style.setProperty(key, String(value))
    root.style.colorScheme = dark ? "dark" : "light"
    setDark(dark)
    const how = asked.get("open")
    if (!how) return
    HTMLElement.prototype.focus = () => {}
    const act = () => {
      const on = document.querySelector<HTMLElement>(how === "hover" ? "main [title], main [data-tip]" : "main button")
      if (how === "hover") on?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }))
      else on?.click()
    }
    setOpened(true)
    const first = window.setTimeout(act, 60)
    const again = how === "repeat" ? window.setInterval(act, 3500) : undefined
    return () => {
      window.clearTimeout(first)
      window.clearInterval(again)
    }
  }, [])
  if (!Demo) return null
  return (
    <main
      className={`flex min-h-dvh flex-wrap justify-center gap-4 p-4 text-body text-foreground ${opened ? "content-start items-start pt-14" : "content-center items-center"} ${dark === undefined ? "invisible" : dark ? "bg-canvas" : "bg-panel"}`}
    >
      <Demo />
    </main>
  )
}

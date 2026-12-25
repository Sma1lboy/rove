"use client"
import { DEMOS } from "@/components/demos.generated"
import { type Look, lookStyle } from "@/lib/look"
import { useEffect, useState } from "react"

const FIRST: Record<string, string> = {
  press: "main button",
  hover: "main [title], main [data-tip], main a",
  context: "main [tabindex]",
  type: "main input[role=combobox], main input",
}

export function Frame({ name }: { name: string }) {
  const Demo = DEMOS[name]
  const [dark, setDark] = useState<boolean>()
  const [opened, setOpened] = useState(false)
  const [run, setRun] = useState(0)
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
      const on = [...document.querySelectorAll<HTMLElement>(`main [data-opens], ${FIRST[how] ?? FIRST.press}`)]
        .sort((a, b) => Number(b.hasAttribute("data-opens")) - Number(a.hasAttribute("data-opens")))
        .find((el) => el.getClientRects().length > 0)
      if (!on) return
      const box = on.getBoundingClientRect()
      const at = { clientX: box.left + Math.min(box.width / 2, 40), clientY: box.top + box.height / 2 }
      if (how === "hover") {
        for (const [name, bubbles] of [
          ["pointerover", true],
          ["pointerenter", false],
        ] as const)
          on.dispatchEvent(new PointerEvent(name, { bubbles, pointerType: "mouse", ...at }))
        for (const [name, bubbles] of [
          ["mouseover", true],
          ["mouseenter", false],
        ] as const)
          on.dispatchEvent(new MouseEvent(name, { bubbles, ...at }))
      } else if (how === "context")
        on.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, ...at }))
      else if (how === "type") {
        on.dispatchEvent(new FocusEvent("focus"))
        on.dispatchEvent(new FocusEvent("focusin", { bubbles: true }))
        on.dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowDown", code: "ArrowDown", bubbles: true, cancelable: true }),
        )
      } else on.click()
    }
    root.dataset.opened = ""
    setOpened(true)
    let next = window.setTimeout(act, 60)
    const reopen = () => {
      window.clearTimeout(next)
      next = window.setTimeout(() => {
        setRun((n) => n + 1)
        next = window.setTimeout(act, 60)
      }, 200)
    }
    if (how !== "repeat") window.addEventListener("resize", reopen)
    const again = how === "repeat" ? window.setInterval(act, 3500) : undefined
    return () => {
      window.clearTimeout(next)
      window.removeEventListener("resize", reopen)
      window.clearInterval(again)
    }
  }, [])
  if (!Demo) return null
  return (
    <main
      className={`flex min-h-dvh flex-wrap justify-center gap-4 p-4 text-body text-foreground ${opened ? "content-start items-center pt-14" : "content-center items-center"} ${dark === undefined ? "invisible" : dark ? "bg-canvas" : "bg-panel"}`}
    >
      <Demo key={run} />
    </main>
  )
}

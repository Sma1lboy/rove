"use client"
import { DEMOS } from "@/components/demos.generated"
import { type Look, lookStyle } from "@/lib/look"
import { useEffect, useState } from "react"

export function Frame({ name }: { name: string }) {
  const Demo = DEMOS[name]
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const asked = new URLSearchParams(location.search)
    const look: Look = asked.get("look") === "shadcn" ? "shadcn" : "rove"
    const dark = asked.get("mode") === "dark"
    const root = document.documentElement
    for (const [key, value] of Object.entries(lookStyle(look, dark)))
      if (key.startsWith("--")) root.style.setProperty(key, String(value))
    root.style.colorScheme = dark ? "dark" : "light"
    setReady(true)
  }, [])
  if (!Demo) return null
  return (
    <main
      className={`flex min-h-dvh flex-wrap content-center items-center justify-center gap-4 bg-panel p-4 text-body text-foreground ${ready ? "" : "invisible"}`}
    >
      <Demo />
    </main>
  )
}

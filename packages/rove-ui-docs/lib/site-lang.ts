"use client"
import { SITE_COPY } from "@/lib/site-copy"
import { usePathname } from "next/navigation"

const KEEPS = /^\/(r\/|llms|.*\.md$)/

export function useSite() {
  const path = usePathname()
  const lang = path === "/zh" || path.startsWith("/zh/") ? "zh" : "en"
  const to = (url: string) =>
    lang === "en" || !url.startsWith("/") || KEEPS.test(url) ? url : `/zh${url === "/" ? "" : url}`
  return { lang, c: SITE_COPY[lang], to } as const
}

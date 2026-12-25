"use client"
import { type Lang, UI, bare, langOf, localHref } from "@/lib/i18n"
import { usePathname } from "next/navigation"

export function useLang() {
  const path = usePathname().replace(/(?:\/index)?\.html$/, "") || "/"
  const lang: Lang = langOf(path)
  return { lang, t: UI[lang], path: bare(path), to: (url: string) => localHref(lang, url) }
}

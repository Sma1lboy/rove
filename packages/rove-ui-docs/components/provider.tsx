"use client"
import SearchDialog from "@/components/search"
import { HTML_LANG, type Lang, bare, localHref } from "@/lib/i18n"
import { useLang } from "@/lib/use-lang"
import type * as PageTree from "fumadocs-core/page-tree"
import { TreeContextProvider } from "fumadocs-ui/contexts/tree"
import { RootProvider } from "fumadocs-ui/provider/next"
import { usePathname, useRouter } from "next/navigation"
import { type ReactNode, useEffect } from "react"

export type Trees = Record<Lang, PageTree.Root>
const CHOICE = "rove-ui-lang"

export const rememberLang = (lang: Lang) => localStorage.setItem(CHOICE, lang)

function FollowLang() {
  const { lang } = useLang()
  const path = usePathname()
  const router = useRouter()
  useEffect(() => {
    document.documentElement.lang = HTML_LANG[lang]
  }, [lang])
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the first page of a visit follows the saved choice
  useEffect(() => {
    const arrived = !document.referrer || new URL(document.referrer).origin !== location.origin
    if (arrived && lang === "en" && localStorage.getItem(CHOICE) === "zh")
      router.replace(localHref("zh", bare(path)) + location.hash)
  }, [])
  return null
}

export function Provider({ trees, children }: { trees: Trees; children: ReactNode }) {
  const { lang, t } = useLang()
  return (
    <RootProvider
      search={{ SearchDialog }}
      i18n={{ locale: lang, translations: { search: t.searchHint, searchNoResult: t.noResults, toc: t.onThisPage } }}
      theme={{ defaultTheme: "light", enableSystem: false, disableTransitionOnChange: false }}
    >
      <FollowLang />
      <TreeContextProvider tree={trees[lang]}>{children}</TreeContextProvider>
    </RootProvider>
  )
}

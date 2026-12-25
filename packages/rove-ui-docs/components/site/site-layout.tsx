"use client"
import { SiteFooter } from "@/components/site/footer"
import { SiteHeader } from "@/components/site/header"
import { useDark } from "@/lib/look"
import { Toaster } from "@sma1lboy/rove-ui/toaster.tsx"
import { HomeLayout } from "fumadocs-ui/layouts/home"
import type { ReactNode } from "react"

function Frame({ children }: { children?: ReactNode }) {
  return (
    <div id="nd-home-layout" className="flex flex-1 flex-col">
      {children}
    </div>
  )
}

export function SiteLayout({
  wide,
  toasts,
  children,
}: { wide?: boolean; toasts?: boolean; children: ReactNode }) {
  const dark = useDark()
  return (
    <HomeLayout slots={{ header: SiteHeader, container: Frame }}>
      <main
        className={`mx-auto w-full flex-1 px-4 motion-safe:animate-page-in sm:px-6 ${wide ? "max-w-360" : "max-w-300"}`}
      >
        {children}
      </main>
      <SiteFooter wide={wide} />
      {toasts && <Toaster theme={dark ? "dark" : "light"} />}
    </HomeLayout>
  )
}

"use client"
import { SiteFooter } from "@/components/site/footer"
import { SiteHeader } from "@/components/site/header"
import { HomeLayout } from "fumadocs-ui/layouts/home"
import type { ReactNode } from "react"

function Frame({ children }: { children?: ReactNode }) {
  return (
    <div id="nd-home-layout" className="flex flex-1 flex-col">
      {children}
    </div>
  )
}

export function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <HomeLayout slots={{ header: SiteHeader, container: Frame }}>
      <main className="mx-auto w-full max-w-300 flex-1 px-4 sm:px-6">{children}</main>
      <SiteFooter />
    </HomeLayout>
  )
}

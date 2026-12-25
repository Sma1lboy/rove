import { Agents } from "@/components/home/agents"
import { Categories } from "@/components/home/categories"
import { Closing } from "@/components/home/closing"
import { Hero, StageCaption } from "@/components/home/hero"
import { Compat, Install } from "@/components/home/install"
import { Stage } from "@/components/home/stage"
import { ThemeStrip } from "@/components/home/theme-strip"
import { SiteLayout } from "@/components/site/site-layout"
import { CATALOG, COMPONENTS } from "@/lib/catalog"
import { SITE } from "@/lib/links"
import type { Metadata } from "next"

export const metadata: Metadata = {
  title: { absolute: "Rove UI: your first ADE UI components" },
  alternates: { canonical: SITE, types: { "text/plain": `${SITE}/llms.txt` } },
}

export default function Home() {
  return (
    <SiteLayout toasts>
      <Hero count={COMPONENTS.length} />
      <StageCaption />
      <Stage />
      <div className="flex flex-col gap-28 pt-28">
        <Categories groups={CATALOG} count={COMPONENTS.length} />
        <ThemeStrip />
        <div className="flex flex-col gap-3">
          <Install />
        </div>
        <Compat />
        <Agents />
        <Closing />
      </div>
    </SiteLayout>
  )
}

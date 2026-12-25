import { Agents } from "@/components/home/agents"
import { Groups } from "@/components/home/groups"
import { Hero } from "@/components/home/hero"
import { Install } from "@/components/home/install"
import { Wall } from "@/components/home/wall"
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
    <SiteLayout>
      <Hero />
      <div className="flex flex-col gap-24">
        <Wall />
        <Groups groups={CATALOG} count={COMPONENTS.length} />
        <Agents />
        <Install />
      </div>
    </SiteLayout>
  )
}

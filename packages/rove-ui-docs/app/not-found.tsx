import { Lost } from "@/components/site/lost"
import { SiteLayout } from "@/components/site/site-layout"
import type { Metadata } from "next"

export const metadata: Metadata = { title: "Page not found" }

export default function NotFound() {
  return (
    <SiteLayout>
      <Lost />
    </SiteLayout>
  )
}

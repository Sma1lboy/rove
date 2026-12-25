import { SiteLayout } from "@/components/site/site-layout"
import { Playground } from "@/components/themes/playground"
import { SITE } from "@/lib/links"
import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Themes",
  description:
    "Change the corners, the page colour and the accent, watch every Rove UI component follow, and copy the CSS variables.",
  alternates: { canonical: `${SITE}/themes` },
}

export default function Themes() {
  return (
    <SiteLayout wide toasts>
      <Playground />
    </SiteLayout>
  )
}

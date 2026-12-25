import { SiteLayout } from "@/components/site/site-layout"
import { Playground } from "@/components/themes/playground"
import { alternates } from "@/lib/i18n"
import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Themes",
  description:
    "Change the corners, the page colour and the accent, watch every Rove UI component follow, and copy the CSS variables.",
  alternates: alternates("en", "/themes"),
}

export default function Themes() {
  return (
    <SiteLayout wide toasts>
      <Playground />
    </SiteLayout>
  )
}

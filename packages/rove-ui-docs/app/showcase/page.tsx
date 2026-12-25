import { BlocksNote, ShowcaseHead } from "@/components/showcase/head"
import { Viewer } from "@/components/showcase/viewer"
import { SiteLayout } from "@/components/site/site-layout"
import { alternates } from "@/lib/i18n"
import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Showcase",
  description:
    "Whole pages built from Rove UI: chat, kanban, settings, a form and a dashboard, in light and dark and at phone width.",
  alternates: alternates("en", "/showcase"),
}

export default function Showcase() {
  return (
    <SiteLayout wide>
      <ShowcaseHead />
      <Viewer />
      <BlocksNote />
    </SiteLayout>
  )
}

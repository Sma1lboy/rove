import { SITE } from "@/lib/links"
import { source } from "@/lib/source"
import type { MetadataRoute } from "next"

export const dynamic = "force-static"

export default function sitemap(): MetadataRoute.Sitemap {
  return ["", "/components", "/themes", "/showcase", ...source.getPages().map((page) => page.url)].map((url) => ({ url: `${SITE}${url}` }))
}

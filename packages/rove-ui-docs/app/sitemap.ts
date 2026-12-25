import { LANGS, alternates } from "@/lib/i18n"
import { source } from "@/lib/source"
import type { MetadataRoute } from "next"

export const dynamic = "force-static"

export default function sitemap(): MetadataRoute.Sitemap {
  const urls = ["/", "/components", "/themes", "/showcase", ...source.getPages("en").map((page) => page.url)]
  return urls.flatMap((url) =>
    LANGS.map((lang) => {
      const { canonical, languages } = alternates(lang, url)
      return { url: canonical, alternates: { languages } }
    }),
  )
}

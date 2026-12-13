import { metaSchema, pageSchema } from "fumadocs-core/source/schema"
import { defineConfig, defineDocs } from "fumadocs-mdx/config"

export const docs = defineDocs({
  dir: "content/docs",
  docs: { schema: pageSchema },
  meta: { schema: metaSchema },
})

export default defineConfig({
  mdxOptions: {
    rehypeCodeOptions: { fallbackLanguage: "text", themes: { light: "vitesse-light", dark: "vesper" } },
  },
})

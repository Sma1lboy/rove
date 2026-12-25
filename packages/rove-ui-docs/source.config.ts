import { metaSchema, pageSchema } from "fumadocs-core/source/schema"
import { defineConfig, defineDocs } from "fumadocs-mdx/config"

export const docs = defineDocs({
  dir: "content/docs",
  docs: { schema: pageSchema },
  meta: { schema: metaSchema },
})

const ink = (color: string, ...scope: string[]) => ({ scope, settings: { foreground: `var(--${color})` } })

const CODE = {
  name: "rove",
  colors: { "editor.foreground": "var(--foreground)", "editor.background": "var(--panel)" },
  tokenColors: [
    ink("muted-foreground", "comment", "punctuation", "meta.brace", "keyword.operator", "storage.type.function.arrow"),
    ink("primary", "keyword.control", "keyword.operator.expression", "keyword.operator.new", "storage", "entity.name.tag"),
    ink("primary", "support.class.component"),
    ink("success", "string", "punctuation.definition.string"),
    ink("info", "constant", "support.type.primitive", "entity.name.type"),
    ink("warning", "entity.name.function", "support.function", "entity.other.attribute-name"),
  ],
}

export default defineConfig({
  mdxOptions: {
    rehypeCodeOptions: { fallbackLanguage: "text", themes: { light: CODE, dark: CODE } },
  },
})

import { docs } from "collections/server"
import { type I18nConfig, defineI18n } from "fumadocs-core/i18n"
import { type LoaderOutput, type Meta, type Page, loader } from "fumadocs-core/source"

type DocEntry = (typeof docs)["docs"][number]
type MetaEntry = (typeof docs)["meta"][number]

export const i18n = defineI18n({
  languages: ["en", "zh"],
  defaultLanguage: "en",
  hideLocale: "default-locale",
  parser: "dot",
})

export const source = loader({
  baseUrl: "/",
  i18n,
  source: docs.toFumadocsSource(),
}) as unknown as LoaderOutput<{
  page: Page<undefined, DocEntry>
  meta: Meta<undefined, MetaEntry>
  i18n: I18nConfig
}>

import { docs } from "collections/server"
import { defineI18n } from "fumadocs-core/i18n"
import { loader } from "fumadocs-core/source"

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
})

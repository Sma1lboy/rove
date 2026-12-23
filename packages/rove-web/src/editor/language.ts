import { markdown, markdownLanguage } from "@codemirror/lang-markdown"
import type { Extension } from "@codemirror/state"

export function languageFor(name: string): Extension | Promise<Extension> {
  if (/\.(?:md|markdown)$/i.test(name)) return markdown({ base: markdownLanguage })
  return import("./more-languages.ts").then(({ loadLanguage }) => loadLanguage(name)).catch(() => [])
}

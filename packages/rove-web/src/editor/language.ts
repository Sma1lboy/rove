import { markdown, markdownLanguage } from "@codemirror/lang-markdown"
import { LanguageDescription } from "@codemirror/language"
import type { Extension } from "@codemirror/state"

export function languageFor(name: string): Extension | Promise<Extension> {
  if (/\.(?:md|markdown)$/i.test(name)) return markdown({ base: markdownLanguage })
  return named(name).catch(() => [])
}

async function named(name: string): Promise<Extension> {
  const { languages } = await import("@codemirror/language-data")
  return (await LanguageDescription.matchFilename(languages, name)?.load()) ?? []
}

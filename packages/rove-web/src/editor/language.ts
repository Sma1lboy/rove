import { markdown, markdownLanguage } from "@codemirror/lang-markdown"
import type { Extension } from "@codemirror/state"

export const languageFor = (name: string): Extension =>
  /\.(?:md|markdown)$/i.test(name) ? markdown({ base: markdownLanguage }) : []

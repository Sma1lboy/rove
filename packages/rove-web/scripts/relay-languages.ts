import type { Plugin } from "vite"

const KEPT =
  /^@codemirror\/(?:language|lang-(?:cpp|css|go|html|java|javascript|json|python|rust|yaml)|legacy-modes\/mode\/(?:clike|dockerfile|ruby|shell|swift|toml))$/
const LEFT_OUT = "\0language-left-out"

export const relayLanguages = {
  name: "relay-languages",
  enforce: "pre" as const,
  resolveId: (source: string, importer: string | undefined): string | undefined =>
    importer?.includes("@codemirror/language-data") && !KEPT.test(source) ? LEFT_OUT : undefined,
  load: (id: string): string | undefined => (id === LEFT_OUT ? "module.exports = {}" : undefined),
} satisfies Plugin

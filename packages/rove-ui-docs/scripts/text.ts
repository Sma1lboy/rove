import { CATALOG } from "../lib/catalog"
import { SITE } from "../lib/links"

export const ADD = "npx shadcn@latest add"

export function guideText(mdx: string): string {
  const [, head = "", body = ""] = mdx.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? []
  const field = (name: string) => head.match(new RegExp(`^${name}: (.*)$`, "m"))?.[1] ?? ""
  const text = body
    .replace(/<Command run="([^"]+)" \/>/g, (_, run) => `\`\`\`bash\nnpx shadcn@latest ${run}\n\`\`\``)
    .replace(/^<[A-Z][^>]*\/>\n+/gm, "")
    .replace(/\]\(\//g, `](${SITE}/`)
  return `# ${field("title")}\n\n${field("description")}\n\n${text.trim()}\n`
}

const line = (name: string, url: string, note: string) => `- [${name}](${url}): ${note}`

export const catalogText = (): string =>
  CATALOG.map(
    (group) =>
      `## ${group.title}\n\n${group.items.map((item) => line(item.title, `${SITE}/components/${item.name}.md`, item.description)).join("\n")}`,
  ).join("\n\n")

export function llmsText(guides: readonly { slug: string; title: string; description: string }[]): string {
  return `# Rove UI

> React components for apps that run coding agents: session lists, agent status, chat rows and composers, menus, dialogs, settings rows and phone screens. They are the ones Rove's web client uses. The shadcn CLI copies the source into your project. Needs React 19 and Tailwind CSS v4.

Add the registry to components.json once:

\`\`\`json
{ "registries": { "@rove": "${SITE}/r/{name}.json" } }
\`\`\`

Then install components by name, several at a time if you like:

\`\`\`bash
${ADD} @rove/button @rove/menu
\`\`\`

The files land in components/ui/rove and import each other as siblings, so keep them in one folder. Every page linked here is Markdown.

## Guides

${guides.map((guide) => line(guide.title, `${SITE}/${guide.slug}.md`, guide.description)).join("\n")}

${catalogText()}

## Optional

${line("Everything in one file", `${SITE}/llms-full.txt`, "the guides and every component page, one after another")}
${line("Registry index", `${SITE}/r/registry.json`, "every item with its files and dependencies, as JSON")}
`
}

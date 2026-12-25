import { CATALOG, type CatalogItem } from "../lib/catalog"
import { GROUPS, type Lang } from "../lib/i18n"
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

type Describe = (item: CatalogItem) => string
const line = (name: string, url: string, note: string) => `- [${name}](${url}): ${note}`
const root = (lang: Lang) => `${SITE}${lang === "zh" ? "/zh" : ""}`

export const catalogText = (lang: Lang, describe: Describe): string =>
  CATALOG.filter((group) => group.items.length > 0)
    .map(
      (group) =>
        `## ${lang === "zh" ? (GROUPS[group.id] ?? group.title) : group.title}\n\n${group.items.map((item) => line(item.title, `${root(lang)}/components/${item.name}.md`, describe(item))).join("\n")}`,
    )
    .join("\n\n")

const TEXT = {
  en: {
    lead: "React components for apps that run coding agents: session lists, agent status, chat rows and composers, menus, dialogs, settings rows and phone screens. They are the ones Rove's web client uses. The shadcn CLI copies the source into your project. Needs React 19 and Tailwind CSS v4.",
    registry: "Add the registry to components.json once:",
    install: "Then install components by name, several at a time if you like:",
    land: "The files land in components/ui/rove and import each other as siblings, so keep them in one folder. Every page linked here is Markdown.",
    guides: "Guides",
    optional: "Optional",
    full: ["Everything in one file", "the guides and every component page, one after another"],
    index: ["Registry index", "every item with its files and dependencies, as JSON"],
    other: ["中文版", `${SITE}/zh/llms.txt`, "this index in Chinese"],
  },
  zh: {
    lead: "给跑编程 agent 的应用用的 React 组件：会话列表、agent 状态、对话记录的行和输入区、菜单、对话框、设置行、手机界面。Rove 网页端用的就是这一套。shadcn CLI 把源码复制进你的项目。需要 React 19 和 Tailwind CSS v4。",
    registry: "先在 components.json 里加一次 registry：",
    install: "然后按名字安装组件，可以一次装几个：",
    land: "文件落在 components/ui/rove，彼此按同级文件引用，所以要放在同一个目录。这里链接的每一页都是 Markdown。",
    guides: "指南",
    optional: "可选",
    full: ["全部内容合成一个文件", "指南和每个组件页，一页接一页"],
    index: ["Registry 索引", "每个条目的文件和依赖，JSON 格式"],
    other: ["English", `${SITE}/llms.txt`, "英文版索引"],
  },
}

export function llmsText(
  lang: Lang,
  guides: readonly { slug: string; title: string; description: string }[],
  describe: Describe,
): string {
  const t = TEXT[lang]
  return `# Rove UI

> ${t.lead}

${t.registry}

\`\`\`json
{ "registries": { "@rove": "${SITE}/r/{name}.json" } }
\`\`\`

${t.install}

\`\`\`bash
${ADD} @rove/button @rove/menu
\`\`\`

${t.land}

## ${t.guides}

${guides.map((guide) => line(guide.title, `${root(lang)}/${guide.slug}.md`, guide.description)).join("\n")}

${catalogText(lang, describe)}

## ${t.optional}

${line(t.full[0] ?? "", `${root(lang)}/llms-full.txt`, t.full[1] ?? "")}
${line(t.index[0] ?? "", `${SITE}/r/registry.json`, t.index[1] ?? "")}
${line(t.other[0] ?? "", t.other[1] ?? "", t.other[2] ?? "")}
`
}

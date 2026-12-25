import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
import registry from "@sma1lboy/rove-ui/registry.json"
import { rules } from "@sma1lboy/rove-ui/scripts/theme-css.ts"
import { CATALOG, COMPONENTS, type RegistryItem } from "../lib/catalog"
import { GROUPS, LANGS, type Lang, titled as named } from "../lib/i18n"
import { SITE, SOURCE } from "../lib/links"
import { type Prop, apiOf, usageOf } from "./api"
import { ADD, catalogText, guideText, llmsText } from "./text"

const here = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url))
const read = (path: string) => readFileSync(path, "utf8")

type Vars = Record<string, string>
const themes = registry.items.filter((item) => item.type === "registry:theme")
const vars = (mode: "theme" | "light" | "dark") =>
  Object.fromEntries(
    themes.flatMap((item) =>
      Object.entries((item.cssVars as Record<string, Vars> | undefined)?.[mode] ?? {}).map(([name, value]) => [
        `--${name}`,
        value,
      ]),
    ),
  )
await Bun.write(
  here("app/rove-theme.css"),
  rules({
    "@theme inline": vars("theme"),
    ":root": vars("light"),
    ".dark": vars("dark"),
    ...Object.assign({}, ...themes.map((item) => item.css)),
  }),
)

const base = themes.find((item) => item.name === "theme")?.cssVars as Record<string, Vars> | undefined
const rove = themes.find((item) => item.name === "theme-rove")?.cssVars as Record<string, Vars> | undefined
await Bun.write(
  here("lib/registry-themes.json"),
  JSON.stringify({ base: { light: base?.light, dark: base?.dark }, rove: { light: rove?.light, dark: rove?.dark } }),
)

const local = (code: string) => code.replace(/@sma1lboy\/rove-ui\/([\w/-]+)\.tsx?/g, "@/components/ui/rove/$1").trim()
const fence = (lang: string, code: string, title?: string) =>
  `\`\`\`\`${lang}${title ? ` title="${title}"` : ""}\n${code.trim()}\n\`\`\`\``
const heading = (slug: string) =>
  slug
    .replace(/^\d+-/, "")
    .replace(/-/g, " ")
    .replace(/^./, (c) => c.toUpperCase())

const demoOf = (name: string) => here(`components/demos/${name}.tsx`)
const examplesOf = (name: string) =>
  existsSync(here(`components/demos/${name}`))
    ? readdirSync(here(`components/demos/${name}`))
        .filter((file) => file.endsWith(".tsx"))
        .sort()
        .map((file) => `${name}/${file.replace(".tsx", "")}`)
    : []
const demos = COMPONENTS.map((item) => item.name).flatMap((name) => [
  ...(existsSync(demoOf(name)) ? [name] : []),
  ...examplesOf(name),
])
await Bun.write(
  here("components/demos.generated.ts"),
  `import type { ComponentType } from "react"
${demos.map((name, i) => `import d${i} from "./demos/${name}"`).join("\n")}

export const DEMOS: Record<string, ComponentType> = { ${demos.map((name, i) => `"${name}": d${i}`).join(", ")} }
`,
)

const shared = new Set(
  COMPONENTS.flatMap((item) => item.files ?? [])
    .map((file) => file.path)
    .filter((path, i, all) => all.indexOf(path) !== i),
)
const cell = (code: string) => `\`${code.replace(/\|/g, "\\|")}\``

interface Notes {
  use?: string
  avoid?: string
  keys?: [string, string][]
  related?: string[]
  lines?: Record<string, string>
  open?: Record<string, "press" | "repeat" | "hover" | "context" | "type">
  openNarrow?: boolean
  openRoom?: "sm" | "md" | "lg"
  zh?: {
    description?: string
    use?: string
    avoid?: string
    keys?: (string | [string, string])[]
    examples?: Record<string, string>
    lines?: Record<string, string>
  }
}
const notesOf = (name: string): Notes =>
  existsSync(here(`content/components/${name}.json`)) ? JSON.parse(read(here(`content/components/${name}.json`))) : {}

const WORDS = {
  en: {
    installation: "Installation",
    usage: "Usage",
    examples: "Examples",
    keyboard: "Keyboard",
    api: "API Reference",
    related: "Related",
    noProps: "Takes no props.",
    functions: "Functions",
    name: "Name",
    signature: "Signature",
    classes: "Class strings",
    classesNote: "Exported so your own markup can match:",
    prop: "Prop",
    type: "Type",
    default: "Default",
    required: "required",
    packages: "Install the packages",
    theme: "Add the theme",
    themeNote: "Copy the variables from [Theming](/theming) into your CSS.",
    builds: "Add what it builds on",
    copy: "Copy the source",
    folder: "Keep the files in one folder",
    folderNote: "They import each other as siblings, like `./cn`.",
    installs: "Installs with it:",
    needs: "Packages:",
    files: "Files:",
    use: "Use it",
    avoid: "Skip it",
    key: "Key",
    does: "What it does",
    end: ".",
    list: ", ",
    components: "Components",
  },
  zh: {
    installation: "安装",
    usage: "用法",
    examples: "示例",
    keyboard: "键盘操作",
    api: "API 参考",
    related: "相关组件",
    noProps: "不接收属性。",
    functions: "函数",
    name: "名称",
    signature: "签名",
    classes: "类名字符串",
    classesNote: "导出给你自己的标记用，保持样子一致：",
    prop: "属性",
    type: "类型",
    default: "默认值",
    required: "必填",
    packages: "安装依赖包",
    theme: "加上主题",
    themeNote: "把[主题和 token](/zh/theming) 里的变量复制到你的 CSS 里。",
    builds: "先装它依赖的组件",
    copy: "复制源码",
    folder: "文件放在同一个目录",
    folderNote: "它们按同级文件互相引用，比如 `./cn`。",
    installs: "会一起装上：",
    needs: "依赖包：",
    files: "文件：",
    use: "适合用",
    avoid: "不适合用",
    key: "按键",
    does: "作用",
    end: "。",
    list: "、",
    components: "组件",
  },
} satisfies Record<Lang, Record<string, string>>

const at = (lang: Lang, url: string) => (lang === "zh" ? `/zh${url}` : url)
const described = (item: { name: string; description: string }, lang: Lang) =>
  (lang === "zh" && notesOf(item.name).zh?.description) || item.description

type Table = (props: Record<string, Prop>, lang: Lang) => string
const propsTable: Table = (props) => `<PropsTable type={${JSON.stringify(props)}} />`
const propsMarkdown: Table = (props, lang) =>
  `| ${WORDS[lang].prop} | ${WORDS[lang].type} | ${WORDS[lang].default} |\n| --- | --- | --- |\n${Object.entries(props)
    .map(
      ([name, prop]) =>
        `| \`${name}\`${prop.required ? ` (${WORDS[lang].required})` : ""} | ${cell(prop.type)} | ${prop.default ? cell(prop.default) : ""} |`,
    )
    .join("\n")}`

function reference(item: RegistryItem, table: Table, lang: Lang): string {
  const w = WORDS[lang]
  const apis = (item.files ?? [])
    .filter((file) => !shared.has(file.path))
    .map((file) => apiOf(file.path, read(here(`../rove-ui/${file.path}`))))
  const tables = apis
    .flatMap((api) => api.components)
    .map(({ name, props }) => `### ${name}\n\n${Object.keys(props).length ? table(props, lang) : w.noProps}`)
  const functions = apis.flatMap((api) => api.functions)
  const constants = apis.flatMap((api) => api.constants)
  return [
    ...tables,
    ...(functions.length
      ? [
          `### ${w.functions}\n\n| ${w.name} | ${w.signature} |\n| --- | --- |\n${functions.map((fn) => `| ${cell(fn.name)} | ${cell(fn.signature)} |`).join("\n")}`,
        ]
      : []),
    ...(constants.length
      ? [`### ${w.classes}\n\n${w.classesNote} ${constants.map((name) => `\`${name}\``).join(w.list)}${w.end}`]
      : []),
  ].join("\n\n")
}

const installed = (target: string) => target.replace("@ui/", "components/ui/")
const needsOf = (item: RegistryItem) => (item.registryDependencies ?? []).map((dep) => dep.replace("@rove/", ""))

function manual(item: RegistryItem, lang: Lang): string {
  const w = WORDS[lang]
  const needs = needsOf(item)
  const pieces = needs.filter((dep) => dep !== "theme")
  const steps = [
    ...(item.dependencies?.length
      ? [`**${w.packages}**\n\n${fence("bash", `npm install ${item.dependencies.join(" ")}`)}`]
      : []),
    ...(needs.includes("theme") ? [`**${w.theme}**\n\n${w.themeNote}`] : []),
    ...(pieces.length
      ? [`**${w.builds}**\n\n${pieces.map((dep) => `- [${dep}](${at(lang, `/components/${dep}`)})`).join("\n")}`]
      : []),
    `**${w.copy}**\n\n${(item.files ?? [])
      .map((file) =>
        fence(file.path.endsWith(".tsx") ? "tsx" : "ts", read(here(`../rove-ui/${file.path}`)), installed(file.target)),
      )
      .join("\n\n")}`,
    `**${w.folder}**\n\n${w.folderNote}`,
  ]
  return `<Steps>\n${steps.map((step) => `<Step>\n\n${step}\n\n</Step>`).join("\n")}\n</Steps>`
}

const demoCode = (name: string) => fence("tsx", local(read(demoOf(name))))
function example(name: string, notes: Notes = {}) {
  const opens = notes.open?.[name.includes("/") ? (name.split("/")[1] ?? "").replace(/^\d+-/, "") : "main"]
  const how = opens
    ? ` opens="${opens}"${notes.openNarrow ? " narrow" : ""}${notes.openRoom ? ` room="${notes.openRoom}"` : ""}`
    : ""
  return `<Example name="${name}"${how}>\n\n${demoCode(name)}\n\n</Example>`
}
const slugOf = (name: string) => (name.split("/")[1] ?? "").replace(/^\d+-/, "")
const titled = (name: string, notes: Notes, lang: Lang) =>
  (lang === "zh" && notes.zh?.examples?.[slugOf(name)]) || heading(slugOf(name))

function lined(name: string, notes: Notes, lang: Lang) {
  const line = (lang === "zh" && notes.zh?.lines?.[slugOf(name)]) || notes.lines?.[slugOf(name)]
  return line ? `${line}\n\n` : ""
}

function said(notes: Notes, lang: Lang) {
  const zh = lang === "zh" ? notes.zh : undefined
  const keys = (notes.keys ?? []).map(([key, does], i): [string, string] => {
    const own = zh?.keys?.[i]
    return [key, (Array.isArray(own) ? own[1] : own) ?? does]
  })
  const related = (notes.related ?? [])
    .flatMap((name) => COMPONENTS.filter((item) => item.name === name))
    .map((item) => ({ name: item.name, title: named(lang, item.title), description: described(item, lang) }))
  return { use: zh?.use ?? notes.use, avoid: zh?.avoid ?? notes.avoid, keys, related }
}

function page(item: RegistryItem, usage: string, examples: readonly string[], lang: Lang): string {
  const w = WORDS[lang]
  const notes = notesOf(item.name)
  const { use, avoid, keys, related } = said(notes, lang)
  const api = reference(item, propsTable, lang)
  return [
    `---\ntitle: ${JSON.stringify(named(lang, item.title))}\ndescription: ${JSON.stringify(described(item, lang))}\n---`,
    ...(existsSync(demoOf(item.name)) ? [example(item.name, notes)] : []),
    ...(use || avoid ? [`<WhenTo use={${JSON.stringify(use ?? "")}} avoid={${JSON.stringify(avoid ?? "")}} />`] : []),
    `## ${w.installation}\n\n<Command run="add @rove/${item.name}" />\n\n<ByHand>\n\n${manual(item, lang)}\n\n</ByHand>`,
    ...(usage ? [`## ${w.usage}\n\n${usage}`] : []),
    ...(examples.length
      ? [
          `## ${w.examples}\n\n${examples.map((name) => `### ${titled(name, notes, lang)}\n\n${lined(name, notes, lang)}${example(name, notes)}`).join("\n\n")}`,
        ]
      : []),
    ...(keys.length ? [`## ${w.keyboard}\n\n<Keys rows={${JSON.stringify(keys)}} />`] : []),
    ...(api ? [`## ${w.api}\n\n${api}`] : []),
    ...(related.length ? [`## ${w.related}\n\n<Related items={${JSON.stringify(related)}} />`] : []),
  ].join("\n\n")
}

function markdown(item: RegistryItem, usage: string, examples: readonly string[], lang: Lang): string {
  const w = WORDS[lang]
  const notes = notesOf(item.name)
  const { use, avoid, keys, related } = said(notes, lang)
  const needs = needsOf(item)
  const api = reference(item, propsMarkdown, lang)
  const comesWith = [
    ...(needs.length ? [`${w.installs} ${needs.map((dep) => `@rove/${dep}`).join(w.list)}${w.end}`] : []),
    ...(item.dependencies?.length ? [`${w.needs} ${item.dependencies.join(w.list)}${w.end}`] : []),
  ]
  return [
    `# ${named(lang, item.title)}`,
    described(item, lang),
    ...(use ? [`**${w.use}**: ${use}`] : []),
    ...(avoid ? [`**${w.avoid}**: ${avoid}`] : []),
    fence("bash", `${ADD} @rove/${item.name}`),
    ...comesWith,
    `${w.files}\n\n${(item.files ?? []).map((file) => `- [${installed(file.target)}](${SOURCE}/${file.path})`).join("\n")}`,
    ...(usage ? [`## ${w.usage}\n\n${usage}`] : []),
    ...(examples.length
      ? [
          `## ${w.examples}\n\n${examples.map((name) => `### ${titled(name, notes, lang)}\n\n${lined(name, notes, lang)}${demoCode(name)}`).join("\n\n")}`,
        ]
      : []),
    ...(keys.length
      ? [
          `## ${w.keyboard}\n\n| ${w.key} | ${w.does} |\n| --- | --- |\n${keys.map(([key, does]) => `| ${key.replace(/\|/g, "\\|")} | ${does} |`).join("\n")}`,
        ]
      : []),
    ...(api ? [`## ${w.api}\n\n${api}`] : []),
    ...(related.length
      ? [
          `## ${w.related}\n\n${related.map((one) => `- [${one.title}](${SITE}${at(lang, `/components/${one.name}`)}.md): ${one.description}`).join("\n")}`,
        ]
      : []),
  ].join("\n\n")
}

const suffix = (lang: Lang) => (lang === "zh" ? ".zh" : "")
const out = (lang: Lang, path: string) => here(`public${lang === "zh" ? "/zh" : ""}/${path}`)
const shown = CATALOG.filter((group) => group.items.length > 0)

mkdirSync(here("content/docs/components"), { recursive: true })
for (const lang of LANGS) {
  const texts: string[] = []
  for (const item of COMPONENTS) {
    const parts = existsSync(demoOf(item.name)) ? usageOf(local(read(demoOf(item.name)))) : undefined
    const usage = parts ? fence("tsx", `${parts.imports}\n\n${parts.jsx}`) : ""
    const examples = examplesOf(item.name)
    await Bun.write(
      here(`content/docs/components/${item.name}${suffix(lang)}.mdx`),
      `${page(item, usage, examples, lang)}\n`,
    )
    const text = `${markdown(item, usage, examples, lang)}\n`
    texts.push(text)
    await Bun.write(out(lang, `components/${item.name}.md`), text)
  }
  await Bun.write(
    here(`content/docs/components/meta${suffix(lang)}.json`),
    JSON.stringify({
      pages: shown.flatMap((group) => [
        `---${lang === "zh" ? (GROUPS[group.id] ?? group.title) : group.title}---`,
        ...group.items.map((item) => item.name),
      ]),
    }),
  )

  const order = (JSON.parse(read(here("content/docs/meta.json"))) as { pages: string[] }).pages
  const guides = order
    .filter((slug) => existsSync(here(`content/docs/${slug}.mdx`)))
    .map((slug) => {
      const own = here(`content/docs/${slug}${suffix(lang)}.mdx`)
      return { slug, text: guideText(read(existsSync(own) ? own : here(`content/docs/${slug}.mdx`))) }
    })
  for (const { slug, text } of guides) await Bun.write(out(lang, `${slug}.md`), text)
  await Bun.write(
    out(lang, "components.md"),
    `# ${WORDS[lang].components}\n\n${catalogText(lang, (item) => described(item, lang))}\n`,
  )
  await Bun.write(
    out(lang, "llms.txt"),
    llmsText(
      lang,
      guides.map(({ slug, text }) => {
        const [title = "", , description = ""] = text.split("\n")
        return { slug, title: title.replace("# ", ""), description }
      }),
      (item) => described(item, lang),
    ),
  )
  await Bun.write(
    out(lang, "llms-full.txt"),
    [`Source: ${SITE}${at(lang, "")}`, ...guides.map(({ text }) => text), ...texts].join("\n\n"),
  )
}

const build = Bun.spawnSync(["bunx", "shadcn@latest", "build", "--output", here("public/r")], {
  cwd: fileURLToPath(new URL(".", import.meta.resolve("@sma1lboy/rove-ui/registry.json"))),
  stdout: "inherit",
  stderr: "inherit",
})
if (build.exitCode !== 0) process.exit(build.exitCode ?? 1)
console.log(`${COMPONENTS.length} component pages, registry in public/r`)

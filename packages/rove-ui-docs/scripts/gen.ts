import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
import registry from "@sma1lboy/rove-ui/registry.json"
import { rules } from "@sma1lboy/rove-ui/scripts/theme-css.ts"
import { CATALOG, COMPONENTS, type RegistryItem } from "../lib/catalog"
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

type Table = (props: Record<string, Prop>) => string
const propsTable: Table = (props) => `<PropsTable type={${JSON.stringify(props)}} />`
const propsMarkdown: Table = (props) =>
  `| Prop | Type | Default |\n| --- | --- | --- |\n${Object.entries(props)
    .map(
      ([name, prop]) =>
        `| \`${name}\`${prop.required ? " (required)" : ""} | ${cell(prop.type)} | ${prop.default ? cell(prop.default) : ""} |`,
    )
    .join("\n")}`

function reference(item: RegistryItem, table: Table): string {
  const apis = (item.files ?? [])
    .filter((file) => !shared.has(file.path))
    .map((file) => apiOf(file.path, read(here(`../rove-ui/${file.path}`))))
  const tables = apis
    .flatMap((api) => api.components)
    .map(({ name, props }) => `### ${name}\n\n${Object.keys(props).length ? table(props) : "Takes no props."}`)
  const functions = apis.flatMap((api) => api.functions)
  const constants = apis.flatMap((api) => api.constants)
  return [
    ...tables,
    ...(functions.length
      ? [
          `### Functions\n\n| Name | Signature |\n| --- | --- |\n${functions.map((fn) => `| ${cell(fn.name)} | ${cell(fn.signature)} |`).join("\n")}`,
        ]
      : []),
    ...(constants.length
      ? [
          `### Class strings\n\nExported so your own markup can match: ${constants.map((name) => `\`${name}\``).join(", ")}.`,
        ]
      : []),
  ].join("\n\n")
}

const installed = (target: string) => target.replace("@ui/", "components/ui/")
const needsOf = (item: RegistryItem) => (item.registryDependencies ?? []).map((dep) => dep.replace("@rove/", ""))

function manual(item: RegistryItem): string {
  const needs = needsOf(item)
  const pieces = needs.filter((dep) => dep !== "theme")
  const steps = [
    ...(item.dependencies?.length
      ? [`**Install the packages**\n\n${fence("bash", `npm install ${item.dependencies.join(" ")}`)}`]
      : []),
    ...(needs.includes("theme")
      ? ["**Add the theme**\n\nCopy the variables from [Theming](/theming) into your CSS."]
      : []),
    ...(pieces.length
      ? [`**Add what it builds on**\n\n${pieces.map((dep) => `- [${dep}](/components/${dep})`).join("\n")}`]
      : []),
    `**Copy the source**\n\n${(item.files ?? [])
      .map((file) =>
        fence(file.path.endsWith(".tsx") ? "tsx" : "ts", read(here(`../rove-ui/${file.path}`)), installed(file.target)),
      )
      .join("\n\n")}`,
    "**Keep the files in one folder**\n\nThey import each other as siblings, like `./cn`.",
  ]
  return `<Steps>\n${steps.map((step) => `<Step>\n\n${step}\n\n</Step>`).join("\n")}\n</Steps>`
}

const demoCode = (name: string) => fence("tsx", local(read(demoOf(name))))
const example = (name: string) => `<Example name="${name}">\n\n${demoCode(name)}\n\n</Example>`

function page(item: RegistryItem, usage: string, examples: readonly string[]): string {
  return [
    `---\ntitle: ${JSON.stringify(item.title)}\ndescription: ${JSON.stringify(item.description)}\n---`,
    ...(existsSync(demoOf(item.name)) ? [example(item.name)] : []),
    `## Installation\n\n<Command run="add @rove/${item.name}" />\n\n<ByHand>\n\n${manual(item)}\n\n</ByHand>`,
    ...(usage ? [`## Usage\n\n${usage}`] : []),
    ...(examples.length
      ? [
          `## Examples\n\n${examples.map((name) => `### ${heading(name.split("/")[1] ?? "")}\n\n${example(name)}`).join("\n\n")}`,
        ]
      : []),
    ...[reference(item, propsTable)].filter(Boolean).map((api) => `## API Reference\n\n${api}`),
  ].join("\n\n")
}

function markdown(item: RegistryItem, usage: string, examples: readonly string[]): string {
  const needs = needsOf(item)
  const comesWith = [
    ...(needs.length ? [`Installs with it: ${needs.map((dep) => `@rove/${dep}`).join(", ")}.`] : []),
    ...(item.dependencies?.length ? [`Packages: ${item.dependencies.join(", ")}.`] : []),
  ]
  return [
    `# ${item.title}`,
    item.description,
    fence("bash", `${ADD} @rove/${item.name}`),
    ...comesWith,
    `Files:\n\n${(item.files ?? []).map((file) => `- [${installed(file.target)}](${SOURCE}/${file.path})`).join("\n")}`,
    ...(usage ? [`## Usage\n\n${usage}`] : []),
    ...(examples.length
      ? [
          `## Examples\n\n${examples.map((name) => `### ${heading(name.split("/")[1] ?? "")}\n\n${demoCode(name)}`).join("\n\n")}`,
        ]
      : []),
    ...[reference(item, propsMarkdown)].filter(Boolean).map((api) => `## API Reference\n\n${api}`),
  ].join("\n\n")
}

mkdirSync(here("content/docs/components"), { recursive: true })
const texts: string[] = []
for (const item of COMPONENTS) {
  const parts = existsSync(demoOf(item.name)) ? usageOf(local(read(demoOf(item.name)))) : undefined
  const usage = parts ? fence("tsx", `${parts.imports}\n\n${parts.jsx}`) : ""
  const examples = examplesOf(item.name)
  await Bun.write(here(`content/docs/components/${item.name}.mdx`), `${page(item, usage, examples)}\n`)
  const text = `${markdown(item, usage, examples)}\n`
  texts.push(text)
  await Bun.write(here(`public/components/${item.name}.md`), text)
}
await Bun.write(
  here("content/docs/components/meta.json"),
  JSON.stringify({
    pages: CATALOG.flatMap((group) => [`---${group.title}---`, ...group.items.map((item) => item.name)]),
  }),
)

const guides = readdirSync(here("content/docs"))
  .filter((file) => file.endsWith(".mdx"))
  .map((file) => ({ slug: file.replace(".mdx", ""), text: guideText(read(here(`content/docs/${file}`))) }))
const order = (JSON.parse(read(here("content/docs/meta.json"))) as { pages: string[] }).pages
guides.sort((a, b) => order.indexOf(a.slug) - order.indexOf(b.slug))
for (const { slug, text } of guides) await Bun.write(here(`public/${slug}.md`), text)
await Bun.write(here("public/components.md"), `# Components\n\n${catalogText()}\n`)
await Bun.write(
  here("public/llms.txt"),
  llmsText(
    guides.map(({ slug, text }) => {
      const [title = "", , description = ""] = text.split("\n")
      return { slug, title: title.replace("# ", ""), description }
    }),
  ),
)
await Bun.write(
  here("public/llms-full.txt"),
  [`Source: ${SITE}`, ...guides.map(({ text }) => text), ...texts].join("\n\n"),
)

const build = Bun.spawnSync(["bunx", "shadcn@latest", "build", "--output", here("public/r")], {
  cwd: fileURLToPath(new URL(".", import.meta.resolve("@sma1lboy/rove-ui/registry.json"))),
  stdout: "inherit",
  stderr: "inherit",
})
if (build.exitCode !== 0) process.exit(build.exitCode ?? 1)
console.log(`${COMPONENTS.length} component pages, registry in public/r`)

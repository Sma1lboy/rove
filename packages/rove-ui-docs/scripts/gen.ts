import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
import registry from "@sma1lboy/rove-ui/registry.json"
import { rules } from "@sma1lboy/rove-ui/scripts/theme-css.ts"
import { apiOf, usageOf } from "./api"

const here = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url))
const SOURCE = "https://github.com/Sma1lboy/rove/blob/main/packages/rove-ui"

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

mkdirSync(here("content/docs/components"), { recursive: true })
const components = registry.items.filter((item) => item.type === "registry:ui")
const read = (path: string) => readFileSync(path, "utf8")
const local = (code: string) => code.replace(/@sma1lboy\/rove-ui\/([\w-]+)\.tsx?/g, "@/components/ui/rove/$1").trim()
const fence = (lang: string, code: string, title?: string) =>
  `\`\`\`\`${lang}${title ? ` title="${title}"` : ""}\n${code.trim()}\n\`\`\`\``
const words = (slug: string) => slug.replace(/^\d+-/, "").replace(/-/g, " ")
const heading = (slug: string) => words(slug).replace(/^./, (c) => c.toUpperCase())

const demoOf = (name: string) => here(`components/demos/${name}.tsx`)
const examplesOf = (name: string) =>
  existsSync(here(`components/demos/${name}`))
    ? readdirSync(here(`components/demos/${name}`))
        .filter((file) => file.endsWith(".tsx"))
        .sort()
        .map((file) => `${name}/${file.replace(".tsx", "")}`)
    : []
const demos = components
  .map((item) => item.name)
  .flatMap((name) => [...(existsSync(demoOf(name)) ? [name] : []), ...examplesOf(name)])
await Bun.write(
  here("components/demos.generated.ts"),
  `import type { ComponentType } from "react"
${demos.map((name, i) => `import d${i} from "./demos/${name}"`).join("\n")}

export const DEMOS: Record<string, ComponentType> = { ${demos.map((name, i) => `"${name}": d${i}`).join(", ")} }
`,
)

const example = (name: string) => `<Example name="${name}">

${fence("tsx", local(read(demoOf(name))))}

</Example>`

const shared = new Set(
  components
    .flatMap((item) => item.files ?? [])
    .map((file) => file.path)
    .filter((path, i, all) => all.indexOf(path) !== i),
)
const cell = (code: string) => `\`${code.replace(/\|/g, "\\|")}\``
function reference(item: (typeof components)[number]) {
  const apis = (item.files ?? [])
    .filter((file) => !shared.has(file.path))
    .map((file) => apiOf(file.path, read(here(`../rove-ui/${file.path}`))))
  const tables = apis
    .flatMap((api) => api.components)
    .map(({ name, props }) =>
      Object.keys(props).length
        ? `### ${name}\n\n<TypeTable className="[&_button>code]:flex-none" type={${JSON.stringify(props)}} />`
        : `### ${name}\n\nTakes no props.`,
    )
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

function manual(item: (typeof components)[number]) {
  const needs = (item.registryDependencies ?? []).map((dep) => dep.replace("@rove/", ""))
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
        fence(
          file.path.endsWith(".tsx") ? "tsx" : "ts",
          read(here(`../rove-ui/${file.path}`)),
          file.target.replace("@ui/", "components/ui/"),
        ),
      )
      .join("\n\n")}`,
    "**Keep the files in one folder**\n\nThey import each other as siblings, like `./cn`.",
  ]
  return `<Steps>\n${steps.map((step) => `<Step>\n\n${step}\n\n</Step>`).join("\n")}\n</Steps>`
}

for (const item of components) {
  const main = existsSync(demoOf(item.name))
  const usage = main ? usageOf(local(read(demoOf(item.name)))) : undefined
  const examples = examplesOf(item.name)
  const api = reference(item)
  const sections = [
    `<PageLinks source="${SOURCE}/${item.files?.[0]?.path}" registry="/r/${item.name}.json" />`,
    ...(main ? [example(item.name)] : []),
    `## Installation

<Tabs items={["CLI", "Manual"]}>
<Tab value="CLI">

${fence("bash", `npx shadcn@latest add @rove/${item.name}`)}

</Tab>
<Tab value="Manual">

${manual(item)}

</Tab>
</Tabs>`,
    ...(usage ? [`## Usage\n\n${fence("tsx", usage.imports)}\n\n${fence("tsx", usage.jsx)}`] : []),
    ...(examples.length
      ? [
          `## Examples\n\n${examples.map((name) => `### ${heading(name.split("/")[1] ?? "")}\n\n${example(name)}`).join("\n\n")}`,
        ]
      : []),
    ...(api ? [`## API Reference\n\n${api}`] : []),
  ]
  await Bun.write(
    here(`content/docs/components/${item.name}.mdx`),
    `---
title: ${JSON.stringify(item.title)}
description: ${JSON.stringify(item.description)}
---

${sections.join("\n\n")}
`,
  )
}

const build = Bun.spawnSync(["bunx", "shadcn@latest", "build", "--output", here("public/r")], {
  cwd: fileURLToPath(new URL(".", import.meta.resolve("@sma1lboy/rove-ui/registry.json"))),
  stdout: "inherit",
  stderr: "inherit",
})
if (build.exitCode !== 0) process.exit(build.exitCode ?? 1)
console.log(`${components.length} component pages, registry in public/r`)

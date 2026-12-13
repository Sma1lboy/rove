import { mkdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
import registry from "@sma1lboy/rove-ui/registry.json"
import { rules } from "@sma1lboy/rove-ui/scripts/theme-css.ts"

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

mkdirSync(here("content/docs/components"), { recursive: true })
const components = registry.items.filter((item) => item.type === "registry:ui")
for (const item of components) {
  const files = (item.files ?? []).map((file) => `- [\`${file.path.replace("src/", "")}\`](${SOURCE}/${file.path})`)
  await Bun.write(
    here(`content/docs/components/${item.name}.mdx`),
    `---
title: ${JSON.stringify(item.title)}
description: ${JSON.stringify(item.description)}
---

<Preview name="${item.name}" />

## Install

\`\`\`bash
npx shadcn@latest add @rove/${item.name}
\`\`\`

## Files

The CLI puts these in your \`components/ui/rove\` folder. They are yours to edit.

${files.join("\n")}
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

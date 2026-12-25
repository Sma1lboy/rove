import registry from "../registry.json"

const ROVE_WEB_HAS_ITS_OWN = new Set(["@custom-variant narrow (@media (max-width: 559px))"])

type Block = { [key: string]: string | Block }

export function rules(block: Block, indent = ""): string {
  return Object.entries(block)
    .map(([key, value]) =>
      typeof value === "string"
        ? `${indent}${key}: ${value};\n`
        : Object.keys(value).length === 0
          ? `${indent}${key};\n`
          : `${indent}${key.replaceAll(", ", `,\n${indent}`)} {\n${rules(value, `${indent}  `)}${indent}}\n`,
    )
    .join("")
}

export function themeCss(): string {
  const item = registry.items.find((i) => i.name === "theme")
  if (!item?.cssVars || !item.css) throw new Error("registry.json has no theme item")
  const motion = Object.entries(item.cssVars.theme).filter(([name]) => /^(animate|ease|spacing)-/.test(name))
  const shared = Object.entries(item.css).filter(([key]) => !ROVE_WEB_HAS_ITS_OWN.has(key))
  return [
    "/* Generated from registry.json by scripts/theme-css.ts. Edit registry.json, then run the script. */\n",
    rules({ "@theme inline": Object.fromEntries(motion.map(([name, value]) => [`--${name}`, value])) }),
    rules(Object.fromEntries(shared) as Block),
  ].join("")
}

if (import.meta.main) await Bun.write(new URL("../theme.css", import.meta.url), themeCss())

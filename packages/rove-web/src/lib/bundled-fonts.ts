const css = (loads: Promise<unknown>[]) => Promise.all(loads)

const LAZY: Record<string, () => Promise<unknown>> = {
  "fira code": () =>
    css([
      import("@fontsource/fira-code/400.css"),
      import("@fontsource/fira-code/500.css"),
      import("@fontsource/fira-code/600.css"),
      import("@fontsource/fira-code/700.css"),
    ]),
  "maple mono": () =>
    css([
      import("@fontsource/maple-mono/400.css"),
      import("@fontsource/maple-mono/500.css"),
      import("@fontsource/maple-mono/600.css"),
      import("@fontsource/maple-mono/700.css"),
    ]),
}

export const BUNDLED_MONO_FONTS: readonly string[] = ["JetBrains Mono", "Fira Code", "Maple Mono"]

export function whenBundledFontReady(family: string | null): Promise<void> | null {
  const name =
    family
      ?.split(",")[0]
      ?.trim()
      .replace(/^(['"])(.*)\1$/, "$2")
      .toLowerCase() ?? ""
  const load = LAZY[name]
  if (!load) return null
  return load()
    .then(() =>
      Promise.all([document.fonts.load(`13px "${name}"`, "a中"), document.fonts.load(`bold 13px "${name}"`, "a中")]),
    )
    .then(
      () => undefined,
      () => undefined,
    )
}

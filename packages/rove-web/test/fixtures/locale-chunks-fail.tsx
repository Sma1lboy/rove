import { renderToStaticMarkup } from "react-dom/server"

const failing = (process.argv[2] ?? "").split(",")
Bun.plugin({
  name: "failing-language-files",
  setup(build) {
    build.onLoad({ filter: /i18n\/catalogs\/seed\.ts$/ }, () => ({
      contents: "export const seedCatalogs = () => null",
      loader: "ts",
    }))
    build.onLoad({ filter: new RegExp(`i18n/catalogs/(${failing.join("|")})\\.ts$`) }, () => {
      throw new Error("Failed to fetch dynamically imported module")
    })
  },
})

const { ensureLocale, locale, t, tuiCopy } = await import("../../src/i18n/index.ts")
const { actionDesc } = await import("../../src/keys/keymap-text.ts")
const { useCopy } = await import("../../src/mods/pages-kit.ts")
const { LocaleNotice } = await import("../../src/shell/boot/locale-notice.tsx")

function Page() {
  const copy = useCopy()
  return <p>{[copy.nav.automations, copy.common.prompt.submitLabel, tuiCopy("tasks").machine.offline].join("|")}</p>
}

locale.set("zh")
const failed = await ensureLocale("zh", [1, 1]).then(
  () => false,
  () => true,
)
console.log(
  JSON.stringify({
    failed,
    page: renderToStaticMarkup(<Page />),
    notice: renderToStaticMarkup(<LocaleNotice />),
    web: t("status.connecting"),
    action: actionDesc("task.new"),
  }),
)
process.exit(0)

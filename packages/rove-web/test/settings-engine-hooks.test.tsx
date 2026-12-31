import { afterEach, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { locale } from "../src/i18n/index.ts"
import { Integrations } from "../src/settings/engines/connect.tsx"
import type { EngineSetting } from "../src/settings/settings-engine-detail.tsx"

const was = locale.get()
afterEach(() => locale.set(was))

test("the hooks row never calls a computer without engines up to date", () => {
  const row = (binaryFound: boolean, hooks: EngineSetting["hooks"]) =>
    renderToStaticMarkup(
      <Integrations engines={[{ id: "claude", hooks, binaryFound } as EngineSetting]} run={async () => {}} />,
    )
  locale.set("en")
  expect(row(false, "not-installed")).toContain("No engine is installed")
  expect(row(false, "not-installed")).not.toContain("up to date")
  expect(row(false, "installed")).toContain("Remove all (1)")
  expect(row(true, "installed")).toContain("All up to date")
  locale.set("zh")
  expect(row(false, "not-installed")).toContain("还没有安装引擎")
})

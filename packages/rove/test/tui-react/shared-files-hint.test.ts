import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { expect, test } from "vitest"
import { showSharedFilesHint } from "../../src/tui-react/workspace/shared-files-hint"

test("the shared-files hint is persisted once across tab mounts", () => {
  const store = new Map<string, unknown>()
  const kv = {
    get: (key: string) => store.get(key),
    setQuiet: (key: string, value: unknown) => {
      store.set(key, value)
    },
  }
  const messages: string[] = []
  const show = () => showSharedFilesHint(kv, (title, body) => messages.push(`${title}: ${body}`), t)
  show()
  show()
  expect(messages).toHaveLength(1)
  expect(messages[0]).toContain("n: new session, isolated worktree")
})

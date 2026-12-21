import { VERB_LOADERS, loadVerb } from "@sma1lboy/rove-api/cli/api/verbs/verb-loader.ts"
import { API_VERBS, findVerb } from "@sma1lboy/rove-api/cli/api/verbs/verbs.ts"
import { CONTRIB_ENGINES } from "@sma1lboy/rove-core/engine/core/contrib-engines.ts"
import { CONTRIB_ENGINE_IDS } from "@sma1lboy/rove-core/engine/routing/mod-engine-ids.ts"
import { describe, expect, test } from "vitest"

describe("lazy API verb loader", () => {
  test("covers every registered API verb 1:1", () => {
    expect(Object.keys(VERB_LOADERS).sort()).toEqual([...API_VERBS].sort())
  })

  test("resolves every verb and alias to the exact spec in VERBS", async () => {
    const resolved = await Promise.all(
      API_VERBS.map(async (name) => ({ name, loaded: await loadVerb(name), eager: findVerb(name) })),
    )
    expect(resolved.map((r) => r.loaded?.name)).toEqual(resolved.map((r) => r.eager?.name))
    expect(resolved.map((r) => r.loaded?.handler)).toEqual(resolved.map((r) => r.eager?.handler))
    expect((await loadVerb("spawn-task"))?.name).toBe("add")
    expect(await loadVerb("does-not-exist")).toBeUndefined()
  })

  test("CONTRIB_ENGINE_IDS stays in sync with CONTRIB_ENGINES", () => {
    expect([...CONTRIB_ENGINE_IDS].sort()).toEqual(Object.keys(CONTRIB_ENGINES).sort())
  })
})

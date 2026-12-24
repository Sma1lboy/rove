import { ACP_PROTOCOL } from "@sma1lboy/rove-core/engine/adapters/acp-local/adapter.ts"
import { engineEntry, supportsStructuredHistory } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { HISTORY_LOADERS, structuredHistoryReader } from "@sma1lboy/rove-core/engine/history/history-loaders.ts"
import { BUILTIN_VENDORS } from "@sma1lboy/rove-core/types/vendor.ts"
import { describe, expect, test } from "vitest"

describe("history readers loaded on demand", () => {
  const protocols = [...BUILTIN_VENDORS, ACP_PROTOCOL]

  test("every built-in protocol loads the same reader the registry holds", async () => {
    expect(Object.keys(HISTORY_LOADERS).sort()).toEqual([...protocols].sort())
    for (const id of protocols) expect(await HISTORY_LOADERS[id]!()).toBe(engineEntry(id).history)
  })

  test("a protocol has a structured reader exactly when the registry says it supports history", async () => {
    for (const id of [...protocols, "some-custom-engine"]) {
      const reader = await structuredHistoryReader(id)
      expect(reader !== null).toBe(supportsStructuredHistory(id))
    }
  })
})

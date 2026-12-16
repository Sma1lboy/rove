import { expect, test } from "bun:test"
import { configuredAs, voiceSetupOps, withoutCloud } from "../src/ops/voice/voice-setup.ts"

const cloud = { backend: "cloud", baseURL: "https://api.example.com/v1", model: "whisper-1", apiKey: "sk-1" } as const

test("turning dictation off or local keeps the cloud endpoint, and picking cloud again needs nothing retyped", () => {
  const off = configuredAs(cloud, { backend: "off" })
  expect(off).toEqual({
    backend: "off",
    apiKey: "sk-1",
    cloudSaved: { baseURL: "https://api.example.com/v1", model: "whisper-1" },
  })
  const local = configuredAs(off, { backend: "local" })
  expect(local.backend).toBe("local")
  expect(configuredAs(local, { backend: "cloud" })).toEqual(cloud)
})

test("cloud is refused without an endpoint or a key", () => {
  expect(() => configuredAs({}, { backend: "cloud" })).toThrow("baseURL")
  expect(() => configuredAs({}, { backend: "cloud", baseURL: "https://x.example", model: "m" })).toThrow("apiKey")
  expect(() => configuredAs({}, { backend: "somewhere" })).toThrow("off, local or cloud")
})

test("forgetting the cloud endpoint drops the key, and turns dictation off only if cloud was in use", () => {
  expect(withoutCloud(cloud)).toEqual({ backend: "off" })
  expect(withoutCloud(configuredAs(cloud, { backend: "local" }))).toEqual({ backend: "local" })
})

test("install downloads only a model Rove offers, never a repo named by the caller", async () => {
  const install = voiceSetupOps["voice.install"]?.run({ model: "someone/any-repo" }, {} as never)
  await expect(install).rejects.toThrow("unknown local model")
})

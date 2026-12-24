import { expect, test } from "bun:test"
import { SpacePresence, webAddress } from "../src/feeds/spaces/space-presence.ts"

test("the address given to the daemon is one a browser on this computer can open", () => {
  const at = (hosts: string[], more = {}) => webAddress({ hosts, publicHost: null, cloudflare: null, ...more }, 7890)
  expect(at(["127.0.0.1"])).toBe("http://127.0.0.1:7890")
  expect(at(["100.64.0.2", "127.0.0.1"])).toBe("http://127.0.0.1:7890")
  expect(at(["0.0.0.0"])).toBe("http://127.0.0.1:7890")
  expect(at(["::1"])).toBe("http://[::1]:7890")
  expect(at(["100.64.0.2"])).toBe("http://100.64.0.2:7890")
  const cloudflare = { teamDomain: "https://t.cloudflareaccess.com", aud: "a" }
  expect(at(["127.0.0.1"], { cloudflare, publicHost: "rove.example.test" })).toBe("https://rove.example.test")
})

test("it says where it is only once the page is served, again on every connection, and answers only its own asks", async () => {
  const sent: [string, Record<string, unknown>][] = []
  const presence = new SpacePresence({
    request: async <T>(name: string, payload?: unknown) => {
      sent.push([name, payload as Record<string, unknown>])
      return {} as T
    },
  })
  await presence.announce()
  expect(sent).toEqual([])
  await presence.answerAt("http://127.0.0.1:7890")
  await presence.announce()
  expect(sent.map(([name, payload]) => [name, payload.web, payload.links])).toEqual([
    ["space.links", "http://127.0.0.1:7890", []],
    ["space.links", "http://127.0.0.1:7890", []],
  ])
  const bridge = sent[0]?.[1].bridge as string
  expect(sent[1]?.[1].bridge).toBe(bridge)
  const ask = { id: "a1", op: "space.share", in: { space: "a/b", role: "view" } } as const
  await presence.refuse({ ...ask, bridge: "another" })
  expect(sent).toHaveLength(2)
  await presence.refuse({ ...ask, bridge })
  expect(sent[2]).toEqual(["space.answer", { bridge, id: "a1", error: { message: expect.any(String) } }])
})

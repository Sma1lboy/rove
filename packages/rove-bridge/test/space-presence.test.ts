import { expect, spyOn, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { SpaceRelay } from "@sma1lboy/rove-mod-sdk/contract"
import { SpaceLinks } from "../src/auth/spaces/space-links.ts"
import { SpacePresence, webAddress } from "../src/feeds/spaces/space-presence.ts"
import { type RelayRef, relayPlace } from "../src/transport/relay.ts"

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
  expect(sent.map(([name, payload]) => [name, payload.web, payload.sharing, payload.links])).toEqual([
    ["space.links", "http://127.0.0.1:7890", false, []],
    ["space.links", "http://127.0.0.1:7890", false, []],
  ])
  const bridge = sent[0]?.[1].bridge as string
  expect(sent[1]?.[1].bridge).toBe(bridge)
  const ask = { id: "a1", op: "space.share", in: { space: "a/b", role: "view" } } as const
  await presence.asked({ ...ask, bridge: "another" })
  expect(sent).toHaveLength(2)
  await presence.asked({ ...ask, bridge })
  expect(sent[2]).toEqual(["space.answer", { bridge, id: "a1", error: { message: expect.any(String) } }])
})

test("the relay's address goes along once it runs, also when it starts later, and not after it stops", async () => {
  const told: unknown[] = []
  const presence = new SpacePresence({
    request: async <T>(_name: string, payload?: unknown) => {
      told.push((payload as { relay?: SpaceRelay }).relay)
      return {} as T
    },
  })
  const code = "k".repeat(43)
  let relay: RelayRef["current"] = null
  await presence.answerAt("http://127.0.0.1:7890", () => relayPlace(relay))
  relay = { server: "https://relay.example", code, stop: () => {} }
  await presence.tell()
  relay = null
  await presence.tell()
  expect(told).toEqual([
    undefined,
    { origin: "https://relay.example", id: expect.stringMatching(/^[0-9a-f]{12}$/) },
    undefined,
  ])
  expect(JSON.stringify(told)).not.toContain(code)
})

test("a link on its way is in whatever the daemon is told meanwhile, and a refused list sends guests back in", async () => {
  const held = Promise.withResolvers<void>()
  const lists: string[][] = []
  const sharing: unknown[] = []
  let answer: () => Promise<unknown> = () => held.promise
  const presence = new SpacePresence(
    {
      request: async <T>(name: string, payload?: unknown) => {
        if (name !== "space.links") return { spaces: [{ space: "a/b" }] } as T
        sharing.push((payload as { sharing?: boolean }).sharing)
        lists.push((payload as { links: { role: string }[] }).links.map(({ role }) => role))
        return (await answer()) as T
      },
    },
    () => {},
  )
  const dir = mkdtempSync(join(tmpdir(), "rove-space-presence-"))
  const links = new SpaceLinks({
    path: join(dir, "space-links.json"),
    server: () => "https://relay.example",
    web: { root: dir },
    roveVersion: "0.0.0",
    daemon: presence.client,
    tell: () => presence.tell(),
    tunnel: () => ({ stop: () => {} }),
  })
  presence.serve(links)
  const up = presence.answerAt("http://127.0.0.1:7890")
  const shared = links.share("a/b", "operate")
  await Bun.sleep(5)
  const again = presence.announce()
  held.resolve()
  await Promise.all([up, shared, again])
  expect(lists).toEqual([[], ["operate"], ["operate"]])
  expect(sharing).toEqual([true, true, true])
  const hungUp = spyOn(links, "hangUp")
  answer = () => Promise.reject(new Error("not now"))
  await presence.announce()
  expect(hungUp).toHaveBeenCalledTimes(1)
  links.close()
  rmSync(dir, { recursive: true, force: true })
})

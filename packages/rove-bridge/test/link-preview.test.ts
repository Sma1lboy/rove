import { describe, expect, test } from "bun:test"
import { publicFetch, readHead } from "../src/ops/files/links.ts"

describe("link.preview head parsing", () => {
  test("title is decoded and a raster icon wins over an SVG one", () => {
    const html = `<title>a &quot;b&quot; &#x6211;
      c</title>
      <link rel="icon" type="image/svg+xml" href="/f.svg">
      <link rel="alternate icon" href="https://cdn.example/f.png">`
    expect(readHead(html, new URL("https://example.com/x"))).toEqual({
      title: 'a "b" 我 c',
      icon: "https://cdn.example/f.png",
    })
  })

  test("og:title and /favicon.ico stand in when the page declares neither", () => {
    const html = `<meta property="og:title" content="Only OG">`
    expect(readHead(html, new URL("https://example.com/a/b"))).toEqual({
      title: "Only OG",
      icon: "https://example.com/favicon.ico",
    })
  })
})

describe("link.preview only reaches public addresses", () => {
  const page = () => Promise.resolve(new Response("<title>inside</title>"))

  test("a public name that resolves to loopback is refused before any request", async () => {
    const fetched: string[] = []
    const run = publicFetch(
      new URL("https://rebind.example/"),
      {},
      {
        resolve: async () => ["127.0.0.1"],
        request: (url) => {
          fetched.push(url.href)
          return page()
        },
      },
    )
    await expect(run).rejects.toThrow("only public http(s) links are previewed")
    expect(fetched).toEqual([])
  })

  test("a redirect from a public page to a private address is not followed", async () => {
    const fetched: string[] = []
    const run = publicFetch(
      new URL("https://public.example/"),
      {},
      {
        resolve: async () => ["93.184.216.34"],
        request: (url) => {
          fetched.push(url.href)
          return Promise.resolve(
            new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest" } }),
          )
        },
      },
    )
    await expect(run).rejects.toThrow("only public http(s) links are previewed")
    expect(fetched).toEqual(["https://public.example/"])
  })

  test("the request goes to the addresses that were checked, and the landing URL is the last hop", async () => {
    const asked: [string, readonly string[]][] = []
    const replies = [
      new Response(null, { status: 301, headers: { location: "https://public.example/b" } }),
      await page(),
    ]
    const { url } = await publicFetch(
      new URL("http://public.example/a"),
      {},
      {
        resolve: async () => ["93.184.216.34"],
        request: (hop, _init, addresses) => {
          asked.push([hop.href, addresses])
          return Promise.resolve(replies[asked.length - 1] as Response)
        },
      },
    )
    expect(asked).toEqual([
      ["http://public.example/a", ["93.184.216.34"]],
      ["https://public.example/b", ["93.184.216.34"]],
    ])
    expect(url.href).toBe("https://public.example/b")
  })
})

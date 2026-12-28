import { createHash } from "node:crypto"
import { launch } from "./app.ts"
import type { Report } from "./report.ts"

const SCRIPT = `(async () => {
  const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("")
  const out = []
  for (const name of ["SHA-1", "SHA-256", "SHA-384", "SHA-512"])
    for (const input of [new Uint8Array(), new TextEncoder().encode("pairing code \\u4e2d"), new Uint8Array(1 << 20).fill(9)])
      out.push(hex(await crypto.subtle.digest(name, input)))
  out.push(hex(await crypto.subtle.digest({ name: "sha-256" }, new Uint8Array([1, 2, 3, 4]).subarray(1, 3))))
  return out
})()`

export async function checkDigest(report: Report) {
  const inputs = [new Uint8Array(), new TextEncoder().encode("pairing code 中"), new Uint8Array(1 << 20).fill(9)]
  const wanted = ["sha1", "sha256", "sha384", "sha512"].flatMap((name) =>
    inputs.map((input) => createHash(name).update(input).digest("hex")),
  )
  wanted.push(createHash("sha256").update(new Uint8Array([2, 3])).digest("hex"))
  const app = await launch()
  try {
    const got = await app.ev(SCRIPT)
    report.add("digests match node's", JSON.stringify(got) === JSON.stringify(wanted))
  } finally {
    await app.close()
  }
}

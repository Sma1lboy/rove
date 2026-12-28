const G = globalThis as any

const chars = (bytes: Uint8Array) => {
  let out = ""
  for (let i = 0; i < bytes.length; i += 8192)
    out += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192) as unknown as number[])
  return out
}

G.TextEncoder = class {
  encode(s = "") {
    const u = unescape(encodeURIComponent(s))
    const b = new Uint8Array(u.length)
    for (let i = 0; i < u.length; i++) b[i] = u.charCodeAt(i)
    return b
  }
}

G.TextDecoder = class {
  decode(b?: any) {
    if (!b) return ""
    const u = new Uint8Array(b.buffer ?? b, b.byteOffset ?? 0, b.byteLength)
    const s = chars(u)
    try {
      return decodeURIComponent(escape(s))
    } catch {
      return s
    }
  }
}

const outside = () => Object.assign(new Error("The string contains invalid characters."), { name: "InvalidCharacterError" })

G.btoa = (text: unknown) => {
  const binary = String(text)
  if (/[^\0-\xff]/.test(binary)) throw outside()
  return (Uint8Array.from(binary, (c) => c.charCodeAt(0)) as any).toBase64()
}

G.atob = (text: unknown) => {
  try {
    return chars((Uint8Array as any).fromBase64(String(text)))
  } catch {
    throw outside()
  }
}

export {}

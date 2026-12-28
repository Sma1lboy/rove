const G = globalThis as any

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
    let s = ""
    for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192))
    try {
      return decodeURIComponent(escape(s))
    } catch {
      return s
    }
  }
}

const outside = () => Object.assign(new Error("The string contains invalid characters."), { name: "InvalidCharacterError" })

G.btoa = (text: unknown) => {
  const chars = String(text)
  if (/[^\0-\xff]/.test(chars)) throw outside()
  return (Uint8Array.from(chars, (c) => c.charCodeAt(0)) as any).toBase64()
}

G.atob = (text: unknown) => {
  try {
    const bytes: Uint8Array = (Uint8Array as any).fromBase64(String(text))
    let out = ""
    for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192))
    return out
  } catch {
    throw outside()
  }
}

export {}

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

export {}

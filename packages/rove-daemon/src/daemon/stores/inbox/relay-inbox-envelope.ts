export async function encryptEnvelope(recipient: string, envelope: unknown): Promise<Uint8Array> {
  const { Encrypter } = await import("age-encryption")
  const e = new Encrypter()
  e.addRecipient(recipient)
  return e.encrypt(JSON.stringify(envelope))
}

export async function decryptEnvelope(identity: string, body: Uint8Array): Promise<unknown> {
  const { Decrypter, armor } = await import("age-encryption")
  const head = new TextDecoder().decode(body.subarray(0, 40))
  const binary = head.startsWith("-----BEGIN AGE ENCRYPTED FILE-----")
    ? armor.decode(new TextDecoder().decode(body))
    : body
  const d = new Decrypter()
  d.addIdentity(identity)
  return JSON.parse(await d.decrypt(binary, "text"))
}

export function readEnvelope(
  value: unknown,
): { token: string; ts: number; nonce: string; text: string; kind?: "notify" | "agent"; images: unknown[] } | null {
  if (!value || typeof value !== "object") return null
  const v = value as Record<string, unknown>
  if (typeof v.token !== "string" || typeof v.nonce !== "string" || typeof v.text !== "string") return null
  if (typeof v.ts !== "number" || !Number.isFinite(v.ts)) return null
  if (v.nonce.length < 8 || v.nonce.length > 128) return null
  const kind = v.kind === "notify" || v.kind === "agent" ? { kind: v.kind as "notify" | "agent" } : {}
  if (v.images !== undefined && !Array.isArray(v.images)) return null
  return { token: v.token, ts: v.ts, nonce: v.nonce, text: v.text, ...kind, images: v.images ?? [] }
}

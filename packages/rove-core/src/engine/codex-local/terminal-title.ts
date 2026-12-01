const CODEX_THREAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function codexSessionIdFromTitle(title: string): string | null {
  const trimmed = title.trim()
  return CODEX_THREAD_ID.test(trimmed) ? trimmed.toLowerCase() : null
}

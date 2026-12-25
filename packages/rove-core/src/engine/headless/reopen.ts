import type { HeadlessHost } from "./live.ts"

const HELD = /active writer/i
const AGAIN_MS = 500
const HELD_MS = 30_000

const said = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export async function openConversation(
  host: Pick<HeadlessHost, "note">,
  open: (resume?: string) => Promise<void>,
  resume: string | undefined,
  saved: (id: string) => Promise<string | null>,
  { againMs = AGAIN_MS, heldMs = HELD_MS }: { readonly againMs?: number; readonly heldMs?: number } = {},
): Promise<void> {
  if (!resume) return open()
  const until = Date.now() + heldMs
  for (;;) {
    try {
      return await open(resume)
    } catch (err) {
      if (HELD.test(said(err)) && Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, againMs))
        continue
      }
      if ((await saved(resume)) !== null)
        throw new Error(
          `could not reopen conversation ${resume}: ${said(err)}. It is kept as it was, and no new one was started`,
        )
      host.note(`conversation ${resume} was never saved; starting a new one`)
      return open()
    }
  }
}

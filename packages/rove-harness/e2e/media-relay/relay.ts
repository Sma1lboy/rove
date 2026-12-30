import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Page } from "@playwright/test"
import { toFiles } from "../data-files/file-home.ts"

export async function openRelay(
  checkout: string,
  port: number,
  out: string,
  shell = join(checkout, "packages/rove-web/dist/relay"),
): Promise<{ origin: string; close: () => Promise<void> }> {
  const state = mkdtempSync(join(tmpdir(), "rove-relay-"))
  const child = Bun.spawn(
    [
      ...["bunx", "--package", "wrangler@4", "wrangler", "dev", "--local", "--port", String(port), "--inspector-port", String(port + 100)],
      ...["--assets", shell, "--persist-to", state],
    ],
    {
      cwd: join(checkout, "packages/rove-relay"),
      env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" },
      stdout: Bun.file(join(out, `relay-${port}.log`)),
      stderr: Bun.file(join(out, `relay-${port}.err`)),
    },
  )
  const origin = `http://127.0.0.1:${port}`
  const close = async () => {
    child.kill()
    await child.exited
    rmSync(state, { recursive: true, force: true })
  }
  for (let i = 0; i < 240; i++) {
    if (
      child.exitCode === null &&
      (await fetch(origin).then(
        (res) => res.ok,
        () => false,
      ))
    )
      break
    if (i === 239 || child.exitCode !== null) {
      await close()
      throw new Error(`the relay did not start, see ${out}/relay-${port}.err`)
    }
    await Bun.sleep(500)
  }
  return { origin, close }
}

export async function openFile(page: Page, name: string, phone: boolean): Promise<void> {
  const file = (text: string) => page.getByText(text, { exact: true }).filter({ visible: true }).first()
  if (phone) await toFiles(page)
  await file("data").waitFor()
  await page.waitForTimeout(700)
  if (!(await file(name).isVisible())) await file("data").click()
  await file(name).click()
}

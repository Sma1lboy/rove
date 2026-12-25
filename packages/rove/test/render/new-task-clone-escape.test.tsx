/** @jsxImportSource @opentui/react */

import { afterEach, expect, test } from "bun:test"
import { execSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { useState } from "react"
import { NewTaskDialogView } from "../../src/tui-react/component/new-task-dialog/dialog"
import { act, renderComponent, settle, waitForFrameText } from "./harness"

const previous = {
  home: process.env.ROVE_HOME_DIR,
  ssh: process.env.GIT_SSH_COMMAND,
  variant: process.env.GIT_SSH_VARIANT,
}
const restore = (name: string, value: string | undefined) => {
  if (value === undefined) Reflect.deleteProperty(process.env, name)
  else process.env[name] = value
}
afterEach(() => {
  restore("ROVE_HOME_DIR", previous.home)
  restore("GIT_SSH_COMMAND", previous.ssh)
  restore("GIT_SSH_VARIANT", previous.variant)
})

async function until(ok: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + 8_000
  while (!ok()) {
    if (Date.now() > deadline) throw new Error(`timed out: ${what}`)
    await settle(30)
  }
}

test("escape during a clone stops it: no folder stays and nothing is submitted later", async () => {
  const root = mkdtempSync(join(tmpdir(), "rove-clone-esc-"))
  const [origin, parent, started, go] = ["origin", "into", "started", "go"].map((n) => join(root, n)) as [
    string,
    string,
    string,
    string,
  ]
  mkdirSync(origin)
  mkdirSync(parent)
  execSync("git init -q -b main && git -c user.email=t@t -c user.name=t commit -q --allow-empty -m init", {
    cwd: origin,
  })
  const ssh = join(root, "ssh.sh")
  writeFileSync(
    ssh,
    `touch '${started}'\nn=0\nwhile [ ! -e '${go}' ] && [ $n -lt 200 ]; do sleep 0.05; n=$((n+1)); done\nexec git upload-pack '${origin}'\n`,
  )
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-clone-esc-home-"))
  process.env.GIT_SSH_COMMAND = `sh '${ssh}'`
  process.env.GIT_SSH_VARIANT = "simple"
  const submitted: unknown[] = []
  function Page() {
    const [open, setOpen] = useState(true)
    if (!open) return <text>closed</text>
    return (
      <NewTaskDialogView
        defaultRepo={origin}
        savedRepos={[]}
        defaultCloneParent={`${parent}/`}
        onSubmit={(value) => submitted.push(value)}
        onCancel={() => setOpen(false)}
      />
    )
  }
  const h = await renderComponent(<Page />, { width: 100, height: 44, providers: { kv: true, dialog: true } })
  await act(async () => h.mockInput.pressKey("]", { ctrl: true }))
  await settle()
  await act(async () => h.mockInput.typeText("ssh://host/widget.git"))
  await settle()
  for (let i = 0; i < 4; i++) {
    await act(async () => h.mockInput.pressEnter())
    await settle()
  }
  const target = join(parent, "widget")
  await until(() => existsSync(started) && existsSync(target), "the clone starts")
  await act(async () => h.mockInput.pressEscape())
  await waitForFrameText(h.frame, "closed")
  writeFileSync(go, "")
  await until(() => !existsSync(target) || submitted.length > 0, "the clone ends")
  expect(submitted).toEqual([])
  expect(existsSync(target)).toBe(false)
}, 20_000)
